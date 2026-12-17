# Liberty Connect

Windows x64 companion suite for **ER:LC (Emergency Response: Liberty County)** private servers:

- **`LibertyConnect-Host.exe`** — Host-local Manager Studio + optional ER:LC API v2 bridge (sole holder of `Server-Key` via Windows DPAPI `safeStorage`)
- **`LibertyConnect-Phone.exe`** — Player companion phone (Messaging, Calls, Private 911, Camera/Photos local store + ephemeral relay, Maps, Utilities, `.lcapp.html` AI Prompt Generator & Sandboxed Store)
- **`LibertyConnect-Tablet.exe`** — Police/Sheriff MDT/CAD + Records/BOLO and Fire/EMS Responder Dispatch workspace

> Unofficial fan companion. Not affiliated with PRC, Roblox, or any real-world emergency service.

## Documentation & Commands
- Owner Setup Guide: [docs/QUICKSTART.md](docs/QUICKSTART.md)
- Implementation Plan: [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md)
- Firebase RTDB Security Rules: [database.rules.json](database.rules.json)

```powershell
npm run typecheck
npm run lint
npm run test:unit
npm run build:apps
npm run test:e2e
npm run package:all
npm run audit:packaging
npm run test:packaged
```
