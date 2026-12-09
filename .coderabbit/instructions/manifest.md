---
id: manifest
name: Minimal manifest
paths: ['manifest.json']
---

Keep `permissions` and `network.allowedHosts` minimal: each addition shows a consent dialog at install and needs a reason in the pull request. The `id` must stay `enable-banking-connect`; changing it forces a migration on every user.
