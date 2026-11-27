# Flowplan — standalone service for MIDAD / TEa.G3

This deployment runs Flowplan as a separate application, alongside MIDAD.
It is not bundled into the Next.js/Cloudflare Worker, does not share MIDAD's
PostgreSQL database, and does not change MIDAD's authentication or anonymous
design workflow.

## Architecture and isolation

- MIDAD remains deployed exactly as it is today.
- Flowplan runs in its own Docker container with its own persistent volume
  (flowplan-data) and its own sign-in/accounts.
- Use a separate hostname, for example https://flowplan.example.com.
- The container binds only to 127.0.0.1:3010; an HTTPS reverse proxy
  (Caddy, nginx, Traefik, or an existing hosting proxy) must route that hostname
  to 127.0.0.1:3010.
- Do not point Flowplan at MIDAD's DATABASE_URL, reuse MIDAD cookies, or
  mount MIDAD's data directory into this service.

## Requirements

- A Linux host or VPS with Docker Engine and the Docker Compose plugin.
- Persistent disk storage for the named Docker volume.
- A DNS record and HTTPS reverse proxy for the Flowplan hostname.
- One running Flowplan container when using the default SQLite storage. Do not
  scale this service to multiple replicas.

This is a separate server workload. It cannot run inside the MIDAD Cloudflare
Workers deployment. Keep it on a Docker-capable host and link to its hostname
from the MIDAD deployment only after the service is live.

## Install

From the repository root:

```sh
cd deploy/flowplan
cp .env.example .env
```

Edit .env:

1. Set APP_URL to the exact HTTPS hostname served by your reverse proxy.
2. Generate a unique setup token with openssl rand -hex 24 and place it in
   FLOWPLAN_SETUP_TOKEN.
3. Keep FLOWPLAN_VERSION pinned to the reviewed release.

Start the service:

```sh
docker compose up -d
docker compose ps
docker compose logs --tail=100 flowplan
```

Configure the reverse proxy to send https://flowplan.example.com to
http://127.0.0.1:3010, preserving the Host header and forwarding the
standard X-Forwarded-For and X-Forwarded-Proto headers. Do not expose
port 3010 publicly.

Check health:

```sh
curl --fail https://flowplan.example.com/api/health
```

The response should be HTTP 200 with Flowplan's healthy status. Then create
the first administrator only through:

```
https://flowplan.example.com/register?setup=YOUR_SETUP_TOKEN
```

Treat the setup token as a secret. Retain the .env file securely for future
administration. Back up the persistent Flowplan data and encryption keys
before upgrades.

## Update and rollback

Review the Flowplan changelog and back up the data volume first. Then update the
pinned version in .env and run:

```sh
docker compose pull
docker compose up -d
```

Flowplan performs database migrations on startup. Restoring a backup may be
required to roll back; do not assume an older image can use a newer database.

## License and attribution

Flowplan is a separate upstream application licensed under GNU AGPL-3.0-only.
Its source, copyright notices, and license are maintained in
https://github.com/TEaG3/flowplan. The Flowplan container remains a distinct
program and is not relicensed under MIDAD's MIT license.
If you modify Flowplan and make that modified version available for network
interaction, comply with AGPL-3.0 requirements, including providing the
corresponding source to its users. Preserve upstream notices and review the
license before redistributing modified images.

MIDAD's existing source, deployment, database, and MIT license are unchanged.

## Operational verification

After deployment, verify all of the following on the actual host:

- [ ] docker compose config succeeds with the private .env file.
- [ ] The container is healthy and the public HTTPS health endpoint returns 200.
- [ ] The setup-token flow creates the first administrator.
- [ ] Data survives a container restart (docker compose restart flowplan).
- [ ] MIDAD's existing build, tests, database, and Cloudflare deployment remain
      unchanged.
- [ ] Backups and restore have been tested before production use.

A repository CI run can validate the committed configuration, but it cannot
prove that the external Docker host, DNS, TLS proxy, persistent storage, or
first-account setup are working. Those require deployment-side checks.
