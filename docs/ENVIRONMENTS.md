# Environments and configuration

All runtime configuration is read in `src/lib/env.ts`. When adding a variable, update that file, `.env.example`
and this table in the same pull request.

## Application variables (set in Vercel → Settings → Environment Variables)
| Variable | Production value | Secret? |
|---|---|---|
| `NEXT_PUBLIC_APP_ENV` | `production` | No |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://wkebtafpbcgotlwqpnqn.supabase.co` | No |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | production publishable key (`sb_publishable_…`) | No — safe because RLS is enforced |

`NEXT_PUBLIC_*` values are compiled into browser code. **Never** put a secret key, database password or token in one,
and do not store database credentials in Vercel at all: the app does not use them, and migrations run from GitHub Actions.
The Supabase **secret** key (`sb_secret_…`) is used only by the server-side SMS routes (`SUPABASE_SECRET_KEY`, below):
a non-public, Production-only variable.

## SMS: Africa's Talking for sign-in codes and alerts (server-only Vercel variables, Production)
All SMS goes through Africa's Talking (owner decision, 16 Dec 2026): sign-in codes via the Supabase Send SMS hook
(`/api/auth/send-sms`), and alerts for real (non-demo) sites via `/api/sms/dispatch`, which the database calls each
minute (pg_cron + pg_net) only while alerts are queued. Delivery reports come back to `/api/sms/delivery`; only a
"Success" report marks a message **Delivered**. Demo-site alerts are recorded as "Sent" and never texted.

| Name | Value | Notes |
|---|---|---|
| `AFRICASTALKING_USERNAME` | `sandbox` (now); the live app's username later | `sandbox` sends only to the Africa's Talking simulator, never a real phone. |
| `AFRICASTALKING_API_KEY` | API key from the same Africa's Talking app → Settings → API Key | Secret. Never `NEXT_PUBLIC_`. The sandbox and live apps have different keys. |
| `AFRICASTALKING_SENDER_ID` | approved alphanumeric sender ID, e.g. `AQUASENTINEL` | Optional, live only. |
| `AFRICASTALKING_SHORTCODE` | the live two-way shortcode (or long number) Africa's Talking gives you | Live only. Outgoing SMS use it so people can reply; incoming messages sent to any other number are ignored. |
| `AFRICASTALKING_KEYWORD` | the keyword Africa's Talking gives you on its shared shortcode (e.g. `AQUA` on 20880) | Only with a shared shortcode. Replies must start with it ("AQUA 1"); it is removed before the database reads the reply, and alerts are then sent from the sender ID, not the shared shortcode. |
| `SMS_LIVE_APPROVED` | `false` (now); `true` only after the owner approves texting real people | With a live username and anything but `true`, nothing is sent ("Live SMS not approved yet"). |
| `SEND_SMS_HOOK_SECRET` | `v1,whsec_…` generated in Supabase → Auth Hooks → Send SMS hook | Secret. The route refuses any request not signed with it. |
| `SMS_CALLBACK_TOKEN` | long random text you make up (e.g. 40 letters and digits) | Secret. Also at the end of the delivery-report and incoming-messages URLs; calls without it are refused. |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | public key of a pair made once with `npx web-push generate-vapid-keys` | Public by design (browsers need it to subscribe). |
| `VAPID_PRIVATE_KEY` | private key of the same pair | Secret, server-only. Without both keys, phone notifications stay off and in-app/SMS work as before. |
| `VAPID_SUBJECT` | `https://ifsl.vercel.app` (default) or `mailto:` an address you monitor | Optional. |
| `SUPABASE_SECRET_KEY` | Supabase → Project Settings → API Keys → Secret key (`sb_secret_…`) | Secret. Used only by the SMS routes, only to call the `sms_*` database functions. |

Read only through `src/lib/env.ts` (`getAfricasTalkingConfig`, `getSmsHookSecret`, `getSmsCallbackToken`,
`getServerSupabaseConfig`, `getPublicVapidKey`, `getVapidConfig`). The same minute job also sends pending phone
notifications (web push) when the VAPID keys are set. Without them the routes answer 503 and nothing is sent; queued alerts wait (alerts older than
24 hours are never sent). After changing any variable, **Redeploy** the latest production deployment in Vercel.

### Where to paste each value (sandbox first)
1. **Africa's Talking** → https://account.africastalking.com → open the **Sandbox** app (its username is literally
   `sandbox`) → **Settings → API Key** → enter your password → **Generate**. Copy the key (it is shown once).
2. **Vercel** → project **aquasentinel** → **Settings → Environment Variables** → for **Production** add:
   `AFRICASTALKING_USERNAME` = `sandbox`; `AFRICASTALKING_API_KEY` = the key from step 1; `SMS_LIVE_APPROVED` = `false`;
   `SMS_CALLBACK_TOKEN` = your random text; `SUPABASE_SECRET_KEY` = the Supabase secret key.
3. **Supabase** → Authentication → **Auth Hooks** → **Send SMS hook** → type **HTTPS** → URL
   `https://ifsl.vercel.app/api/auth/send-sms` → **Generate secret** → copy it into Vercel as `SEND_SMS_HOOK_SECRET`.
   In Authentication → Sign In / Providers → **Phone**, keep the provider on and **clear any Twilio fields**.
4. **Vercel** → Deployments → the latest production deployment → **⋯ → Redeploy** (variables apply only after this).
5. **Africa's Talking** (Sandbox app) → **SMS → SMS Callback URLs → Delivery Reports** →
   `https://ifsl.vercel.app/api/sms/delivery?token=<your SMS_CALLBACK_TOKEN>`.
6. **Test** at https://developers.africastalking.com/simulator: launch the simulator with your number; sign-in codes and
   alerts appear on the simulated phone only.

**Going live (only after the owner approves):** the live app's username and API key, top up the SMS balance, optional
sender ID, `AFRICASTALKING_SHORTCODE`, `SMS_LIVE_APPROVED` = `true`, the delivery-report URL on the live app, then Redeploy.

**Two-way replies (Communications, 17 Dec 2026):** on the live app, open the shortcode → **Callback URL** (Incoming
messages) and set `https://ifsl.vercel.app/api/sms/inbound?token=<your SMS_CALLBACK_TOKEN>`. The route checks the token
and that the message was sent to `AFRICASTALKING_SHORTCODE`, then hands it to the database (`sms_receive`), which checks
who sent it: a team member's verified number, or a community contact who has not opted out. Unknown numbers are ignored.
Replies: `1`/`YES`/`NDIYO` acknowledge, `2` take the job, `3` close (team roles only); `WATER`/`MAJI` water status;
`FAULT`/`TATIZO <text>` report a problem; `HELP`/`MSAADA`; `STOP`/`ACHA` stop messages; anything else lands in the Inbox.

## Hosted Supabase Auth settings (set by the owner in the Supabase dashboard)
The release pipeline pushes database migrations only, not Auth settings, so these are set by hand in the AquaSentinel
project. `supabase/config.toml` mirrors them for local development (without secrets). The Gmail app password is typed only into the
dashboard. SMS codes go through **Africa's Talking** via a Supabase Auth **Send SMS hook** that calls our own route
`/api/auth/send-sms` (Supabase has no built-in Africa's Talking provider); its keys are server-only Vercel variables
(below), never in the repo or the browser.

| Where | Setting | Value |
|---|---|---|
| Authentication → Sign In / Providers | Allow new users to sign up | **Off** (invite-only) |
| Authentication → Sign In / Providers → Email | Email OTP expiration / length | 300 s / 6 |
| Authentication → Sign In / Providers → Phone | Enable phone provider; phone confirmations | On; On (no Twilio or other provider fields: the Send SMS hook sends every code) |
| Authentication → Sign In / Providers → Phone | SMS OTP expiry / length | 300 s / 6 (the wording is set in `src/lib/sms/send-sms-hook.ts`, EN + SW) |
| Authentication → Auth Hooks → Send SMS hook | HTTPS | URL `https://ifsl.vercel.app/api/auth/send-sms`; **Generate secret** and copy it into Vercel `SEND_SMS_HOOK_SECRET` |
| Authentication → Emails → SMTP Settings | Custom SMTP | `smtp.gmail.com`, port 465, the admin Gmail address and its app password, sender name AquaSentinel |
| Authentication → Emails → Templates → Magic Link | Subject and body | from `supabase/templates/magic_link.html` (shows the 6-digit code) |
| Authentication → Rate Limits | Emails / SMS per hour; token verifications | 30 / 10; 30 per 5 minutes per IP |
| Authentication → URL Configuration | Site URL | `https://ifsl.vercel.app` |

The app shows a 5-minute expiry countdown and a 60-second resend wait (`src/lib/auth/copy.ts`); keep those in step
with the settings above.

## CI/CD configuration (set in GitHub → Settings)
| Name | Kind | Where | Purpose |
|---|---|---|---|
| `PIPELINE_ENABLED` | Variable | Repository | `true` turns on the Release workflow (set last) |
| `VERCEL_ORG_ID` | Variable | Repository | Vercel team/account ID |
| `VERCEL_PROJECT_ID` | Variable | Repository | Vercel project ID |
| `SUPABASE_DB_URL` | Secret | Environment `production` | Production database **session pooler** connection string |
| `VERCEL_TOKEN` | Secret | Environment `production` | Vercel deploy token |
| `PRODUCTION_URL` | Variable | Environment `production` | `https://ifsl.vercel.app` |

Environment secrets are released only to workflow jobs running on `main` (set the environment's deployment branch rule).
