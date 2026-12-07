# MindCore-Desk Server — Deployment Paths (YOUR_SERVER_IP)

> **Operator-only:** Copy this file to `docs/private/mindcore-desk-server-deploy-paths.md`
> (gitignored) and fill in your real host, SSH user, and paths.

## CRITICAL: Two parallel install directories may exist
- `/opt/mindcore-desk/mindcore-desk-server` ← **verify** which binary systemd uses
- Legacy paths under `/opt/mindcore-desk-go/` may be unused — confirm before deploy
- Always verify with: `sudo systemctl cat mindcore-desk-server | grep ExecStart`

## Database
- Production uses **PostgreSQL** via `-db "postgres://mindcore-desk:<password>@localhost:5432/mindcore-desk"`
- Query peers: `sudo -u postgres psql mindcore-desk -c "SELECT id FROM peers"`

## Deploy procedure
```
cd mindcore-desk-server && go build -o /tmp/mindcore-desk-server-new .
scp /tmp/mindcore-desk-server-new YOUR_SSH_USER@YOUR_SERVER_IP:/tmp/
ssh YOUR_SSH_USER@YOUR_SERVER_IP 'sudo systemctl stop mindcore-desk-server && \
  sudo cp /tmp/mindcore-desk-server-new /opt/mindcore-desk/mindcore-desk-server && \
  sudo chmod +x /opt/mindcore-desk/mindcore-desk-server && \
  sudo systemctl start mindcore-desk-server'
```

## Verification
- `sudo strings /opt/mindcore-desk/mindcore-desk-server | grep <unique-fix-string>`
- `sudo journalctl -u mindcore-desk-server --since "30 seconds ago"`
