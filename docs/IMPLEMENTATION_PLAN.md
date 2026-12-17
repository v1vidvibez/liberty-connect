# Liberty Connect — Implementation Plan

Windows x64 companion suite for ER:LC private servers: **Host** (service + loopback Manager), **Phone**, **Tablet** (MDT/CAD + Fire/EMS view). Repo: private GitHub repo `liberty-connect`.

> [!IMPORTANT]
> Nothing beyond the repo scaffold has been built yet. Please review the **Open Questions** at the bottom and approve before Phase 1 starts.

---

## 1. Toolchain & Versions

| Concern | Choice | Rationale |
| :--- | :--- | :--- |
| Runtime | Node 22 LTS-compatible code (local Node 26 works); Electron **latest stable (≥34)** | Modern `safeStorage`, sandbox defaults, ESM preload support |
| Workspaces | **npm workspaces** (pnpm not installed; avoids extra global tooling) | Zero extra install, works with electron-builder |
| Language | TypeScript strict (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) | Spec requires strict typing |
| Renderer | React 19 + Vite (via `electron-vite`) | Fast HMR, separate main/preload/renderer builds per app |
| Schemas | **Zod** in `packages/protocol` | Single source for runtime validation + TS types |
| WebSocket | `ws` (Host only) | Supports `maxPayload`, `verifyClient`, per-socket control |
| Crypto | Node `crypto` (`randomBytes`, `scrypt`, `timingSafeEqual`, HMAC-SHA256) | No third-party crypto |
| Unit tests | **Vitest** | Fast, TS-native |
| E2E | **Playwright** (`_electron` launcher + web renderer harness) | Spec requirement |
| Packaging | **electron-builder** `portable` target, `x64`, `asar: true`, `publish: null` | Portable exe, no updater |
| Lint | ESLint + `no-restricted-imports` boundary rules | Enforce package isolation at source level |

---

## 2. Repository Layout

```text
liberty-connect/
├── packages/
│   ├── protocol/      # Zod schemas, envelopes, RBAC matrix, error codes, DTOs, nonce/timestamp helpers
│   ├── ui-kit/        # Tokens, themes, motion, original SVG icon set, procedural wallpapers, primitives
│   └── map-core/      # Coordinate transforms, LSQ similarity solver, guide matcher, A* routing, camera FSM
├── apps/
│   ├── host/          # main: ER:LC client, sanitizer, vault, WS server, RBAC, 911/CAD, calibration, tunnel
│   │                  # renderer: Manager UI (loopback only)
│   ├── phone/         # main: WS client + local stores; renderer: OS shell + apps
│   └── tablet/        # main: WS client + local stores; renderer: MDT/CAD/Records/Responder
├── assets/            # map image, guide JSON, wallpapers, insignia (user-provided + fallbacks)
├── tests/
│   ├── unit/          # vitest suites per spec §7.1.1
│   ├── e2e/           # playwright suites per spec §7.1.2
│   └── packaging/     # asar inspection, isolation audit, SHA256SUMS
├── scripts/           # build/package/verify orchestration
└── docs/              # architecture, threat model, this plan
```

### Isolation enforcement (3 layers)
1. **Package graph:** `apps/phone` & `apps/tablet` may depend only on `protocol`, `ui-kit`, `map-core`. Host-only modules live *inside* `apps/host/src/main/**` (never in shared packages).
2. **Lint:** `no-restricted-imports` blocks `apps/host/**`, `ws` server, `electron.safeStorage` usage in client apps.
3. **Artifact audit:** `tests/packaging` extracts each ASAR and greps for sentinel markers (`__LC_HOST_ONLY__`, `Server-Key`, `api.policeroleplay.community`, `WebSocketServer`, tunnel module names). Phone/Tablet fail if any present.

---

## 3. Architecture

```mermaid
flowchart LR
  ERLC["ER:LC Official API"] -->|"Server-Key (Host only)"| HC["Host: API client + backoff"]
  HC --> SAN["Sanitizer -> allowlisted DTOs"]
  SAN --> ST["Host state store"]
  ST --> CAL["Calibration engine"]
  ST --> RBAC["RBAC + rate limit + replay guard"]
  RBAC --> WSS["WS server (LAN / optional tunnel)"]
  WSS <-->|"Zod-validated frames"| PH["Phone"]
  WSS <-->|"Zod-validated frames"| TB["Tablet"]
  ST --> MGR["Manager API + UI (127.0.0.1 only)"]
```

### Two separate listeners on Host
- **Client WS server** — binds configurable LAN address (default `127.0.0.1`, opt-in `0.0.0.0`); the only thing a tunnel may forward to.
- **Manager** — not a network server at all: the Manager UI is the Host's own `BrowserWindow` talking over typed IPC. Any optional manager HTTP endpoint (for diagnostics) binds `127.0.0.1` only, requires a per-launch random bearer, and rejects requests carrying `X-Forwarded-*`/non-loopback `Host` headers. Tests assert the tunnel target port ≠ manager port.

### Protocol envelope
```ts
{ v: 1, id: uuid, type: string, ts: epochMs, nonce: base64url(16), session?: string, payload: <schema per type> }
```
- Max frame 64 KiB (media chunked ≤ 48 KiB/frame, total caps per kind).
- Mutating/privileged types require `nonce` + `ts` within ±30 s; nonces cached per session (LRU, TTL 2 min) → replay rejection.
- Token-bucket rate limits per session and per message class.
- Errors are typed codes (`E_AUTH`, `E_FORBIDDEN`, `E_RATE`, `E_REPLAY`, `E_SCHEMA`, `E_TOO_LARGE`, …).

### Secrets & redaction strategy
- Sanitizer = explicit **allowlist mapping** from raw ER:LC JSON → DTOs. Raw responses never leave `ErlcClient`.
- Logger uses **field-key-based** redaction (`serverKey`, `authorization`, `joinKey`, `token`, `ownerId`…) on structured log objects, plus a narrow pattern check only on free-text log *messages* — never on protocol payloads. Tests prove hashes/signatures/base64 media survive.
- Vault: `safeStorage.isEncryptionAvailable()` gate → encrypted blob in Host `userData`; otherwise memory-only with UI state `Session-only (OS encryption unavailable)`. Abstracted behind an injectable interface for unit tests.

### Pairing
1. Owner generates invite in Manager: `{code: 8-char base32 (≈40 bits), username, expiresAt (default 10 min), singleUse}`; stored as HMAC hash.
2. Client sends `pair.redeem {code, username, deviceName, devicePubNonce}`.
3. Host checks hash (timing-safe), expiry, unused, exact username match → issues 256-bit session token (stored hashed host-side), device id.
4. Role derived live from official ER:LC team for that username (`Police`/`Sheriff` → police, `Fire`/`EMS` → fire-ems, else civilian) + optional Owner-set overrides (can restrict, cannot escalate to Owner). Owner role = Host-local only.

### RBAC
Central `can(role, action, ctx)` matrix in `protocol` (shared types) but **enforced only in Host handlers**; every handler declares its required permission and the dispatcher refuses unannotated handlers (test enforces 100 % coverage of message types).

---

## 4. Map-Core Design

- **Transform:** 2D similarity `[u v]ᵀ = s·R(θ)·[x z]ᵀ + t` (4 params, solved by linear LSQ on `a=s cosθ, b=s sinθ, tx, tz`), with optional axis flip determined from guide orientation config (no free shear → conservative).
- **Anchor rules:** match `(street, postal)` → exactly one guide coordinate, else reject. Dedupe by key + world proximity.
- **Rejection gates:** `<3` anchors; bounding span < min fraction of map; normal-matrix condition number > threshold / triangle area ratio near zero (collinear); scale outside plausible bounds; RMS > tol; max residual > tol.
- **Persistence:** only `{version, params, sampleCount, rmsResidual, maxResidual, source:'auto-anchor', verifiedAt}`; loader refuses files without `source==='auto-anchor'` + passing metrics (legacy manual offsets rejected).
- **Coordinates:** stored as `number` across full span; a regression test pushes ±20 000 values through the whole pipeline.
- **Routing:** road graph from guide JSON → A* on edges; off-graph start/end connect via straight segment flagged `estimatedConnector: true`; turn-by-turn from edge bearings; reroute when live position deviates > N px for M consecutive ticks.
- **Camera FSM:** `follow | manual`; any pan/zoom input → `manual`; telemetry in `manual` updates markers only; Recenter → `follow`; critically-damped spring interpolation in `follow`, zoom held constant.

---

## 5. Phased Execution (tests gate each phase)

| Phase | Scope | Exit gate |
| :--- | :--- | :--- |
| **0** | GitHub repo, plan, README, `.gitignore`, license choice | ✅ done (this step) |
| **1** | Workspace scaffold, tsconfig/eslint, `protocol` (schemas, RBAC, envelope, replay/rate primitives), `map-core` (solver, matcher, routing, camera FSM), starter guide JSON + procedural map | Vitest: protocol, RBAC, map math suites green |
| **2** | `apps/host`: vault, ErlcClient (+429/Retry-After backoff), sanitizer, WS server, pairing, RBAC dispatcher, messaging/calls/911/CAD/records/wallet routing, command validator + honesty receipts, calibration engine, custom-app fetch proxy (allowlist + private-IP/DNS-rebind block), tunnel controller, Manager UI | Vitest: security, pairing, RBAC, backoff, commands, SSRF, calibration integration (in-process WS clients) |
| **3** | `ui-kit` (tokens, themes, ~60 original SVG icons, motion, fallbacks) + `apps/phone` (onboarding, PIN lock, shell, home/folders/dock/widgets, all apps, camera/photos with magic-byte validation, maps, sandboxed custom apps, backup/restore) | Vitest: calculator, media, backup exclusion, custom-app schema/CSP; smoke E2E |
| **4** | `apps/tablet` (MDT home, unit status, CAD lifecycle, records/BOLO w/ history, officer tools, commands UI, Fire/EMS view, civilian denial screen) | Vitest + E2E tablet suites |
| **5** | Full Playwright suite (compact + widescreen, zero console errors), electron-builder portable x64 ×3, ASAR isolation audit, Host clean-boot check, `SHA256SUMS.txt` | All green; final verification report |

Commits/pushes at the end of every phase.

---

## 6. Testing Strategy Highlights
- Host logic is written as pure/injectable services (clock, vault, HTTP, ER:LC fetcher) so it's unit-testable without Electron.
- A **mock ER:LC API server** (test-only, never bundled) drives integration & E2E tests, including 429 responses.
- E2E runs real Electron builds via Playwright `_electron`, spinning up Host + Phone + Tablet concurrently with separate `userData` to verify lock isolation.

---

## 7. Known Constraints / Honest Caveats
- **Official ER:LC API surface:** I'll target the documented PRC API v1 (`/v1/server`, `/players`, `/command`, `/commandlogs`, etc.) with `Server-Key` header. Any field not in the official API (e.g., unit statuses) stays companion-only and labeled as such.
- **No real map data bundled yet:** until you supply the official map image, a clearly labeled procedural placeholder map + starter guide template is used; calibration will remain `Unverified` in practice until real anchors exist.
- **Code signing:** executables will be unsigned (SmartScreen warning expected); no updater or publish config.
- **Tunnel:** implemented as an optional controller for a user-installed tunnel binary (e.g., `cloudflared`) pointed only at the client WS port — not bundled.
- **Scope:** this is a very large build; it will span many turns. Each phase is committed so progress is never lost.

---

## Open Questions (please answer before Phase 1)
1. **Assets:** paths to the official ER:LC map image, guide JSON, wallpapers, insignia? (Default: procedural placeholders + generated starter guide template.)
2. **Repo visibility:** created as **private**. Want it public?
3. **Tablet:** separate `LibertyConnect-Tablet.exe` (planned default) or a Phone launch profile?
4. **License:** none/proprietary (default) or MIT?
5. **Electron version pin:** latest stable OK?
