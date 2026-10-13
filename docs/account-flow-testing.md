# Account flow verification

Checked 2026-09-15 using isolated Chromium sessions on localhost:3000 against
the linked Kelger InsForge backend (then labeled Nodal).

- Live auth config: `require_email_verification = false`; new signup needs no PIN.
- Mismatched confirmation is rejected before signup.
- Signup redirects to `/studio`, retains the entered name, and survives reload.
- A test project can be created and retrieved after signing out, signing in, and reloading.
- Invalid credentials mark inputs invalid and display a red error.
- A second new account has an empty project list, not the first account's private project.

The test exposed two session handoff issues: a browser client initialized before signup retained anonymous credentials, and SDK 1.5.2 browser `getCurrentUser()` attempted a backend-origin refresh without the app's httpOnly refresh cookie. Current-user hydration now runs through a safe server action; successful auth transitions reset the browser client so it reads the newly written cookies. Database permissions were not broadened.

Repeat this checklist after SDK upgrades. The server action regression test ensures only safe user fields are returned, never session tokens. Two reserved-domain test accounts and one project named `E2E account flow test` were retained for inspection. These are not study participants or research results.
