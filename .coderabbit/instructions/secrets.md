---
id: secrets
name: Nothing sensitive leaves the addon
paths: ['src/**']
---

Never log or show the bank return address, the authorisation code, the state, the private key or the signed token. All I/O goes through `ctx.api`; the addon does not call `fetch` directly.
