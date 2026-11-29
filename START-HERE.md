# RentFlow V12 - one-command demo

Branch: `feat/phung-rentflow-v12-20261129`

Prerequisites: Windows, Docker Desktop in Linux container mode, adequate disk/RAM and Internet for the first image build. Git is needed to clone (not needed for an extracted GitHub source ZIP).

Open PowerShell in the repository or extracted source directory and run:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\RUN-DEMO.ps1
```

Open http://127.0.0.1:32513/login. Add `-Lan` to the command only for a trusted private LAN; client devices must trust the local Caddy CA. If another system occupies a required port, the launcher refuses to start. It does not stop another Docker project.

| Portal | Username |
| --- | --- |
| RENTER | testnguoidung |
| OWNER | testchutro |
| MANAGER | testquanly |
| STAFF | testnhanvien |
| ACCOUNTANT | testketoan |
| ADMIN | testadmin |

All 18 seeded accounts in a **new** demo database use `Demo@2026!`. Existing configuration and account passwords are retained. The password is for local demo only; never expose it publicly. Roles and property scopes remain distinct.

First launch initializes a separate demo database, random database credentials, and volumes, and builds the application. Restart uses the same volumes and configuration. Do not delete `.env.lite`, `.env.lite.ready`, or Docker volumes. The launcher does not import the original developer's data or private uploads. Use `-Rebuild` only when intentionally updating source/images and after backing up existing demo data; migrations may change the schema.

`TEST-RENTFLOW.ps1 -All` writes demo records: run only on an isolated disposable QA dataset. No tests or password reset run automatically at startup. See `scripts/test-v10-accounts.cjs` for all 18 accounts. Do not repeatedly run login tests inside one 60-second rate-limit window.

This launcher must still be verified on a clean receiving PC. No claim of production readiness or offline support is made.
