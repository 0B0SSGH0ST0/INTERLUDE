mod protocol;
mod state;

use std::env;
use std::net::SocketAddr;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use axum::extract::{Query, Request, State};
use axum::http::{header::HeaderValue, HeaderMap, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use jsonwebtoken::{encode, Algorithm, EncodingKey, Header};
use protocol::{ChatEvent, DirectoryEvent};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::postgres::{PgPool, PgPoolOptions};
use sqlx::types::Json as SqlJson;
use sqlx::Row;
use state::{apply_mutation, visible_messages, PersistMutation, WorkspaceState};
use tokio::net::TcpListener;

const MAX_EVENT_ID: usize = 200;
const TOKEN_TTL_SECS: u64 = 3600;

#[derive(Clone)]
struct AppState {
    pool: PgPool,
    access_code: String,
    livekit_url: String,
    livekit_key: String,
    livekit_secret: String,
}

#[derive(Debug)]
struct ApiError {
    status: StatusCode,
    message: String,
}

impl ApiError {
    fn bad_request(message: impl Into<String>) -> Self {
        Self {
            status: StatusCode::BAD_REQUEST,
            message: message.into(),
        }
    }

    fn internal(_error: impl std::fmt::Display) -> Self {
        Self {
            status: StatusCode::INTERNAL_SERVER_ERROR,
            message: "errore interno del servizio".into(),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (
            self.status,
            Json(ErrorBody {
                error: self.message,
            }),
        )
            .into_response()
    }
}

#[derive(Serialize)]
struct ErrorBody {
    error: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TokenRequest {
    identity: String,
    name: String,
    room: String,
    member_identity: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DirectCreateRequest {
    identity: String,
    name: String,
    peer_name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DirectCreateResponse {
    room: String,
    credential: String,
    invite_code: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DirectAcceptRequest {
    room: String,
    invite_code: String,
    identity: String,
    name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DirectAcceptResponse {
    room: String,
    credential: String,
    peer_name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TokenResponse {
    livekit_url: String,
    token: String,
    expires_at: u64,
}

#[derive(Serialize)]
struct Claims {
    iss: String,
    sub: String,
    name: String,
    iat: u64,
    nbf: u64,
    exp: u64,
    video: VideoGrant,
}

#[derive(Serialize)]
struct VideoGrant {
    room: String,
    #[serde(rename = "roomJoin")]
    room_join: bool,
    #[serde(rename = "canPublish")]
    can_publish: bool,
    #[serde(rename = "canPublishData")]
    can_publish_data: bool,
    #[serde(rename = "canSubscribe")]
    can_subscribe: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SnapshotQuery {
    room: String,
    since: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SnapshotResponse {
    revision: u64,
    servers: Vec<protocol::ServerInfo>,
    messages: Vec<protocol::Message>,
    invites: Vec<protocol::InviteCode>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MutationRequest {
    event_id: String,
    room: String,
    chat: Option<ChatEvent>,
    directory: Option<DirectoryEvent>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MutationResponse {
    revision: u64,
    duplicate: bool,
    changed: bool,
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let database_url = required_env("DATABASE_URL")?;
    let access_code = required_env("LIGHTCHAT_ACCESS_CODE")?;
    if access_code.as_bytes().len() < 32 {
        return Err("LIGHTCHAT_ACCESS_CODE deve contenere almeno 32 byte".into());
    }
    let livekit_url = required_env("LIVEKIT_URL")?;
    validate_livekit_url(&livekit_url)?;
    let livekit_key = required_env("LIVEKIT_API_KEY")?;
    let livekit_secret = required_env("LIVEKIT_API_SECRET")?;
    let bind: SocketAddr = env::var("BIND")
        .unwrap_or_else(|_| "127.0.0.1:8080".into())
        .parse()?;

    let pool = PgPoolOptions::new()
        .max_connections(8)
        .connect(&database_url)
        .await?;
    sqlx::migrate!("./migrations").run(&pool).await?;

    let state = AppState {
        pool,
        access_code,
        livekit_url,
        livekit_key,
        livekit_secret,
    };
    let app = Router::new()
        .route("/healthz", get(health))
        .route("/v1/livekit/token", post(issue_token))
        .route("/v1/direct/create", post(create_direct_room))
        .route("/v1/direct/accept", post(accept_direct_room))
        .route("/v1/snapshot", get(snapshot))
        .route("/v1/mutation", post(mutate))
        .layer(middleware::from_fn(access_log))
        .with_state(state);
    let listener = TcpListener::bind(bind).await?;
    eprintln!("lightchat-api in ascolto su {bind}");
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;
    Ok(())
}

async fn access_log(request: Request, next: Next) -> Response {
    let started = Instant::now();
    let method = method_label(request.method());
    let route = route_label(request.uri().path());
    let request_id = uuid::Uuid::new_v4().simple().to_string();
    let mut response = next.run(request).await;
    let status = response.status().as_u16();
    let duration_ms = started.elapsed().as_millis();
    if let Ok(value) = HeaderValue::from_str(&request_id) {
        response.headers_mut().insert("x-request-id", value);
    }
    eprintln!(
        "event=http_request request_id={request_id} method={method} route={route} status={status} duration_ms={duration_ms}"
    );
    response
}

fn route_label(path: &str) -> &'static str {
    match path {
        "/healthz" => "healthz",
        "/v1/livekit/token" => "livekit_token",
        "/v1/direct/create" => "direct_create",
        "/v1/direct/accept" => "direct_accept",
        "/v1/snapshot" => "snapshot",
        "/v1/mutation" => "mutation",
        _ => "unmatched",
    }
}

fn method_label(method: &Method) -> &'static str {
    match *method {
        Method::GET => "GET",
        Method::POST => "POST",
        Method::PUT => "PUT",
        Method::PATCH => "PATCH",
        Method::DELETE => "DELETE",
        Method::HEAD => "HEAD",
        Method::OPTIONS => "OPTIONS",
        _ => "OTHER",
    }
}

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
}

fn required_env(key: &str) -> Result<String, std::io::Error> {
    let value = env::var(key).map_err(|_| {
        std::io::Error::new(
            std::io::ErrorKind::NotFound,
            format!("variabile {key} non configurata"),
        )
    })?;
    if value.trim().is_empty() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            format!("variabile {key} vuota"),
        ));
    }
    Ok(value)
}

fn validate_livekit_url(value: &str) -> Result<(), std::io::Error> {
    let trimmed = value.trim();
    let is_secure = trimmed.starts_with("wss://");
    let is_local = trimmed
        .strip_prefix("ws://")
        .and_then(|host| host.split('/').next())
        .map(|host_port| {
            let host = host_port.split(':').next().unwrap_or("");
            host == "localhost" || host == "127.0.0.1"
        })
        .unwrap_or(false);
    let allowed = is_secure || is_local;
    if !allowed || trimmed.chars().any(char::is_whitespace) {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "LIVEKIT_URL deve essere wss:// (ws:// consentito solo per localhost)",
        ));
    }
    Ok(())
}

fn authorized(state: &AppState, headers: &HeaderMap) -> Result<(), ApiError> {
    let Some(value) = headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
    else {
        return Err(ApiError {
            status: StatusCode::UNAUTHORIZED,
            message: "codice di accesso mancante".into(),
        });
    };
    if !constant_time_eq(value.as_bytes(), state.access_code.as_bytes()) {
        return Err(ApiError {
            status: StatusCode::UNAUTHORIZED,
            message: "codice di accesso non valido".into(),
        });
    }
    Ok(())
}

fn digest(value: &str) -> Vec<u8> {
    Sha256::digest(value.as_bytes()).to_vec()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn access_log_uses_fixed_route_labels_without_query_data() {
        assert_eq!(route_label("/v1/snapshot"), "snapshot");
        assert_eq!(route_label("/v1/snapshot?room=private-room"), "unmatched");
        assert_eq!(route_label("/v1/unknown/private-room"), "unmatched");
    }

    #[test]
    fn access_log_method_is_allowlisted() {
        assert_eq!(method_label(&Method::GET), "GET");
        let unusual = Method::from_bytes(b"secret-token-value").expect("valid HTTP method");
        assert_eq!(method_label(&unusual), "OTHER");
    }

    #[test]
    fn private_room_requires_one_of_its_member_credentials() {
        let owner = digest("owner-private-token");
        let peer = digest("peer-private-token");

        assert!(matches_direct_credential(
            "owner-private-token",
            &owner,
            Some(&peer),
        ));
        assert!(matches_direct_credential(
            "peer-private-token",
            &owner,
            Some(&peer),
        ));
        assert!(!matches_direct_credential(
            "outsider-token",
            &owner,
            Some(&peer),
        ));
        assert!(!matches_direct_credential(
            "peer-private-token",
            &owner,
            None,
        ));
    }

    #[test]
    fn private_voice_identity_must_match_its_member_credential() {
        let owner = digest("owner-private-token");
        let peer = digest("peer-private-token");

        assert!(matches_direct_member(
            "owner-private-token",
            "owner",
            "owner",
            &owner,
            Some("peer"),
            Some(&peer),
        ));
        assert!(matches_direct_member(
            "peer-private-token",
            "peer",
            "owner",
            &owner,
            Some("peer"),
            Some(&peer),
        ));
        assert!(!matches_direct_member(
            "owner-private-token",
            "peer",
            "owner",
            &owner,
            Some("peer"),
            Some(&peer),
        ));
        assert!(!matches_direct_member(
            "peer-private-token",
            "owner",
            "owner",
            &owner,
            Some("peer"),
            Some(&peer),
        ));
    }

    #[test]
    fn private_room_accepts_chat_and_voice_identity_for_the_same_member() {
        assert!(is_direct_member_identity("owner", "owner"));
        assert!(is_direct_member_identity("owner-voice", "owner"));
        assert!(is_direct_member_identity("peer", "peer"));
        assert!(is_direct_member_identity("peer-voice", "peer"));
        assert!(!is_direct_member_identity("peer", "owner"));
        assert!(!is_direct_member_identity("owner-voice", "peer"));
        assert!(!is_direct_member_identity("outsider", "owner"));
    }
}

async fn authorize_direct_room(
    state: &AppState,
    headers: &HeaderMap,
    room: &str,
    member_identity: Option<&str>,
) -> Result<(), ApiError> {
    if !room.starts_with("dm-") {
        return Ok(());
    }
    let token = headers
        .get("x-lightchat-direct-token")
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| ApiError {
            status: StatusCode::FORBIDDEN,
            message: "questa chat privata richiede il suo invito personale".into(),
        })?;
    let row = sqlx::query(
        "SELECT owner_identity, owner_token_hash, peer_identity, peer_token_hash FROM lightchat_direct_rooms WHERE room_id = $1",
    )
    .bind(room)
    .fetch_optional(&state.pool)
    .await
    .map_err(ApiError::internal)?
    .ok_or_else(|| ApiError {
        status: StatusCode::NOT_FOUND,
        message: "chat privata inesistente o rimossa".into(),
    })?;
    let owner_identity: String = row.try_get("owner_identity").map_err(ApiError::internal)?;
    let owner_hash: Vec<u8> = row
        .try_get("owner_token_hash")
        .map_err(ApiError::internal)?;
    let peer_identity: Option<String> = row.try_get("peer_identity").map_err(ApiError::internal)?;
    let peer_hash: Option<Vec<u8>> = row.try_get("peer_token_hash").map_err(ApiError::internal)?;
    let authorized = match member_identity {
        Some(identity) => matches_direct_member(
            token,
            identity,
            &owner_identity,
            &owner_hash,
            peer_identity.as_deref(),
            peer_hash.as_deref(),
        ),
        None => matches_direct_credential(token, &owner_hash, peer_hash.as_deref()),
    };
    if authorized {
        Ok(())
    } else if member_identity.is_some() {
        Err(ApiError {
            status: StatusCode::FORBIDDEN,
            message: "la credenziale privata non corrisponde all'identità richiesta".into(),
        })
    } else {
        Err(ApiError {
            status: StatusCode::FORBIDDEN,
            message: "non sei uno dei due partecipanti autorizzati a questa chat".into(),
        })
    }
}

fn matches_direct_credential(token: &str, owner_hash: &[u8], peer_hash: Option<&[u8]>) -> bool {
    // The per-member random credential is authoritative; local client identities can change.
    let supplied_hash = digest(token);
    let owner_matches = constant_time_eq(&supplied_hash, owner_hash);
    let peer_matches = peer_hash
        .map(|expected| constant_time_eq(&supplied_hash, expected))
        .unwrap_or(false);
    owner_matches | peer_matches
}

fn matches_direct_member(
    token: &str,
    member_identity: &str,
    owner_identity: &str,
    owner_hash: &[u8],
    peer_identity: Option<&str>,
    peer_hash: Option<&[u8]>,
) -> bool {
    let supplied_hash = digest(token);
    let owner_matches =
        member_identity == owner_identity && constant_time_eq(&supplied_hash, owner_hash);
    let peer_matches = match (peer_identity, peer_hash) {
        (Some(identity), Some(hash)) => {
            member_identity == identity && constant_time_eq(&supplied_hash, hash)
        }
        _ => false,
    };
    owner_matches | peer_matches
}

fn is_direct_member_identity(identity: &str, member_identity: &str) -> bool {
    identity == member_identity || identity == format!("{member_identity}-voice")
}

async fn create_direct_room(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<DirectCreateRequest>,
) -> Result<Json<DirectCreateResponse>, ApiError> {
    authorized(&state, &headers)?;
    if request.identity.trim().is_empty()
        || request.identity.len() > 128
        || request.name.trim().is_empty()
        || request.name.chars().count() > 128
        || request.peer_name.trim().is_empty()
        || request.peer_name.chars().count() > 128
    {
        return Err(ApiError::bad_request("identità e nomi dei partecipanti non validi"));
    }
    let room = format!("dm-{}", uuid::Uuid::new_v4().simple());
    let credential = format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
    let invite_code = format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
    sqlx::query(
        "INSERT INTO lightchat_direct_rooms (room_id, owner_identity, owner_name, owner_token_hash, invite_hash) VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(&room)
    .bind(&request.identity)
    .bind(request.name.trim())
    .bind(digest(&credential))
    .bind(digest(&invite_code))
    .execute(&state.pool)
    .await
    .map_err(ApiError::internal)?;
    Ok(Json(DirectCreateResponse { room, credential, invite_code }))
}

async fn accept_direct_room(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<DirectAcceptRequest>,
) -> Result<Json<DirectAcceptResponse>, ApiError> {
    authorized(&state, &headers)?;
    if !request.room.starts_with("dm-")
        || request.room.len() > 128
        || request.identity.trim().is_empty()
        || request.identity.len() > 128
        || request.name.trim().is_empty()
        || request.name.chars().count() > 128
        || request.invite_code.len() < 32
        || request.invite_code.len() > 128
    {
        return Err(ApiError::bad_request("invito o identità non validi"));
    }
    let mut transaction = state.pool.begin().await.map_err(ApiError::internal)?;
    let row = sqlx::query(
        "SELECT owner_identity, owner_name, peer_identity, invite_hash FROM lightchat_direct_rooms WHERE room_id = $1 FOR UPDATE",
    )
    .bind(&request.room)
    .fetch_optional(&mut *transaction)
    .await
    .map_err(ApiError::internal)?
    .ok_or_else(|| ApiError {
        status: StatusCode::NOT_FOUND,
        message: "invito scaduto o chat privata inesistente".into(),
    })?;
    let owner_identity: String = row.try_get("owner_identity").map_err(ApiError::internal)?;
    let owner_name: String = row.try_get("owner_name").map_err(ApiError::internal)?;
    let peer_identity: Option<String> = row.try_get("peer_identity").map_err(ApiError::internal)?;
    let invite_hash: Vec<u8> = row.try_get("invite_hash").map_err(ApiError::internal)?;
    if request.identity == owner_identity {
        return Err(ApiError::bad_request("non puoi accettare il tuo stesso invito"));
    }
    if peer_identity.is_some() {
        return Err(ApiError {
            status: StatusCode::CONFLICT,
            message: "questa conversazione privata ha già il suo secondo partecipante".into(),
        });
    }
    if !constant_time_eq(&digest(&request.invite_code), &invite_hash) {
        return Err(ApiError {
            status: StatusCode::UNAUTHORIZED,
            message: "codice invito errato o già utilizzato".into(),
        });
    }
    let credential = format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
    sqlx::query(
        "UPDATE lightchat_direct_rooms SET peer_identity = $2, peer_name = $3, peer_token_hash = $4, invite_hash = ''::bytea WHERE room_id = $1",
    )
    .bind(&request.room)
    .bind(&request.identity)
    .bind(request.name.trim())
    .bind(digest(&credential))
    .execute(&mut *transaction)
    .await
    .map_err(ApiError::internal)?;
    transaction.commit().await.map_err(ApiError::internal)?;
    Ok(Json(DirectAcceptResponse { room: request.room, credential, peer_name: owner_name }))
}

fn constant_time_eq(left: &[u8], right: &[u8]) -> bool {
    if left.len() != right.len() {
        return false;
    }
    left.iter()
        .zip(right)
        .fold(0_u8, |diff, (a, b)| diff | (a ^ b))
        == 0
}

async fn health(State(state): State<AppState>) -> Result<Json<serde_json::Value>, ApiError> {
    sqlx::query("SELECT 1")
        .execute(&state.pool)
        .await
        .map_err(ApiError::internal)?;
    Ok(Json(serde_json::json!({ "status": "ok" })))
}

async fn issue_token(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<TokenRequest>,
) -> Result<Json<TokenResponse>, ApiError> {
    authorized(&state, &headers)?;
    if request.identity.trim().is_empty()
        || request.identity.len() > 128
        || request.name.trim().is_empty()
        || request.name.chars().count() > 128
        || request.room.trim().is_empty()
        || request.room.len() > 128
    {
        return Err(ApiError::bad_request("identity, nome o stanza non validi"));
    }
    let direct_member = if request.room.starts_with("dm-") {
        let member = headers
            .get("x-lightchat-member")
            .and_then(|value| value.to_str().ok())
            .filter(|value| !value.trim().is_empty())
            .ok_or_else(|| ApiError {
                status: StatusCode::FORBIDDEN,
                message: "identità della chat privata mancante; riconnettiti con il tuo invito".into(),
            })?;
        if request.member_identity.as_deref() != Some(member)
            || !is_direct_member_identity(&request.identity, member)
        {
            return Err(ApiError {
                status: StatusCode::FORBIDDEN,
                message: "la chat privata accetta solo la tua identità autorizzata".into(),
            });
        }
        Some(member.to_owned())
    } else {
        None
    };
    authorize_direct_room(&state, &headers, &request.room, direct_member.as_deref()).await?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(ApiError::internal)?
        .as_secs();
    let expires_at = now.saturating_add(TOKEN_TTL_SECS);
    let claims = Claims {
        iss: state.livekit_key.clone(),
        sub: request.identity,
        name: request.name,
        iat: now,
        nbf: now,
        exp: expires_at,
        video: VideoGrant {
            room: request.room,
            room_join: true,
            can_publish: true,
            can_publish_data: true,
            can_subscribe: true,
        },
    };
    let token = encode(
        &Header::new(Algorithm::HS256),
        &claims,
        &EncodingKey::from_secret(state.livekit_secret.as_bytes()),
    )
    .map_err(ApiError::internal)?;
    Ok(Json(TokenResponse {
        livekit_url: state.livekit_url,
        token,
        expires_at,
    }))
}

async fn snapshot(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<SnapshotQuery>,
) -> Result<Response, ApiError> {
    authorized(&state, &headers)?;
    if query.room.trim().is_empty() || query.room.len() > 128 {
        return Err(ApiError::bad_request("room non valida"));
    }
    authorize_direct_room(&state, &headers, &query.room, None).await?;
    let row = sqlx::query("SELECT state FROM lightchat_state WHERE singleton = TRUE")
        .fetch_one(&state.pool)
        .await
        .map_err(ApiError::internal)?;
    let stored: SqlJson<WorkspaceState> = row.try_get("state").map_err(ApiError::internal)?;
    let workspace = stored.0;
    if query
        .since
        .is_some_and(|revision| revision >= 0 && revision as u64 >= workspace.revision)
    {
        return Ok(StatusCode::NO_CONTENT.into_response());
    }
    let messages = visible_messages(&workspace, &query.room);
    let response = SnapshotResponse {
        revision: workspace.revision,
        servers: workspace.servers,
        messages,
        invites: workspace.invites,
    };
    Ok(Json(response).into_response())
}

async fn mutate(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<MutationRequest>,
) -> Result<Json<MutationResponse>, ApiError> {
    authorized(&state, &headers)?;
    if request.event_id.trim().is_empty() || request.event_id.len() > MAX_EVENT_ID {
        return Err(ApiError::bad_request("eventId non valido"));
    }
    if request.room.len() > 128 {
        return Err(ApiError::bad_request("room non valida"));
    }
    authorize_direct_room(&state, &headers, &request.room, None).await?;
    if request.room.starts_with("dm-") && request.directory.is_some() {
        return Err(ApiError::bad_request("una chat privata non contiene una directory condivisa"));
    }
    let mutation = match (request.chat, request.directory) {
        (Some(chat), None) => PersistMutation::Chat(chat),
        (None, Some(directory)) => PersistMutation::Directory(directory),
        _ => return Err(ApiError::bad_request("inviare un solo evento")),
    };

    let mut transaction = state.pool.begin().await.map_err(ApiError::internal)?;
    let row = sqlx::query("SELECT state FROM lightchat_state WHERE singleton = TRUE FOR UPDATE")
        .fetch_one(&mut *transaction)
        .await
        .map_err(ApiError::internal)?;
    let stored: SqlJson<WorkspaceState> = row.try_get("state").map_err(ApiError::internal)?;
    let mut workspace = stored.0;
    let duplicate = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM lightchat_mutations WHERE event_id = $1)",
    )
    .bind(&request.event_id)
    .fetch_one(&mut *transaction)
    .await
    .map_err(ApiError::internal)?;
    let changed = apply_mutation(&mut workspace, duplicate, &request.room, &mutation)
        .map_err(ApiError::bad_request)?;
    if !duplicate {
        sqlx::query(
            "INSERT INTO lightchat_mutations(event_id, applied_revision) VALUES ($1, $2)",
        )
        .bind(&request.event_id)
        .bind(workspace.revision as i64)
        .execute(&mut *transaction)
        .await
        .map_err(ApiError::internal)?;
        if changed {
            sqlx::query("UPDATE lightchat_state SET state = $1 WHERE singleton = TRUE")
                .bind(SqlJson(&workspace))
                .execute(&mut *transaction)
                .await
                .map_err(ApiError::internal)?;
        }
    }
    transaction.commit().await.map_err(ApiError::internal)?;
    Ok(Json(MutationResponse {
        revision: workspace.revision,
        duplicate,
        changed,
    }))
}
