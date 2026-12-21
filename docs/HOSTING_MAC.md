# Ospitare INTERLUDE su una VM macOS

Questa procedura usa PostgreSQL e l'immagine API presenti nel repository; LiveKit
resta su LiveKit Cloud. Non modifica `server/docker-compose.yml` e non avvia né
configura alcun servizio per conto del lettore.

## Architettura e prerequisiti

- `server/api/Dockerfile` compila e avvia l'API Rust sulla piattaforma Docker
  nativa della macchina (`linux/arm64` su Apple Silicon o `linux/amd64` su Intel).
- L'API usa `BIND=0.0.0.0:8080` nel container. Pubblicare quella porta solo su
  `127.0.0.1` del Mac; PostgreSQL deve rimanere sulla rete Docker privata.
- `server/docker-compose.yml` contiene anche LiveKit self-hosted e pubblica
  PostgreSQL su tutte le interfacce: **non usarlo per questa architettura Cloud**.
- Servono Docker Desktop, Homebrew/Caddy, un dominio con DNS verso il Mac e una
  connessione che accetti traffico HTTPS in ingresso. Se la VM è dietro NAT,
  configurare rete/port forwarding solo se consentito dall'host; con CGNAT
  serve un tunnel o un relay gestito separatamente. Nessun tunnel è configurato
  da questa guida.

## 1. Preparare i segreti sul Mac

Avvia Docker Desktop, abilita l'avvio al login e attendi che il motore risponda:

```bash
docker version
```

In una cartella privata, crea due file non sincronizzati con permessi ristretti.
Il container PostgreSQL riceverà solo le credenziali DB; le chiavi LiveKit e il
codice client restano nell'ambiente API. Genera valori casuali e sostituisci i
segnaposto localmente; non incollare API key/secret LiveKit in chat, nel client
o nel repository.

```bash
mkdir -p "$HOME/interlude-host"
cd "$HOME/interlude-host"
umask 077
touch .env.db .env.api
chmod 600 .env.db .env.api
```

Inserisci in `.env.db`:

```dotenv
POSTGRES_DB=interlude
POSTGRES_USER=interlude
POSTGRES_PASSWORD=INSERIRE_PASSWORD_CASUALE_HEX
```

Inserisci in `.env.api` (la password in `DATABASE_URL` deve essere la stessa di
`POSTGRES_PASSWORD`):

```dotenv
DATABASE_URL=postgres://interlude:INSERIRE_LA_STESSA_PASSWORD@interlude-db:5432/interlude
LIGHTCHAT_ACCESS_CODE=INSERIRE_CODICE_ACCESSO_CASUALE_HEX
LIVEKIT_URL=wss://SOSTITUIRE_CON_ENDPOINT_CLOUD
LIVEKIT_API_KEY=SOSTITUIRE_LOCALMENTE
LIVEKIT_API_SECRET=SOSTITUIRE_LOCALMENTE
BIND=0.0.0.0:8080
```

Per ottenere stringhe esadecimali senza stamparle in output o nei log, usare
`openssl rand -hex 24` per la password DB e `openssl rand -hex 32` per il codice
di accesso. Inserire le chiavi LiveKit del progetto Cloud solo nel file
`.env.api` del server. Il client riceve dall'API soltanto URL Cloud e token
temporanei.

## 2. Avviare PostgreSQL e l'API

Dalla radice del checkout INTERLUDE:

```bash
docker network create interlude-online
docker volume create interlude-pgdata
docker run -d --name interlude-db --restart unless-stopped \
  --network interlude-online --env-file "$HOME/interlude-host/.env.db" \
  --log-driver json-file --log-opt max-size=10m --log-opt max-file=5 \
  -p 127.0.0.1:5432:5432 \
  -v interlude-pgdata:/var/lib/postgresql/data postgres:16-alpine

docker build -f server/api/Dockerfile -t interlude-api:beta .
docker run -d --name interlude-api --restart unless-stopped \
  --network interlude-online --env-file "$HOME/interlude-host/.env.api" \
  --log-driver json-file --log-opt max-size=10m --log-opt max-file=5 \
  -p 127.0.0.1:8080:8080 interlude-api:beta
```

Il database ha volume persistente ma la porta è raggiungibile soltanto dal Mac.
Le migrazioni sono applicate dall'API all'avvio. Controllare lo stato e la
healthcheck:

```bash
docker ps
curl --fail http://127.0.0.1:8080/healthz
```

L'API scrive una riga per richiesta nei log del container con request-id,
metodo, route predefinita, status HTTP e durata. Non registra URL completi,
query, header o corpi delle richieste. Docker conserva fino a cinque file da
10 MB per container. Prima di ricreare l'API, archivia il log corrente:

```bash
mkdir -p "$HOME/interlude-backups"
docker logs --timestamps interlude-api \
  > "$HOME/interlude-backups/api-$(date +%Y%m%d-%H%M%S).log" 2>&1
```

Per consultare le ultime righe senza archiviarle:

```bash
docker logs --tail 200 --timestamps interlude-api
```

I log possono includere timestamp e stato delle connessioni. Conservali
privatamente e non aggiungere log di header, token, codici d'accesso o body.

Per aggiornare l'API dopo aver verificato il nuovo build, ricostruire
`interlude-api:beta`, quindi ricreare solo il container API; non rimuovere il
volume `interlude-pgdata`. Archivia prima i log come sopra: la rotazione Docker
limita lo spazio occupato, ma non sostituisce un archivio prima della
ricreazione del container.

## 3. HTTPS e indirizzo per i client

Installare Caddy con Homebrew e usare un Caddyfile equivalente a:

```text
chat.example.net {
    log {
        format filter {
            request>uri delete
            request>headers delete
        }
        output file {$HOME}/interlude-logs/access.log {
            roll_size 10mb
            roll_keep 5
        }
    }
    reverse_proxy 127.0.0.1:8080
}
```

Sostituire il dominio, puntare il record DNS al Mac e avviare Caddy come servizio
del login:

```bash
brew install caddy
mkdir -p "$(brew --prefix)/etc"
mkdir -p "$HOME/interlude-logs"
chmod 700 "$HOME/interlude-logs"
nano "$(brew --prefix)/etc/Caddyfile"
caddy validate --config "$(brew --prefix)/etc/Caddyfile" --adapter caddyfile
brew services start caddy
```

Configurare il firewall/rete in modo da consentire solo TCP 80/443 verso Caddy;
Caddy gestisce il certificato TLS. Non inoltrare né aprire TCP 5432. Verificare
`https://chat.example.net/healthz` da una rete esterna prima di distribuire
l'indirizzo. Se il Mac non è direttamente raggiungibile, usare una soluzione
HTTPS/tunnel mantenuta e verificata separatamente, senza esporre PostgreSQL.

Su ciascun client Windows, **Impostazioni → Connessione**:

- Indirizzo API: `https://chat.example.net`
- Codice di accesso: il valore di `LIGHTCHAT_ACCESS_CODE`
- Indirizzo LiveKit personalizzato: lasciare vuoto; l'API restituisce
  l'endpoint `wss://` del progetto LiveKit Cloud.

Non mettere API key o API secret LiveKit in questi campi.

## 4. Avvio automatico e continuità

- Abilitare **Start Docker Desktop when you sign in** nelle impostazioni di
  Docker Desktop. I container usano `--restart unless-stopped` e ripartono
  quando Docker torna disponibile.
- `brew services start caddy` registra Caddy come servizio utente; verificare
  dopo logout/riavvio con `brew services list`, `docker ps` e la richiesta
  HTTPS esterna.
- Impedire sospensione/ibernazione della VM, predisporre riavvio dopo blackout
  e verificare che Docker Desktop parta al login automatico dell'account
  host. L'API non è disponibile mentre Docker è fermo.
- Se la VM deve servire prima del login di un utente, configurare un servizio
  di sistema appropriato e provarlo dopo un riavvio completo; l'avvio al login
  standard non equivale a un daemon disponibile prima del login.

## 5. Backup e ripristino

Un dump manuale coerente del database:

```bash
mkdir -p "$HOME/interlude-backups"
chmod 700 "$HOME/interlude-backups"
umask 077
docker exec interlude-db sh -c \
  'PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  > "$HOME/interlude-backups/interlude-$(date +%Y%m%d-%H%M%S).sql"
```

Pianificare questo comando con `launchd` o uno strumento di backup macOS,
conservare copie cifrate anche fuori dal Mac e definire una rotazione con spazio
disco sufficiente. Per ripristinare in un database pulito:

```bash
cat "$HOME/interlude-backups/FILE.sql" | docker exec -i interlude-db \
  sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" "$POSTGRES_DB"'
```

Prima di affidarsi ai backup, provare periodicamente il ripristino su un
database separato e controllare che server, canali, messaggi, thread e reazioni
ricompaiano. Questa procedura non è stata eseguita su una VM Mac da questo
ambiente.

## Limiti

Il codice condiviso autorizza tutti i client beta allo stesso archivio: non ci
sono account, ruoli o isolamento multi-tenant per i server pubblici. I DM
usano invece credenziali per partecipante e inviti monouso. Proteggere `.env`,
limitare chi riceve il codice, applicare aggiornamenti di sistema e monitorare
spazio, backup e log. TLS e avvio automatico vanno collaudati sulla VM reale;
questa guida non configura DNS, firewall, router, Caddy, LiveKit Cloud o backup.
