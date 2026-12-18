---
name: lightchat-docker
description: >
  Use when modifying docker-compose.yml, livekit.yaml, or any server
  infrastructure. Triggers on: docker, compose, livekit.yaml, redis,
  postgres, port, volume, environment variable, server config.
---

# Docker / Server — LightChat Rules

## docker-compose.yml structure
- livekit: image livekit/livekit:latest, ports 7880, 7881, 50000-50100/udp
- redis: image redis:7-alpine, port 6379
- postgres: image postgres:16-alpine, port 5432
- All services: restart: unless-stopped
- Volumes: redis-data, pg-data

## Rules
- NEVER change port numbers without updating the client config.
- NEVER remove `restart: unless-stopped` from any service.
- NEVER expose Redis or Postgres ports publicly (bind to 127.0.0.1 if remote).
- All secrets in `.env` (gitignored), never hardcoded in compose file.
- `livekit.yaml` is the ONLY place to change LiveKit config. Never use CLI flags.

## livekit.yaml (minimal)
- port: 7880
- bind_addresses: ["0.0.0.0"]
- rtc.udp_port: 50000
- rtc.tcp_port: 7881
- rtc.use_external_ip: false
- redis.address: redis:6379
- keys: default: {API_KEY}:{API_SECRET}

## Commands
- Start: `docker compose up -d`
- Stop: `docker compose down` (preserves volumes)
- Stop + wipe: `docker compose down -v` (DESTROYS data — confirm first)
- Logs: `docker compose logs -f livekit`
- Restart: `docker compose restart livekit`
- Update: `docker compose pull && docker compose up -d`

## Oracle Cloud Free Tier notes
- Instance: A1 (ARM, 4 OCPU, 24 GB RAM) — enough for ~100 concurrent users.
- Open ports: 7880/tcp, 7881/tcp, 50000-50100/udp in security list.
- Use Caddy as reverse proxy for 7880 (TLS termination).
- Never run the game server on the same machine as LiveKit.   