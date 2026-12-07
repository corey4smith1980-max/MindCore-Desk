# MindCore-Desk — Official All-in-One Container Image

**Image:** `ghcr.io/unitronix/mindcore-desk`

This is the **recommended** MindCore-Desk Docker deployment. It bundles the Go server (signal, relay, HTTP API) and the Node.js web console in a single container, managed by supervisord.

## Quick start

```bash
curl -fsSL https://raw.githubusercontent.com/UNITRONIX/MindCore-Desk/main/docker-compose.quick.single.yml -o docker-compose.yml
docker compose pull && docker compose up -d
```

Or use the one-line installer (defaults to this image):

```bash
curl -fsSL https://raw.githubusercontent.com/UNITRONIX/MindCore-Desk/main/install.sh | sudo bash
```

## Update

```bash
docker compose pull && docker compose up -d
```

Pin a release tag with `MINDCORE_DESK_IMAGE_TAG` (see [DOCKER_QUICKSTART.md](DOCKER_QUICKSTART.md)).

## Ports

| Port | Service |
|------|---------|
| 5000 | Web console |
| 21115 | NAT test |
| 21116 | Signal (TCP/UDP) |
| 21117 | Relay |
| 21118–21119 | WebSocket signal/relay |
| 21121 | HTTP API (MindCore-Desk client + REST) |

## Legacy split images

For two-container deployments, use `mindcore-desk-server` and `mindcore-desk-console` with `docker-compose.quick.yml` or `install.sh --split`.
