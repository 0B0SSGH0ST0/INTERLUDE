use crate::protocol::{ChatEvent, DirectoryEvent, InviteCode, Message, ServerInfo};
use serde::{Deserialize, Serialize};

const REQUEST_TIMEOUT_SECS: u64 = 10;

#[derive(Clone)]
pub struct CloudClient {
    api_url: String,
    access_code: String,
    client: reqwest::Client,
    direct_member: Option<String>,
    direct_token: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudSnapshot {
    pub revision: u64,
    pub servers: Vec<ServerInfo>,
    pub messages: Vec<Message>,
    pub invites: Vec<InviteCode>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveKitCredentials {
    pub livekit_url: String,
    pub token: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectRoomCreated {
    pub room: String,
    pub credential: String,
    pub invite_code: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectRoomAccepted {
    pub room: String,
    pub credential: String,
    pub peer_name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TokenRequest<'a> {
    identity: &'a str,
    name: &'a str,
    room: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    member_identity: Option<&'a str>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DirectCreateRequest<'a> {
    identity: &'a str,
    name: &'a str,
    peer_name: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DirectAcceptRequest<'a> {
    room: &'a str,
    invite_code: &'a str,
    identity: &'a str,
    name: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MutationRequest<'a, T> {
    event_id: &'a str,
    room: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    chat: Option<&'a T>,
    #[serde(skip_serializing_if = "Option::is_none")]
    directory: Option<&'a T>,
}

#[derive(Deserialize)]
struct ErrorResponse {
    error: String,
}

impl CloudClient {
    /// Builds an online client if both settings are present; empty values keep local mode.
    pub fn from_optional(
        api_url: Option<&str>,
        access_code: Option<&str>,
    ) -> Result<Option<Self>, String> {
        let api_url = api_url.unwrap_or_default().trim();
        let access_code = access_code.unwrap_or_default().trim();
        match (api_url.is_empty(), access_code.is_empty()) {
            (true, true) => Ok(None),
            (false, false) => Self::new(api_url, access_code).map(Some),
            _ => Err("Configura sia l'indirizzo API sia il codice di accesso online".into()),
        }
    }

    /// Validates online API settings and creates an authenticated HTTP client.
    pub fn new(api_url: &str, access_code: &str) -> Result<Self, String> {
        let api_url = normalize_api_url(api_url)?;
        if access_code.trim().len() < 32 || access_code.chars().any(char::is_whitespace) {
            return Err("Il codice di accesso deve contenere almeno 32 caratteri senza spazi".into());
        }
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(REQUEST_TIMEOUT_SECS))
            .build()
            .map_err(|error| format!("Configurazione HTTP non riuscita: {error}"))?;
        Ok(Self {
            api_url,
            access_code: access_code.to_owned(),
            client,
            direct_member: None,
            direct_token: None,
        })
    }

    /// Adds the per-conversation credential used to enforce private room membership.
    pub fn for_direct(mut self, identity: &str, credential: &str) -> Self {
        self.direct_member = Some(identity.to_owned());
        self.direct_token = Some(credential.to_owned());
        self
    }

    /// Creates a private conversation and a one-time invitation for its second participant.
    pub async fn create_direct_room(
        &self,
        identity: &str,
        name: &str,
        peer_name: &str,
    ) -> Result<DirectRoomCreated, String> {
        let response = self
            .authorized(self.client.post(self.endpoint("v1/direct/create")))
            .json(&DirectCreateRequest { identity, name, peer_name })
            .send()
            .await
            .map_err(|error| format!("Creazione chat privata fallita: {error}"))?;
        if !response.status().is_success() {
            return Err(response_error(response).await);
        }
        response.json().await.map_err(|error| format!("Risposta chat privata non valida: {error}"))
    }

    /// Accepts a one-time invitation and registers the second member of a private conversation.
    pub async fn accept_direct_room(
        &self,
        room: &str,
        invite_code: &str,
        identity: &str,
        name: &str,
    ) -> Result<DirectRoomAccepted, String> {
        let response = self
            .authorized(self.client.post(self.endpoint("v1/direct/accept")))
            .json(&DirectAcceptRequest { room, invite_code, identity, name })
            .send()
            .await
            .map_err(|error| format!("Accettazione invito fallita: {error}"))?;
        if !response.status().is_success() {
            return Err(response_error(response).await);
        }
        response.json().await.map_err(|error| format!("Risposta invito non valida: {error}"))
    }

    /// Requests a short-lived LiveKit token from the trusted application API.
    pub async fn livekit_credentials(
        &self,
        identity: &str,
        name: &str,
        room: &str,
    ) -> Result<LiveKitCredentials, String> {
        let response = self
            .authorized(self.client.post(self.endpoint("v1/livekit/token")))
            .json(&TokenRequest {
                identity,
                name,
                room,
                member_identity: self.direct_member.as_deref(),
            })
            .send()
            .await
            .map_err(|error| format!("API online non raggiungibile: {error}"))?;
        if !response.status().is_success() {
            return Err(response_error(response).await);
        }
        response
            .json()
            .await
            .map_err(|error| format!("Risposta token non valida: {error}"))
    }

    /// Fetches the persistent directory and channel history after `revision`.
    pub async fn snapshot(
        &self,
        room: &str,
        revision: Option<u64>,
    ) -> Result<Option<CloudSnapshot>, String> {
        let mut request = self
            .authorized(self.client.get(self.endpoint("v1/snapshot")))
            .query(&[("room", room)]);
        if let Some(revision) = revision {
            request = request.query(&[("since", revision.to_string())]);
        }
        let response = request
            .send()
            .await
            .map_err(|error| format!("Archivio online non raggiungibile: {error}"))?;
        if response.status() == reqwest::StatusCode::NO_CONTENT {
            return Ok(None);
        }
        if !response.status().is_success() {
            return Err(response_error(response).await);
        }
        response
            .json()
            .await
            .map(Some)
            .map_err(|error| format!("Snapshot online non valido: {error}"))
    }

    /// Persists an idempotent chat mutation before it is broadcast over LiveKit.
    pub async fn persist_chat(
        &self,
        event_id: &str,
        room: &str,
        event: &ChatEvent,
    ) -> Result<u64, String> {
        let response = self
            .authorized(self.client.post(self.endpoint("v1/mutation")))
            .json(&MutationRequest {
                event_id,
                room,
                chat: Some(event),
                directory: None::<&ChatEvent>,
            })
            .send()
            .await
            .map_err(|error| format!("Salvataggio chat online fallito: {error}"))?;
        self.read_revision(response).await
    }

    /// Persists a server, channel or invite mutation.
    pub async fn persist_directory(
        &self,
        event_id: &str,
        room: &str,
        event: &DirectoryEvent,
    ) -> Result<u64, String> {
        let response = self
            .authorized(self.client.post(self.endpoint("v1/mutation")))
            .json(&MutationRequest {
                event_id,
                room,
                chat: None::<&DirectoryEvent>,
                directory: Some(event),
            })
            .send()
            .await
            .map_err(|error| format!("Salvataggio directory online fallito: {error}"))?;
        self.read_revision(response).await
    }

    fn authorized(&self, request: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
        let request = request.bearer_auth(&self.access_code);
        match (self.direct_member.as_deref(), self.direct_token.as_deref()) {
            (Some(identity), Some(token)) => request
                .header("x-lightchat-member", identity)
                .header("x-lightchat-direct-token", token),
            _ => request,
        }
    }

    fn endpoint(&self, path: &str) -> String {
        format!("{}/{}", self.api_url, path)
    }

    async fn read_revision(&self, response: reqwest::Response) -> Result<u64, String> {
        if !response.status().is_success() {
            return Err(response_error(response).await);
        }
        #[derive(Deserialize)]
        struct MutationResponse {
            revision: u64,
        }
        response
            .json::<MutationResponse>()
            .await
            .map(|result| result.revision)
            .map_err(|error| format!("Risposta archivio non valida: {error}"))
    }
}

/// Validates the API URL; insecure HTTP is only accepted on loopback.
pub fn normalize_api_url(value: &str) -> Result<String, String> {
    let trimmed = value.trim().trim_end_matches('/');
    let parsed = reqwest::Url::parse(trimmed)
        .map_err(|_| "Indirizzo API non valido".to_owned())?;
    let local_http = parsed.scheme() == "http"
        && parsed
            .host_str()
            .map(|host| host == "localhost" || host == "127.0.0.1" || host == "[::1]")
            .unwrap_or(false);
    if (parsed.scheme() != "https" && !local_http)
        || parsed.host_str().is_none()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
        || trimmed.chars().any(char::is_whitespace)
    {
        return Err("Usa HTTPS per l'API online; HTTP è consentito solo su localhost".into());
    }
    Ok(trimmed.to_owned())
}

async fn response_error(response: reqwest::Response) -> String {
    let status = response.status();
    let request_id = response
        .headers()
        .get("x-request-id")
        .and_then(|value| value.to_str().ok())
        .filter(|value| valid_request_id(value))
        .map(str::to_owned);
    let context = request_id
        .map(|id| format!("API online ({status}, richiesta {id})"))
        .unwrap_or_else(|| format!("API online ({status})"));
    match response.json::<ErrorResponse>().await {
        Ok(body) => format!("{context}: {}", body.error),
        Err(_) => format!("{context}: richiesta rifiutata"),
    }
}

fn valid_request_id(value: &str) -> bool {
    value.len() == 32 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn api_url_requires_tls_except_local_development() {
        assert_eq!(
            normalize_api_url(" https://api.example.test/ ").ok().as_deref(),
            Some("https://api.example.test")
        );
        assert_eq!(
            normalize_api_url("http://127.0.0.1:8080").ok().as_deref(),
            Some("http://127.0.0.1:8080")
        );
        assert!(normalize_api_url("http://api.example.test").is_err());
        assert!(normalize_api_url("https://").is_err());
    }

    #[test]
    fn access_code_must_be_nonempty_and_long() {
        assert!(CloudClient::new("https://api.example.test", "short").is_err());
        assert!(CloudClient::new("https://api.example.test", &"x".repeat(32)).is_ok());
    }

    #[test]
    fn online_configuration_requires_both_api_url_and_code() {
        assert!(CloudClient::from_optional(None, None)
            .map(|client| client.is_none())
            .unwrap_or(false));
        assert!(CloudClient::from_optional(Some("https://api.example.test"), None).is_err());
        assert!(CloudClient::from_optional(None, Some(&"x".repeat(32))).is_err());
    }

    #[test]
    fn response_request_id_is_only_used_when_it_matches_server_format() {
        let valid = "0123456789abcdef0123456789abcdef";
        assert!(valid_request_id(valid));
        assert!(!valid_request_id("/private?token=secret"));
        assert!(!valid_request_id("short"));
    }
}
