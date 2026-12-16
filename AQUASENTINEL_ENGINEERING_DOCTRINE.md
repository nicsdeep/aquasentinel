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
