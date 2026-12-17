# Liberty Connect — Quick-Start Guide

## For Server Owners (`LibertyConnect-Host.exe`)
1. Open **`LibertyConnect-Host.exe`**.
2. Type your **Server Name** (e.g. `Liberty County Roleplay`) and click **Create Server**.
   - Liberty Connect gives you a short **Server Code** (e.g. `LCRP-4A1F`).
3. *(Optional)* In step 2, paste your ER:LC **Server-Key** (from in-game `Server Settings -> ER:LC API`) if you want live player locations, automatic map sync, and server commands—or click **Skip for Now** to run without it.
   - Your ER:LC Server-Key never leaves your Windows PC.
4. In **Players & Invites**, enter a player's exact **Roblox Username**, choose their role (`Civilian`, `Police / Sheriff`, or `Fire / EMS`), and click **Create Invite**.
5. Share the **Server Code** and the player's **Invite Code** with your community.

> **Always-On Companion:** Even after you close `LibertyConnect-Host.exe`, your players' Phone and Tablet apps keep working for Messages, 911, Police MDT/CAD, Records/BOLOs, Wallet, and Maps.

---

## For Players & Responders (`LibertyConnect-Phone.exe` / `LibertyConnect-Tablet.exe`)
1. Open **`LibertyConnect-Phone.exe`** (for all players) or **`LibertyConnect-Tablet.exe`** (for Police/Sheriff and Fire/EMS).
2. On Phone, complete the quick welcome setup (theme + optional screen-lock PIN).
3. Open **Connection** (on Phone) or the **Join** screen (on Tablet), enter your **Roblox Username**, the **Server Code**, and your **Invite Code**, and click **Join Server**.

---

## Publisher / Build Note (Maintainer Only)
Before packaging a public release for server owners:
1. Populate [`assets/cloud-config.json`](../assets/cloud-config.json) with your shared Firebase Web config (`apiKey`, `authDomain`, `databaseURL`, `projectId`, `appId`) and deploy [`database.rules.json`](../database.rules.json) to your Firebase Realtime Database.
2. Optionally drop custom map images, wallpapers, or department insignia into `assets/`.
3. Build and package the Windows x64 portable executables:
   ```powershell
   npm run build:apps
   npm run package:all
   npm run audit:packaging
   ```
