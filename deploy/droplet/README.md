# Droplet (staging + playtest production)

Server image from GHCR on the stakeholder's DigitalOcean droplet. DB on Neon.
To stand up Azure App Service as a fallback, see [`../azure-appservice`](../azure-appservice/README.md).

## Setup

- **Shared host: add only.** Our files live in `/opt/citysettlers`; don't
  change other apps, users, sshd or the firewall.
- **Docker:** Compose project `citysettlers` (`compose.tunnel.yml`), image
  `ghcr.io/changeplusplusvandy/civicdesigncenter:main` (private: org rules forbid public packages).
- **Ports:** 80/443 are already bound by another app, so traffic comes in
  through a Cloudflare named tunnel (no inbound ports). The server also binds
  `127.0.0.1:${HOST_PORT}` (default 3000) for debugging.
- **Tunnel:** use the existing Cloudflare tunnel; do not create another. In
  the Cloudflare dashboard, its public hostname (the subdomain) must point to
  `http://server:3000`. Its token is `TUNNEL_TOKEN` in `.env`.
- **GitHub Environment `droplet`** (`main` only): secrets `DROPLET_SSH_KEY`,
  `DROPLET_KNOWN_HOSTS`, `DROPLET_HOST`; variable `DROPLET_USER`.
- **GitHub Environment `neon`** (`main` only): secret `DATABASE_URL_DIRECT`,
  the direct Neon URL. Without it the workflow fails and nothing deploys.

First time, as root on the droplet:

```sh
base=https://raw.githubusercontent.com/ChangePlusPlusVandy/civicdesigncenter/main/deploy/droplet
curl -fsSLO "$base/bootstrap.sh" && curl -fsSLO "$base/configure.sh"
bash bootstrap.sh --no-user
bash configure.sh
```

`bootstrap.sh` installs Docker if missing, creates `/opt/citysettlers` and
installs `deploy.sh`. `configure.sh` asks for the public address, the tunnel
token, the Neon pooled URL and the teacher invite code, writes `.env`
(mode 600) with a new `SESSION_SECRET`, starts the containers and checks the
public address. Run it again to change a setting. It keeps `SESSION_SECRET`,
because a new one signs every teacher out and voids every PIN. Optional
settings (`CORS_ORIGINS`, Google sign-in) go in `.env` by hand; see
[`.env.example`](../../.env.example).

## Deploy

`deploy-droplet.yml` runs after each `Server image` build on `main`. It waits
for CI on that commit, migrates Neon (ARCH-075), then deploys. Its SSH
key is restricted to `deploy.sh`, which downloads the compose file from the
commit being deployed, pulls with the job's short-lived `GITHUB_TOKEN` (then
logs out; no registry credential is stored on the host), runs `up -d` and waits
for `/healthz`:

```
command="/opt/citysettlers/deploy.sh",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty ssh-ed25519 AAAA...
```

Manual: run the workflow (`gh workflow run deploy-droplet.yml`). Logs:
`docker compose logs -f server` (or `tunnel`). Test: `ssh -L 3000:127.0.0.1:3000 root@<host>`,
then http://localhost:3000/healthz.

## Own droplet

`cloud-init.yaml` + `compose.yml` + `Caddyfile` (Caddy on 80/443 with
automatic HTTPS for `SITE_ADDRESS`).
