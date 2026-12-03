# RentFlow Final - 03/12/2026

- Product Web uses loopback port 32512 and the product database.
- Fast Final uses loopback port 32516 and the dedicated QA database.
- Local launchers: Start-RentFlow-Interface.ps1, Start-LiveDemo-V2-Fast.ps1, Start-LiveDemo-V2.ps1 and RUN-AUTO-DEMO.ps1 -Live.

To migrate the running services, use the separately stored private recovery bundle and its restore guide. This source branch contains no database dump, runtime secrets, Windows DPAPI bundle or private payee configuration. DPAPI is scoped to the Windows user and machine.

When running Fast from this branch, inject RENTFLOW_DEMO_PAYEE_ACCOUNT, RENTFLOW_DEMO_PAYEE_NAME and RENTFLOW_DEMO_MB_LEASE_ID from approved local QA configuration. Configure RENTFLOW_DEMO_OWNER_CONTACT_PHONE only when the local site is authorized to display that contact. Keep these values out of Git.
