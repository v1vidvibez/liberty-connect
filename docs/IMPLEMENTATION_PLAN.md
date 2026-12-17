# Liberty Connect — Implementation Plan

Windows x64 companion suite for ER:LC private servers: **Host** (`LibertyConnect-Host.exe` + loopback Manager), **Phone** (`LibertyConnect-Phone.exe`), and **Tablet** (`LibertyConnect-Tablet.exe`, Police/Sheriff MDT/CAD & Fire/EMS responder workspace). Repository: private GitHub repo `liberty-connect` (`UNLICENSED`, All Rights Reserved).

> Plan approved for Phase 1 with updated Firebase Spark architecture, ER:LC API v2 targeting, Electron `~45.8.1` pin, and tightened security/calibration specifications.

---

## 1. Locked Decisions & Toolchain

| Concern | Choice | Rationale |
| :--- | :--- | :--- |
| Assets | Bundled procedural placeholders + generated starter map guide template | 100% offline, zero runtime external URLs; drop-in replacement without code changes |
| Repo Visibility | **Private** (`v1vidvibez/liberty-connect`) | Approved |
| Tablet App | Separate **`LibertyConnect-Tablet.exe`** | Distinct `userData` directory & single-instance lock for concurrent local runs |
| License | **None / Proprietary** (`"license": "UNLICENSED"`, All Rights Reserved) | Approved |
| Runtime | Node 22 LTS-compatible; Electron pinned **`~45.8.1`** | Verified via `electron-vite` + Playwright `_electron` smoke test in Phase 1 |
| Workspaces | **npm workspaces** (`packages/*`, `apps/*`) | Zero extra global tooling; clean `electron-builder` packaging |
| Language | TypeScript `~5.9.3` (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) | Compatible with `typescript-eslint@8.76.0` |
| Renderer | React 19 + Vite (`electron-vite@6`) | Separate `main`, CommonJS `preload` (for `sandbox: true`), and `renderer` builds |
| Schemas | **Zod** (`zod@^4`) in `packages/protocol` | Runtime validation + TS types |
| Backend | **Firebase Realtime Database + Firebase Auth** (Spark `$0` plan) | Zero local `ws` server or `cloudflared` tunnel; no Cloud Functions or Cloud Storage |
| Crypto | Node `crypto` (`randomBytes`, `timingSafeEqual`, `createHash('sha256')`, `createHmac`) | Standard library only |
| Unit tests | **Vitest** | Runs deterministically offline against in-memory `StateStore` / mock API |
| E2E | **Playwright** (`_electron` launcher) | Concurrent multi-app Electron testing |
| Packaging | **electron-builder** `portable` target, `x64`, `asar: true`, `publish: null` | Portable `.exe`, explicit `files` allowlists, zero auto-updater |
| Lint | ESLint 10 + `no-restricted-imports` boundary rules | Source-level isolation enforcement |

---

## 2. Repository Layout

```text
liberty-connect/
├── database.rules.json    # Strict Firebase RTDB role-scoped security rules
├── packages/
│   ├── protocol/          # Zod schemas, envelopes, RBAC matrix, error codes, security/SSRF/media helpers, StateStore & EphemeralMediaRelay
│   ├── ui-kit/            # Original Liberty Connect design system, custom SVG icon set, themes, procedural wallpapers (Phase 3)
│   └── map-core/          # Pure coordinate math, handedness-locked LSQ solver, anchor matcher, A* routing, camera FSM
├── apps/
│   ├── host/              # LibertyConnect-Host.exe: safeStorage vault, ER:LC v2 client, sanitizer, calibration, Setup Wizard, Manager UI
│   ├── phone/             # LibertyConnect-Phone.exe: local media/stores, Firebase client, OS shell + apps (zero Host/ER:LC code)
│   └── tablet/            # LibertyConnect-Tablet.exe: MDT/CAD/Records & Fire/EMS workspace (zero Host/ER:LC code)
├── assets/                # Bundled starter guide JSON, procedural map SVG, drop-in asset docs
├── tests/
│   ├── unit/              # Vitest suites (protocol security, RBAC, media relay, map-core, host, phone, tablet)
│   ├── e2e/               # Playwright _electron smoke + full UI/live-state E2E tests
│   └── packaging/         # ASAR isolation audit (`api.erlc.gg`, `api.policeroleplay.community`, sentinels) & SHA256SUMS
└── docs/                  # Implementation plan & architecture notes
```

### Isolation Enforcement (3 Layers)
1. **Package graph:** `apps/phone` & `apps/tablet` may depend only on `protocol`, `ui-kit`, and `map-core`. Host-only code lives strictly in `apps/host/src/main/**`.
2. **Lint & Build:** ESLint `no-restricted-imports` blocks `apps/host`, `ws`, `safeStorage` host vault, and `erlc` client imports in Phone/Tablet, and blocks Electron/Node primitives in renderers. Workspace packages are bundled cleanly via `electron-vite`, and per-app `electron-builder` `files` allowlists prevent root-hoisted Host dependencies from entering Phone/Tablet ASARs.
3. **Artifact audit:** `tests/packaging` extracts built ASARs and fails if any Phone/Tablet bundle contains Host sentinels (`__LC_HOST_ONLY__`, `Server-Key`, `api.erlc.gg`, `api.policeroleplay.community`, ER:LC client modules).

---

## 3. Architecture & Security Model

```mermaid
flowchart LR
  ERLC["ER:LC API v2 (https://api.erlc.gg/v2)"] -->|"Server-Key (Host DPAPI only)"| HC["Host: API v2 client (GET backoff only)"]
  HC --> SAN["Allowlist Sanitizer -> DTOs"]
  SAN --> CAL["Calibration Engine (handedness-locked)"]
  SAN --> RTDB["Firebase RTDB + Auth (Spark $0)"]
  CAL --> RTDB
  RTDB <-->|"Role-scoped paths + Ephemeral /mediaRelay"| PH["Phone (userData/media)"]
  RTDB <-->|"Role-scoped paths + Ephemeral /mediaRelay"| TB["Tablet (userData/media)"]
  HC <-->|"Typed IPC only"| MGR["Host Manager UI + Setup Wizard (Local BrowserWindow)"]
```

### 3.1 Host-Optional Firebase Spark ($0) Runtime & `database.rules.json`
- **Host-Optional Operation:** Phone and Tablet operate fully against Firebase RTDB even when `LibertyConnect-Host.exe` is closed (Messages/DMs, Lobby, Companion Calls, Private 911, Police MDT/CAD, Records/BOLOs, Wallet/RP ledger, Contacts/Directory, Ephemeral Photo Relay, and Map Search/Manual Pins).
- **`LibertyConnect-Host.exe` Role:** Owner's Setup, Admin & Editing Studio + optional live ER:LC bridge (`"ER:LC Live Feed: Standby (Host closed)"` when closed; live polling, auto-calibration, and validated remote commands when open with a `Server-Key`).
- Injectable `StateStore` / `Transport` interfaces allow all unit & E2E tests to run deterministically offline against an in-memory store that mirrors `database.rules.json` semantics.
- Role-scoped paths in `database.rules.json`:
  - Root `.read: false`, `.write: false`.
  - `/roles/$uid` (readable by self/Host; writable by Host only).
  - `/public/*` (readable by authenticated paired users; telemetry/calibration/hostStatus/config/customApps/directory writable by Host only; `/public/lobby/$msgId` create-only by sender with length cap).
  - `/dmThreads/$threadId`, `/calls/$callId`, `/incidents911/$incidentId`, `/walletLedger/$txId` (enabling full Phone/Tablet operation when Host is closed with strict role/participant/append-only rules).
  - `/police/*` (read/write by Host or `police` role).
  - `/fire_ems/*` (read by Host, `fire_ems`, or `police` when `policeCanReadFireEms` is enabled; write by Host or `fire_ems`).
  - `/users/$uid/*` (read/write by `$uid` or Host; wallet balance guarded).
  - `/requests/$uid/$reqId` (append-only requests by `$uid`; Host processes/updates).
  - `/invites/$inviteHash` (Host-only; never enumerable by clients).
  - `/mediaRelay/$transferId` (readable only by Host, sender, or listed recipients; writable on create by sender within 512 KB and max 5 min TTL; deletable by Host, sender, authorized recipient, or paired client once TTL has expired; `/acks/$uid` writable by authorized recipient).
- **Spark Quota Discipline:** Delta-based live player coordinate writes (~2–3s cadence).

### 3.2 Local-First Photo Storage + Ephemeral `/mediaRelay` & `.lcapp.html` Custom Apps
- Camera/Photos live permanently **only on each player's local PC** (`userData/media/`).
- Shared photos in Messages or 911:
  1. Sender validates magic bytes (PNG/JPEG/WebP), real dimensions, and `<= 512 KB` cap; computes SHA-256; chunks at `<= 64 KB` into `/mediaRelay/{transferId}`.
  2. Recipient downloads, verifies magic bytes, dimensions, byte length, and SHA-256, and writes permanently to local `userData/media/`.
  3. **Client-Side & Host Purge:** 1-to-1 DMs delete `/mediaRelay/{transferId}` immediately on recipient save. Multi-recipient channels (Lobby/911) ACK per recipient and purge when all active recipients ACK or upon short TTL expiry (2–5 min), swept by clients themselves as well as Host when open.
  4. Offline recipients who miss the TTL see `"Expired / Not downloaded locally"`.
- **Single-File `.lcapp.html` Custom Apps:** Self-contained HTML files embedding `<script type="application/json" id="lc-manifest">...</script>`, validated in `packages/protocol` (128 KB cap, `sandbox="allow-scripts"` without `allow-same-origin`, strict CSP, zero Node/Electron/ER:LC/private-IP access) and published by Host Manager to `/public/customApps`.

### 3.3 ER:LC Private Server API v2 (`https://api.erlc.gg/v2`) & Host Setup Wizard
- Consolidated `GET /v2/server` with `include` (`players`, `staff`, `vehicles`, `emergencyCalls`, `commandLogs`) for full coordinates, street, and postal data with minimal rate-limit usage. Exponential backoff + `Retry-After` applied **strictly to GET** requests.
- `POST /v2/server/command` is **never** auto-retried on timeout or 5xx to avoid double command execution.
- Explicitly surfaces ER:LC error code `4000` in Host Manager as a Trusted IP / Remote Server Management authorization error.
- 3-state command honesty contract: `API Accepted` -> `Observed in Command Log` -> `In-Game Visible Effect Unverified`.
- **First-Run Host Setup Wizard:** (1) Firebase RTDB + Auth config & verification; (2) ER:LC `Server-Key` (`Server Settings -> ER:LC API`), `safeStorage` DPAPI status, live `GET /v2/server` test or skip to Standalone Companion Mode; (3) Optional Remote Command / Trusted IP verification explaining error `4000`; (4) Generate first expiring pairing invite code.

### 3.4 Tightened Security & Secrets
- **Pre-auth pairing defense:** Rate-limited `pair.redeem`; invite code automatically locks/invalidates after 5 failed attempts. Phone & Tablet store pairing credentials via `safeStorage` (fail-closed memory-only fallback), strictly excluded from Backup/Restore.
- **SSRF Proxy:** Resolves DNS before connecting, rejects loopback, RFC1918, link-local, CGNAT, and IPv4-mapped IPv6 (`::ffff:127.0.0.1`, etc.), and re-validates every HTTP redirect hop.
- **Field-Key Log Redaction:** Redacts sensitive fields (`serverKey`, `authorization`, `joinKey`, `token`, `pinHash`, `ownerId`) without corrupting SHA-256 digests, signatures, UUIDs, or base64 media chunks.

---

## 4. Map-Core Design

- **Full Coordinate Range:** `LocationX` and `LocationZ` preserved as finite numbers across their full world span (no `±3600` clamping).
- **Handedness-Locked Least-Squares Calibration:** `MapGuideSchema` specifies `expectedHandedness` (`1` or `-1`). Solver fits an unconstrained affine check first to reject mirror/reflection fits (`Math.sign(det) !== expectedHandedness`), then fits the orientation-locked 2D similarity transform (`a, b, tu, tv`).
- **Rejection Gates:** `<3` deduplicated anchors, insufficient map bounding span, near-collinear covariance eigenvalue ratio, unexpected handedness/mirror, implausible scale, excessive RMS residual, or excessive single-anchor max residual.
- **Persistence:** Refuses legacy/manual/unverified calibration objects; loads only `source: 'auto-anchor'` passing all metrics.
- **Routing & Camera FSM:** Guide search + A* road-graph routing with `estimatedConnector: true` for off-graph segments, turn-by-turn steps, deviation rerouting, and explicit `follow` vs `manual` camera state machine (user pan/zoom enters `manual` immediately; live telemetry never resets zoom/pan in `manual`; Recenter returns to `follow`).

---

## 5. Phased Execution

| Phase | Scope | Exit Gate |
| :--- | :--- | :--- |
| **0** | GitHub repo, initial plan | Done |
| **1** | Workspace scaffold, TS/ESLint boundaries, `database.rules.json`, `protocol` (RBAC, security, SSRF, media validation, `StateStore` + `EphemeralMediaRelay`), `map-core` (handedness-locked LSQ, routing, camera FSM), starter assets, minimal hardened Electron `~45.8.1` shells | Typecheck, ESLint, Vitest unit suites (security, RBAC, media relay, map-core), `electron-vite` builds, Playwright `_electron` concurrent 3-app smoke test |
| **2** | `apps/host`: `safeStorage` vault, ER:LC v2 client + sanitizer, Firebase RTDB adapter, pairing/RBAC dispatcher, 911/CAD/wallet/command honesty, calibration runner, SSRF-hardened custom-app proxy, Setup Wizard + Manager UI | Vitest Host integration suites (ER:LC v2 mock, 429 backoff, 4000 error, no POST retry, pairing lockouts, SSRF redirects, calibration) |
| **3** | `packages/ui-kit` (original design tokens, themes, SVG icons, motion, fallbacks) + `apps/phone` (onboarding, PIN lock, shell, home/folders/dock/widgets, all core apps, camera/photos local store + ephemeral relay, maps, sandboxed custom-app store, backup/restore) | Vitest phone suites + smoke E2E |
| **4** | `apps/tablet` (Police/Sheriff MDT, CAD workflow, records/BOLO w/ history, officer tools, commands UI, Fire/EMS responder view, civilian denial) | Vitest + E2E tablet suites |
| **5** | Full Playwright E2E suite (compact + widescreen, zero console errors), `electron-builder` portable x64 ×3 with strict `files` allowlists, ASAR isolation audit, Host clean-boot check, `SHA256SUMS.txt` | All green; final verification report |
