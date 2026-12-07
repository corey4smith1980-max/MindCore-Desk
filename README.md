# MindCore-Desk

Self-hosted remote desktop console and agent platform for **MindCore**.

This repository is the live project snapshot used by the MindCore-Desk deployment.

- Product name: **MindCore-Desk**
- Organization domain: **mindcore.network**
- Console / agents: Windows, Linux, macOS, Android (APK builds under server `downloads/`)

## Run (server)

```bash
npm start
# or
node run-mindconnect-desk.mjs
```

## Branding

User-facing product strings use **MindCore-Desk**. Installer and APK build pipelines should set application name, icon, and package labeling to MindCore-Desk.

Legacy protocol compatibility with upstream remote-desktop clients is preserved in the transport layer where required for interoperability.
