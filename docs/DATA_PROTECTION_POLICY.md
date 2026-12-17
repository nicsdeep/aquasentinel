# AquaSentinel data protection policy (internal)

**Version 2.6 · 18 December 2026 · Owner: AquaSentinel (contact info@aquasentinel.com)**

This is the internal rulebook behind the public trust & legal centre (`/legal`): Privacy Notice (`/privacy`),
Terms of Use (`/terms`), Cookies (`/cookies`) and Security (`/security`), all in English and Kiswahili, with texts in
[`src/lib/legal/content.ts`](../src/lib/legal/content.ts). It shows how AquaSentinel meets IFSL criterion 4 ("The
solution must comply with data protection regulations (data security)") and PROJECT_RULES §4, under the **Kenya Data
Protection Act, 2019** (the Act) and its regulations. Every public statement must match this document and the code;
update all three together.

> This policy is a practical reading of the Act, not legal advice. Items marked **Before pilot** must be confirmed
> with the county's legal or ICT office, or against ODPC guidance, before real users are added.

## 1. Roles
| Role | Who | Responsibility |
|---|---|---|
| Data controller | AquaSentinel | Decides purposes and means; answers requests; notifies breaches. |
| Data protection contact | info@aquasentinel.com | Receives privacy questions and data-subject requests. |
| Processors | Supabase (database, auth; EU, France), Vercel (web hosting), Africa's Talking (SMS sign-in codes, SMS alerts, notices and replies; Kenya), browser push services (Google, Mozilla, Apple: phone notifications, only for people who turn them on), Google Gmail SMTP (email sign-in codes) | Process data under contract, for AquaSentinel only. |
| Site partners | Water committee / county office for each site | Agree who joins the team; use data only for that water system. **Before pilot:** confirm in a short written agreement whether they act as joint controller. |

## 2. Data inventory (what the system actually stores)
| Data | Where (table) | Personal? | Purpose | Lawful basis (Act s.30) |
|---|---|---|---|---|
| Email, verified mobile number; one-time sign-in codes (hashed, expire after 5 minutes, single use) | `auth.users` (Supabase Auth) | Yes | Passwordless sign-in by email or SMS (invite-only); codes sent through Gmail SMTP or Africa's Talking (via our Supabase Auth "Send SMS" hook, which never stores the code) | Performance of the service |
| Full name, language | `profiles.full_name`, `profiles.locale` (the name is mirrored to the Supabase Auth display name by the server; erased there on deletion) | Yes | Show who acted; SMS language | Performance of the service |
| Mobile number (E.164) | `profiles.phone_e164` | Yes | Sign-in codes, alerts; verify SMS senders. Masked on every screen except the platform administrator's Edit user drawer (`admin_get_user`). Added by the person (confirmed by code) or by the platform administrator when adding them to a site (Users → Add user; audited as `member_added`) | Performance of the service; consent when added |
| Role and site | `site_members` | Yes | Access control (RLS) | Performance of the service |
| Account status | `profiles.account_status`, `status_changed_at` | Yes | Active, suspended, inactive or deleted, set by the platform administrator (Users; audited). Anything but active blocks every protected read and action at once (RLS helpers) and bans the Supabase Auth account. **Deletion** is a soft delete: name set to "Deleted user", number and email removed (Supabase Auth soft delete), records of past work kept and still linked | Performance of the service; security |
| Platform administrator flag | `profiles.is_platform_admin` | Yes | Lets the platform administrator manage team access (Users screen: name, contact, role, status, last sign-in) and preview other workspaces (screen only); every change is audited | Performance of the service; security |
| Action trail | `audit_log` (actor, action, channel, time, details) | Yes | Accountability, maintenance history | Legitimate interest (reliable water supply); security |
| Reports and notes | `incidents.evidence` (`reported_by`, `note`), work records | Yes (free text) | Fault response | Legitimate interest |
| SMS log | `sms_messages` (masked number, body, status, Africa's Talking message id, send attempts) | Yes | Delivery and audit of alerts; alerts are sent through Africa's Talking by our server route, and "delivered" is set only by Africa's Talking's delivery report | Performance of the service |
| Incident photos | Storage bucket `incident-evidence` (private, 8 MB, JPEG/PNG/WebP, path `<site>/<incident>/<file>`) + `incident_evidence` (path, caption, who added it, when) | Yes (may show places or, against guidance, people) | Evidence for the repair record. Added by the site's team (operator, technician, committee, site administrator); readable by the site's members and its company/committee/Super administrators through signed links that expire after one hour; never by county oversight; audited `evidence_added` | Legitimate interest (reliable water supply) |
| Pump control requests | `control_requests` (action, origin, reason, who asked, controller answer) | Yes (who asked) | Requests to a local pump controller; shown as done only when the controller confirms. No remote actuation is installed on real sites | Legitimate interest; safety |
| Planned maintenance | `maintenance_tasks` (job, asset, due date, assigned technician, notes, who planned it) | Yes (technician, planner) | Plan and record routine work; the technician is told by the notification engine. County oversight sees no names | Legitimate interest |
| Customers | `customers` (account number, name, type, zone, optional mobile number, link to the SMS contact, who added them) | Yes | Serve and bill water customers. Read only by providers (`_can_manage_site`: Super administrator, water company and committee administrators, site administrator, operator, committee member); never county oversight or technicians. Added and edited through `customer_save` (recent code, audited); SMS only with recorded consent (a `community_contacts` row; withdrawing consent opts the contact out) | Performance of a contract (water service); consent for SMS |
| Customer app access | `customers.profile_id` (link to the customer's own sign-in account; the email or number lives in Supabase Auth) | Yes | Lets a customer (for example a farmer) see only their own water through `farmer_home`: tank and pump status, their meter, use, bills, payments, pump events and their own notifications, plus a PDF report generated in their browser (not stored). Read policies `_my_customer_ids` / `_my_customer_sites`; no staff, other customers, audit log or contacts. Linked by the platform administrator only (`admin_customer_link`, recent code, audited `customer_account_linked`); staff accounts and accounts already linked are refused | Performance of a contract (water service) |
| Farmer role | `site_members` row with role `farmer`; the farmer's `control_requests` (action, reason, time) | Yes | A farmer sees only their own water system through `farmer_dashboard` (tank, pump, flow, pipeline, solar, alerts, maintenance due, today's pumped water) and may request a pump stop or start; it counts only when the controller confirms. Read policies `_farmer_site_access` and "own membership"; never staff lists, other customers, messages of others, contacts or the audit log. Given by the platform administrator in Users or with customer app access (recent code, audited) | Performance of a contract (water service) |
| Meter readings | `meters`, `meter_readings` (meter number, reading, time, source simulated / manual / device, who read it) | Yes (linked to a customer) | Measure and bill water use; flag use above twice the 7-day average (`meter_status` view) | Performance of a contract |
| Bills, tariffs and payments | `tariffs`, `bills`, `payments` (amount, method, masked M-Pesa number, provider reference, receipt number, who recorded it) | Yes | Monthly bills (`bills_generate`, idempotent; automatic on the 1st), receipts, collections. Demonstration site: a labelled simulated M-Pesa provider (`mpesa_simulated`) confirms after about 10 seconds; no money moves. Real sites: cash only until a real provider is approved (`provider_not_configured`). No PINs, bank or card data | Performance of a contract; legal obligation (accounts) |
| Readings | `readings` | No | Monitoring | n/a |
| Device keys | `devices.key_hash` | No | Device identity | n/a |
| Sign-in cookie | Browser (Supabase Auth, `sb-…-auth-token`) | Technical | Keep a session | Strictly necessary |
| In-app notifications | `notifications` (recipient, title, text, read / acknowledged time, push status) | Yes | Role-specific messages from the one notification engine (`_notify`); the bell and Communications | Performance of the service |
| Community contacts | `community_contacts` (name optional, mobile number, site, language, consent time and source, opt-out time) | Yes | SMS water service notices to people without an account. Added by the site's team with the person's agreement (consent source recorded); `STOP`/`ACHA` sets the opt-out at once; never deleted automatically. Full number visible only to the database functions; screens show it masked | Consent |
| Push subscriptions | `push_subscriptions` (browser push address and keys) | Yes | Phone notifications for people who turn them on; deleted when they turn them off or the push service reports the address gone | Consent |
| Message templates | `notification_templates` | No | Wording of every message (EN + SW), edited by the platform administrator; every edit audited | n/a |
| `as-sidebar-collapsed` | Browser localStorage | No | Remembers the collapsed sidebar | Strictly necessary |
| Notification service worker (`/sw.js`) | Browser | No | Shows phone notifications; installed only when the person turns them on | Consent |
| Technical logs | Supabase / Vercel (IP, user agent) | Yes | Security, troubleshooting | Legitimate interest; security |

**Not collected:** ID numbers, home locations, payment data, photos of people, sensitive personal data (Act s.2),
analytics or advertising identifiers. No analytics or tracking scripts; fonts are self-hosted.

## 3. Principles in practice (Act s.25)
- **Minimisation:** the fields above only. New personal fields need a recorded purpose and an update here and in the notice.
- **Purpose limitation:** data is used only to run, secure and improve the water-system service it was collected for. No sale, no advertising.
- **Accuracy:** users can ask for corrections; operators keep phone numbers current.
- **Storage limitation:** see §5.
- **Integrity and confidentiality:** see §4.
- **Transparency:** public notice in English and Kiswahili, linked from sign-in, the sidebar and search.

## 4. Security measures (implemented)
- Supabase Auth per person; role- and site-scoped authorisation; **row level security** on every public table,
  tested by pgTAP in CI (`supabase/tests/`) and checked by `npm run db:check-rls`.
- All writes go through SECURITY DEFINER SQL functions that check membership and role.
- HTTPS everywhere; provider-managed encryption at rest.
- `audit_log` written by a trigger for every consequential action (actor, channel web/SMS/system, time). It is
  append-only: a database trigger refuses edits and deletions, except anonymising the actor when a person is removed
  and deletions inside a deliberate retention run (`set local aquasentinel.retention_run = 'on'`).
- A phone number is set only by an administrator (server-side account data) or after the person proves they own it by
  entering a code Supabase Auth sent to it (trigger `on_auth_user_phone_verified`); never taken from what someone types
  at sign-up, so nobody can claim another person's number to send SMS replies as them. A number already on another
  profile is never moved.
- Sign-in: invite-only one-time codes (sign-ups disabled), 5-minute expiry, single use, rate-limited by Supabase Auth;
  the sign-in screen looks the same for unregistered addresses (no account enumeration). The server checks the session
  before any signed-in screen renders (`src/proxy.ts`). Codes are never stored or logged by AquaSentinel.
- Administrator changes (roles, profiles) need a code sign-in within the last 15 minutes (`_recent_otp_sign_in`).
  The platform administrator's Switch Workspace is a screen-only preview: no role change, no writes.
- Phone numbers masked in the SMS log and UI. SMS bodies contain no sensitive personal data; closing by SMS needs a YES confirmation; SMS never controls a pump.
- Distinct, revocable device keys (hashed); replayed, duplicate, malformed or implausible readings rejected.
- No secrets in client code or the repo; GitHub secret scanning and push protection on; production changes only through the release pipeline.
- Demo accounts use `example.com` addresses and no real phone numbers.

## 5. Retention schedule (committed in the public notice)
| Data | Keep | Then |
|---|---|---|
| Account details, phone | While a team member | Delete or anonymise within **30 days** of being told someone left |
| Incident and maintenance records (incl. incident photos and control requests) | Up to **5 years** | Anonymise (name → role) after the person leaves; delete after 5 years |
| SMS log | Up to **12 months** | Delete |
| In-app notifications | Up to **12 months** | Delete |
| Community contacts | While the person agrees | Delete within **30 days** of an opt-out or request (opt-out itself takes effect at once) |
| Push subscriptions | While notifications are on | Deleted at once when turned off or reported gone |
| Customer details and meter readings | While a customer | Delete or anonymise within **30 days** of the account closing (bills and payments excepted) |
| Bills, payments and receipts | Up to **5 years** | Delete |
| Provider technical logs | Provider default | Provider deletes |

**Gap (before pilot):** retention is applied by an administrator today. There is no automated job yet. Add a
reviewed, tested retention migration (non-destructive anonymisation first) before real users join, and record each
manual deletion in the audit log.

## 6. Data-subject requests (Act s.26)
1. Receive the request at info@aquasentinel.com (or from the site committee).
2. Verify identity: the request comes from the registered email or phone, or is confirmed by the committee.
3. Act: provide a copy (access), correct, delete or anonymise, or stop SMS (objection). Record the action in the audit log.
4. Reply in plain language, in the requester's language, **promptly and within the period the Data Protection (General)
   Regulations, 2021 require** (**before pilot:** confirm the exact period and write it here).
5. If the request is refused (for example, a repair record must be kept), explain why and mention the right to complain to ODPC.

## 7. Breach response (Act s.43)
1. Contain: revoke affected keys or sessions, rotate secrets, block access.
2. Assess: what data, how many people, what risk.
3. Notify the **ODPC within 72 hours** of becoming aware, when there is a real risk to people.
4. Tell affected people without undue delay, with advice on what to do.
5. Record the incident, its cause and the fix; review this policy.

## 8. Cross-border transfer (Act s.48–50)
The database is in the EU (France) and web hosting is global (Vercel). Sign-in codes and SMS alerts: mobile numbers (and alert text) go to Africa's Talking
(Kenya), and email addresses to Google (Gmail SMTP), only to deliver the message. Map images for the administrator dashboards are
requested by the administrator's browser from OpenStreetMap and Esri (IP address only; no personal data). Safeguards: providers' data processing terms
and security certifications. **Before pilot:** keep copies of the providers' data processing agreements, and confirm
with the county whether EU hosting is acceptable or whether an African region is preferred.

## 9. Registration and assessments
- **Before pilot:** check whether AquaSentinel (and any site partner) must register with ODPC under the Data
  Protection (Registration of Data Controllers and Data Processors) Regulations, 2021, and register if required.
- **Before pilot:** run a short data protection impact assessment, and complete the documented security and privacy
  review that PROJECT_RULES §4 requires before field deployment.

## 10. Cookies
Only strictly necessary storage (§2). Therefore no consent banner. The `/demoppt` page embeds Microsoft's PowerPoint
viewer (OneDrive) **only after the visitor taps "View presentation"**. Microsoft may then set its own cookies under its
own policy, and nothing from Microsoft loads before that tap. The administrator dashboards' map (signed-in administrators only) loads map
images directly from OpenStreetMap and Esri; they see the viewer's IP address like any web request, receive no
personal data from AquaSentinel and set no cookies (checked 17 Dec 2026). Adding any analytics, tracking or third-party
script requires updating this policy and the notice first, and a consent mechanism if it is not strictly necessary.

## 11. Before-pilot checklist
- [ ] Written agreement with the water committee or county (roles, joint controller or not).
- [ ] Kiswahili notice reviewed by community members.
- [ ] Consent recorded when each team member is added (who, when, which notice version).
- [ ] Exact data-subject response period confirmed (§6).
- [ ] ODPC registration checked (§9); DPIA done.
- [ ] Hosting region decision (§8) and providers' DPAs filed.
- [ ] Automated, tested retention job (§5).
- [ ] Security and privacy review signed off; exposed credentials rotated.
- [ ] info@aquasentinel.com mailbox live and monitored.
- [x] Email sender (Gmail SMTP) and SMS sender for sign-in codes chosen and added to the Privacy Notice as processors (15 Dec 2026); SMS sender changed from Twilio to Africa's Talking (16 Dec 2026, Privacy v1.6); Africa's Talking also sends SMS alerts (16 Dec 2026, Privacy v1.7) and invitation SMS when an administrator adds or invites a user (16 Dec 2026, Privacy v1.9).
- [x] Invitations go by SMS and, when the account has an email, also by Supabase Auth's sign-in email (Gmail SMTP); each channel's outcome is audited separately (`invitation_sent` / `invitation_failed` with `channel`), never the address or number (18 Dec 2026, Privacy v2.5).
- [x] Farmer role (18 Dec 2026, Privacy v2.6): a farmer member reads only their own water system's status, readings, assets, alerts and pump requests, their own membership and profile; never staff, other customers, messages of others, contacts or the audit log (RLS, pgTAP 023). Farmers may request a pump stop or start (recent code, reason, audited); it counts only when the controller confirms.
