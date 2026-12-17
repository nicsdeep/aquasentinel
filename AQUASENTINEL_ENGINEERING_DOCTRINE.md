# AquaSentinel engineering doctrine

**Question → Eliminate → Simplify → Accelerate → Automate**

**Status: permanent. Owner decision, 14 December 2026.** Every agent and contributor applies this doctrine to every
audit, revamp and implementation task, in this exact order. It works alongside `docs/AGENT_RULES.md`, `docs/PRD.md`,
`docs/PROJECT_RULES.md`, `docs/PRODUCT_DOCTRINE.md` and `docs/DESIGN_SYSTEM.md`. It never overrides the safeguards
below.

**Objective:** maximum functionality and community impact with minimum necessary complexity. Do not build more than
we need. Do not optimise what should be eliminated. Do not automate unnecessary processes.

## 1. Question every requirement
Challenge every existing and proposed feature, table, view, function, API, page, component, dependency, sensor and
workflow. For each one, establish:
- Why does it exist?
- What actual problem does it solve?
- Who benefits from it?
- Can an existing resource achieve the same objective?
- What would happen if it did not exist?

Do not implement something simply because it was previously proposed.

## 2. Eliminate unnecessary parts
Look for, and recommend eliminating:
- duplicate tables and data;
- redundant functions and APIs;
- unnecessary dependencies;
- dead code and obsolete implementations;
- duplicate components and pages;
- unnecessary user interactions;
- excessive dashboard information;
- redundant notifications;
- unnecessary AI integrations;
- unnecessary hardware requirements.

Before creating a new resource, establish why an existing one cannot serve the requirement.

Never delete production data, active functionality or existing resources without:
- dependency analysis;
- evidence;
- migration planning;
- owner approval.

Destructive SQL also needs the `-- allow-destructive` marker, added after the owner confirms (`CLAUDE.md`).

## 3. Simplify and optimise
Optimise only what survives elimination.
- **One authoritative source of truth:** the database.
- **Prefer derived views** over duplicated stored information.
- **Reuse** modular components and business logic. The same SQL function serves web, SMS and system actions.
- **Short workflows** with clear responsibilities.
- **Fewer queries and network requests:** fetch only what a screen shows.
- **A clean, modern, uncluttered interface:** one obvious next action.

Users should accomplish their objective and leave without unnecessary interactions.

## 4. Accelerate
Improve page loading and responsiveness, query performance, sensor data processing, incident detection and response,
meter reading synchronisation, billing and payment processing, and development and deployment workflows.

**Measure before and after every optimisation**, and report both numbers. Never claim a speed-up without measuring it.

## 5. Automate
Automate only processes that have been validated, simplified and proven necessary. Priorities:
- sensor data collection;
- smart meter readings;
- consumption calculations;
- billing;
- customer and owner notifications;
- payment reconciliation;
- abnormal-condition detection;
- maintenance coordination;
- reporting;
- automated tests and deployment checks.

Use **deterministic business logic** for calculations, billing, permissions and safety-critical decisions. Introduce AI
only where it adds genuine, demonstrable value.

## Database consistency rules (permanent, owner decision 16 Dec 2026)
These apply to every existing and future module: users, infrastructure, meters, customers, billing, maintenance,
communications and community services.

1. **Supabase is the single source of truth.** Every screen reads from it; nothing is kept only in the browser.
2. **One fact, one owner.** Each fact is stored in exactly one place, and anything else is a mirror written from it.
   - Users:
     - `profiles` owns name, language and account status;
     - Supabase Auth owns email, phone and sign-in;
     - `site_members` owns roles.
   - Supabase Auth mirrors two facts:
     - the display name (`user_metadata.full_name`);
     - the ban that matches a non-active status.
3. **One identity, one UUID.**
   - Every Supabase Auth account has exactly one profile with the same UUID.
   - No duplicate accounts (unique phone and email), no orphaned profiles, no conflicting records.
4. **Supported APIs only.**
   - Authentication identity (email, phone, metadata, bans, deletion) changes only through the Supabase Auth Admin API,
     on the server, after the database has authorised the caller.
   - Never write to `auth.*` tables from the app.
5. **Write, then verify.**
   - A change is successful only when the database (and every mirror) has been read back and matches.
   - Only then may the screen show success.
6. **Partial failures are reported, never hidden.**
   - Example: if the profile saved but Auth refused, the answer says what was saved and what was not.
   - Retrying the same action repairs the mirror. Every operation compares against the current mirror, not the
     previous record.
7. **Never ignore a database error.** Every RPC and Admin API result is checked; errors reach the user as a clear message.
8. **Detect drift in the database.**
   - Each module that mirrors data provides a read-only drift check (for users: `admin_identity_drift()`).
   - A pgTAP regression test proves the check finds every kind of disagreement.
   - The server repairs repairable drift automatically, and never by deleting records.
9. **Live updates.**
   - Authorised database changes reach every open screen through Realtime within about a second, with no page reload.
   - Tables that feed live screens are in the `supabase_realtime` publication.
10. **Security is preserved.**
    - Consistency work never weakens RLS, site isolation or privacy.
    - Accounts are never deleted automatically.
    - People from other sites are never exposed.

## Unified administration doctrine (permanent, owner decision 17 Dec 2026)
One authentication, one dashboard architecture, one permission framework and one sidebar registry for every
administrator. Never a separate app, route tree or dashboard per administrator type.

1. **Four administrator categories only**, derived from the database and never stored twice:
   - **Super administrator:** `profiles.is_platform_admin`;
   - **County, Water company, Water committee administrator:** an active `organisation_members` row in an
     organisation of that kind (`organisations.kind`).
   Site roles (`site_members`: operator, technician, committee, admin) stay as they are for work on a water system.
2. **Access follows actual relationships.** An organisation sees only the water systems explicitly linked to it
   (`organisation_sites`). A county administrator never gets unrestricted access to companies, committees or customer
   records: county oversight reads water-system status, readings, assets and incidents, never contacts, messages, the
   activity log or personal data. Links and memberships end softly (`ended_at`), so history is kept.
3. **Enforced in the database.** RLS helpers `_org_site_access`, `_oversight_access` and `site_access` decide reads;
   every management change is a SECURITY DEFINER function that checks the Super administrator, a recent code and
   audits. Hiding a sidebar item is never the control.
4. **One dynamic dashboard** (`/dashboard`): the category and the organisation decide its content; a water system in
   focus shows that system. Modules declare which categories see them in `src/lib/nav/modules.ts` (`orgs`,
   `adminOnly`, `roles`), and one pure function (`visibleModule`) filters the sidebar.
5. **View as** (Super administrator only): screen-only and read-only, with the "Previewing … · Exit preview" bar;
   starting and ending a View as of an organisation is audited (`admin_view_as`). It never changes a role, never
   bypasses RLS and limits the screens to the viewed organisation's linked water systems and the category's sidebar.
6. **One design.** Every category uses the same shell, tokens, components and patterns (design lock).
7. **Regression tests:** pgTAP isolation per category (011), unit tests for the category resolver, the sidebar
   filter and "one dashboard route".

## Notification architecture (permanent, owner decision 17 Dec 2026)
One engine for every module: users, infrastructure, meters, customers, billing, maintenance and community services.

1. **One entry point.** Every module notifies people only by calling `public._notify(event_type, site, entity,
   entity_id, incident, data, audiences, actor, …)` inside its own database function. No module writes
   `notifications` or `sms_messages` itself, and no app code inserts them (a unit test enforces this).
2. **One row per recipient per event** in `notifications`, with a unique `dedupe_key`: repeating an event never
   repeats a message. Channel deliveries hang off that row (`sms_messages.notification_id`, `push_status`).
3. **Recipients by role, from the database:** admin, operator (operator + committee), technician (the assigned one
   when known), community (consenting contacts who have not opted out). The actor and inactive accounts are skipped.
   For incidents (owner decision 17 Dec 2026): admin and operator on every change; technician only when assigned, then
   restored and closed for their job; committee on opened and restored.
   Community contacts receive service notices only, never technical detail, and can never act on incidents.
4. **Wording in `notification_templates`** (event × audience × language, `{placeholders}`), English and Kiswahili, edited
   by the platform administrator and audited. Code never hard-codes message text.
5. **Honest statuses.** SMS: queued → sent → delivered (only on Africa's Talking's delivery report) or failed; on demo
   sites only real people are texted; demo accounts and community contacts are recorded as sent and never texted.
   Push: queued → sent or failed (browsers give no delivery receipt). In app: read and acknowledged are set by the
   person. Nothing is shown as delivered without provider proof.
6. **Two-way replies through one handler** (`_handle_reply`), for SMS (`/api/sms/inbound`, token + shortcode check) and
   in-app replies alike. The sender is identified by the database (verified number or signed-in account); role checks
   apply to every command; replies never control equipment.
7. **Instant hand-off.** Queuing an SMS or push hands it to the sender at once (trigger → `_dispatch_now`); the scheduled
   tick only retries. Each SMS records queued, dispatched, sent (provider accepted) and delivered times separately.
   Outgoing messages give reply instructions only while a two-way number or keyword is live.
8. **Exceptions:** sign-in codes (Supabase Send SMS hook) and invitation SMS are synchronous, transactional messages
   and stay outside the engine.
9. **Adoption:** incidents, assignment, recovery, closure, problem reports, help requests and announcements use the
   engine today. Billing, payments, meters and account events join it when those modules are built, by adding an
   event type, templates and a `_notify` call; never a second engine.

## Non-negotiable safeguards
Elimination, simplification and automation must never compromise:
- security, RLS and tenant isolation;
- data integrity and auditability;
- accessibility;
- financial accuracy and idempotency (meter readings, bills, payments, notifications);
- infrastructure safety (AquaSentinel never controls a pump);
- regulatory and data-protection compliance;
- honesty: simulated readings, SMS, payments and integrations are never presented as verified live services.

Preserve the original AquaSentinel branding, design system (design lock), approved doctrines and working
functionality.

## Elimination audit format
For each existing and proposed resource, record:

| Field | Content |
|---|---|
| Resource | Name and location (file, table, route) |
| Verdict | KEEP · ELIMINATE · CONSOLIDATE · SIMPLIFY · OPTIMIZE · AUTOMATE · DEFER |
| Justification | Answers to the five questions in step 1 |
| Dependencies | Who and what uses it (grep, views, policies, screens) |
| Risks | What could break, and how it is rolled back |
| Expected benefit | Measurable where possible |

Report the current and proposed counts of tables, views, functions, APIs, pages, components and dependencies wherever
they are measurable. **No arbitrary reduction targets:** every elimination is justified on its own.

## How agents apply it
1. Before proposing work, run steps 1–2 on the request and on the resources it touches. Put the verdicts in the plan.
2. Build only what survives, using existing resources first (`docs/AGENT_RULES.md` §6).
3. Record verdicts and new owner decisions in `docs/PRD.md` in the same pull request.
