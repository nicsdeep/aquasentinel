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
The Supabase **secret** key (`sb_secret_…`) is not used yet; when server-only code needs it, it will be added as a
non-public, Production-only variable and documented here.

## Hosted Supabase Auth settings (set by the owner in the Supabase dashboard)
The release pipeline pushes database migrations only, not Auth settings, so these are set by hand in the AquaSentinel
project. `supabase/config.toml` mirrors them for local development (without secrets). Secrets (Twilio token, Gmail app
password) are typed only into the dashboard; they are never in the repo, Vercel or the app. There are **no new app
environment variables**: Twilio and SMTP are used by Supabase Auth itself.

| Where | Setting | Value |
|---|---|---|
| Authentication → Sign In / Providers | Allow new users to sign up | **Off** (invite-only) |
| Authentication → Sign In / Providers → Email | Email OTP expiration / length | 300 s / 6 |
| Authentication → Sign In / Providers → Phone | Enable phone provider; SMS provider | On; **Twilio** (Account SID, Auth Token, Messaging Service SID) |
| Authentication → Sign In / Providers → Phone | SMS OTP expiry / length; SMS message | 300 s / 6; `AquaSentinel code: {{ .Code }}. Expires in 5 min. Never share it. / Nambari ya kuingia: {{ .Code }}. Usimpe mtu.` |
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
