---
id: secrets
name: Nothing sensitive leaves the addon
paths: ['src/**']
---

The bank return address, the authorization code, the state, the private key and the signed token may appear only in the field where the user enters them (the paste field in `AuthHandoff`, the key field in Settings). Never log them, put them in an error message or a report, or show them anywhere else afterwards. All I/O goes through `ctx.api`; the addon does not call `fetch` directly.
