# Liberty Connect — Owner Quick-Start Guide

## 1. Create a Free Firebase Spark ($0) Backend
1. Open the Firebase Console and create a project on the free **Spark** plan (no credit card required; no Cloud Functions or Cloud Storage needed).
2. Enable **Authentication** (Email/Password for the Host owner account, plus Anonymous sign-in for Phone/Tablet clients).
3. Enable **Realtime Database** and deploy [`database.rules.json`](../database.rules.json) from the root of this repository:
   - The rules enforce fail-closed root access, role-scoped `/police`, `/fire_ems`, `/incidents911`, `/dmThreads`, `/calls`, `/walletLedger`, and recipient-scoped ephemeral `/mediaRelay`.
4. Copy your Firebase Web SDK config (`apiKey`, `authDomain`, `databaseURL`, `projectId`, `appId`).

## 2. Launch `LibertyConnect-Host.exe` & Setup Wizard
1. Run `LibertyConnect-Host.exe` (first launch opens the 4-step Setup Wizard automatically).
2. **Step 1 (Firebase):** Paste your Firebase Web config and sign in with your Host Owner credentials.
3. **Step 2 (Optional ER:LC `Server-Key`):**
   - In-game, open `Server Settings -> ER:LC API`, copy your Server-Key, and test `GET /v2/server`.
   - The key is stored strictly on your Host PC using Windows DPAPI (`safeStorage`) and never leaves the Host.
   - Or click **Skip to Standalone Companion Mode** to run without an ER:LC key.
4. **Step 3 (Optional Trusted IP / Error 4000):** Test remote commands if Remote Server Management is enabled for your Host IP in ER:LC Server Settings.
5. **Step 4 (Pairing Invites):** Generate a single-use expiring invite code bound to a player's exact Roblox username.

> **Host-Optional Runtime:** Once Firebase is configured and devices are paired, Phones and Tablets continue operating directly against Firebase RTDB (Messages, Lobby, Calls, Private 911, MDT/CAD, Records/BOLOs, Wallet, Ephemeral Photo Relay, Map Search) even when `LibertyConnect-Host.exe` is closed (`ER:LC Live Feed: Standby (Host closed)`).

## 3. Run Phone & Tablet Simultaneously
- `LibertyConnect-Host.exe`, `LibertyConnect-Phone.exe`, and `LibertyConnect-Tablet.exe` use separate `userData` folders and single-instance locks, so all three run concurrently on the same Windows PC.

## 4. Drop In Custom Maps, Wallpapers & Insignia
1. Replace `assets/map/starter-guide.json` and drop your official map image into `assets/map/` (see `assets/README.md`).
2. Drop custom wallpapers/insignia into `assets/`.
3. Rebuild and repackage Windows x64 executables:
   ```powershell
   npm run build:apps
   npm run package:all
   npm run audit:packaging
   ```
