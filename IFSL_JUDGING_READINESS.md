# AquaSentinel: IFSL judging readiness

IFSL Digital Innovation Challenge judging rubric: six criteria, 10 marks each, equal weight, out of 60. The scoring guide
is 0 no evidence · 1–3 weak · 4–6 fair · 7–8 good · 9–10 excellent. This file maps each criterion to evidence in
the running system, states what is verified and what is a controlled simulation, and gives the exact demonstration path.

Status at 18 December 2026. Production: https://ifsl.vercel.app. Repository: `nicsdeep/aquasentinel`.

## How to read this file
- **Verified:** implemented, tested automatically and working as described, on real records.
- **Controlled simulation:** the logic is real, but its input is simulated on the demonstration water system, because
  no field equipment is installed yet. Examples: sensor readings, smart meters, the pump controller, M-Pesa confirmation,
  and SMS to demonstration accounts.
- **External dependency:** needs an account, a cost or equipment outside the software.

We never claim field telemetry, real deployments, partners or measured impact. Figures in the app are calculated from
recorded data; on the demonstration water system that data is simulated, and the screens say so where it matters.

## The problem we address (relevance anchor)
From the IFSL information pack, section 3.2 "Scarcity of Water" (shown on `/challenge`):
- unreliable pumping, solar downtime, aging pipelines and limited storage, despite the River Athi;
- limited technical capacity to maintain the infrastructure, weak governance, and no community structures to oversee it;
- remoteness from parts and services.

AquaSentinel improves and maintains the existing system. It watches it, warns early, and helps local people respond,
repair and pay for the service. It never replaces the system and never controls a pump by itself.

---

## 1. Ethical and Responsible Innovation (10)
**Evidence in the system**
| Claim | Where | Status |
|---|---|---|
| Never controls a pump: it *requests* a stop, and a local controller must confirm. A restart is refused while a leak is unrepaired. Real sites actuate nothing until hardware is approved and safety-tested. | Incident page → Automated actions; `control_requests`, `_control_request` | Verified logic; controller simulated |
| Inclusion: English and Kiswahili for every message and the sign-in. SMS for basic phones. Community contacts without a smartphone or account. | Communications → Announcements; Customer and Community previews (View as) | Verified |
| Consent: SMS only with recorded consent; STOP / ACHA opts out. | Customers (SMS consent), Community contacts | Verified |
| Privacy and least privilege: Row Level Security on all 26 tables. County oversight sees no names, messages, customers or audit log, enforced in the database. Phone numbers are masked. Evidence photos are private. | Users, View as County, `dashboard_summary`, `incident_detail` | Verified (pgTAP 011, 014, 015, 018) |
| Honesty: SMS shows "Delivered" only on the provider's report. Simulated payments, controller and layout are labelled where it matters. | Delivery history, Billing, incident page | Verified |
| Accountability: every sensitive change is audited (actor, time, before and after). Changes need a recent code sign-in. | Security & audit | Verified |
| Trust & legal: privacy, terms, cookies and security pages (EN + SW), kept true to the system. | `/legal` | Verified |
| Responsible use of resources: leak detection, protective pump-stop requests, estimated water lost and kept. | Reports → Water conservation and response | Verified logic; simulated readings |

**Remaining gaps:** no independent data-protection review yet.
**Closed (18 Dec):** a manual meter reading far above the meter's normal use is stopped; it is saved only with a confirmation
and a reason, which are audited, so a typing error cannot silently inflate a bill.
**Demonstration (1 min):** the incident page's "Automated actions" (request → controller confirms) → View as County
(no customers or names) → Communications → Delivery history (Sent vs Delivered) → `/legal`.

## 2. Growth and Long-Term Viability (10)
**Evidence**
| Claim | Where | Status |
|---|---|---|
| Built for many water systems and organisations: one platform for counties, water companies and committees, with explicit links to water systems. | Administration → Organisations; View as | Verified (pgTAP 011) |
| Revenue model for upkeep: flat tariff (KSh 100 per m³, editable); monthly bills generated automatically and never twice; receipts; collection rate. | Billing & payments, Settings → Water tariff, Reports → Collections | Verified logic; M-Pesa simulated |
| Low running cost: Supabase (database, sign-in, realtime) and Vercel; no paid AI and no Edge Functions. SMS is the main variable cost. | Architecture | Verified |
| Maintainable by local people: maintenance board, repair history, roles for operators, technicians and committees. | Maintenance, Users | Verified |
| Quality at scale: automatic tests and a release pipeline on every change; database migrations applied by CI only. | GitHub Actions | Verified |

**Remaining gaps:** no signed partner or paying water system yet. Real M-Pesa needs a Daraja account and paybill.
Running costs per water system have not been measured in the field.
**Demonstration (1 min):** Organisations → View as Water committee → Billing (Generate bills, simulated M-Pesa,
receipt) → Reports → Collections.

## 3. Innovation and Uniqueness (10)
**Evidence**
- **Leak detection by water balance:** water pumped in compared with water arriving at storage. A sustained gap opens a
  "Suspected pipeline leak" on the pipeline asset, with the estimated water lost.
- **Geolocated incident:** the leaking stretch turns red on a satellite map, with a leak pin and a geofence. When
  restoration is verified it turns green again, live.
- **Safe automation:** AquaSentinel requests and the local controller confirms, so the human and the site stay in control.
- **Two-way SMS:** staff can stop a pump by SMS (`STOP PUMP` then `YES`) and community members can ask for the water
  status (`MAJI`), all checked against roles. Live two-way SMS waits for a two-way number.
- **One record from source to receipt:** river, pump, storage, pipeline, meter, bill, payment, receipt and maintenance in
  one database, with one notification engine.
- **Deterministic insights:** for example "storage below 30% within 72 hours", each with its evidence. Insights are
  rules, not AI.

**Status:** verified logic on simulated readings (pgTAP 015, 016; end-to-end incident test).
**Demonstration (2 min):** environment menu → Simulate pipeline leak → dashboard map turns red → incident page.

## 4. Potential for Impact (10)
**Calculated in the system from recorded data** (Reports → Water conservation and response, and the incident page):
| Measure | How it is calculated |
|---|---|
| Estimated water lost | Σ (inlet flow − outlet flow) × time, from detection until restored |
| Leak rate | mean (inlet − outlet) while leaking, m³/h |
| Estimated water kept | leak rate × hours the pump stayed off after the confirmed protective stop, until restored (assumes the leak would have continued at its measured rate) |
| Detection → first alert | first notification time − detection time |
| Detection → pump stopped | controller confirmation time − detection time |
| Time to acknowledge / restore | from incident records |
| Non-revenue water | (supplied − metered) ÷ supplied |
| Consumption trend | metered use, last 7 days against the 7 days before |
| Collection rate | paid ÷ billed, per month |

Example from a local end-to-end run (simulated readings, compressed timeline): 1 leak, 9.44 m³/h, 1.9 m³ lost;
first alert 1 minute and pump stopped 1.8 minutes after detection. These show the method. They are **not field results**.

**How impact would be measured** (the pilot plan on `/pilot`): a baseline before installation, then response time,
downtime, repairs completed, water lost and collections.
**Remaining gaps:** no measured field impact. Do not quote demonstration figures as results.
**Demonstration (1 min):** after the leak demo → Reports → Water conservation and response → Download report (CSV).
**Farmer workflow (1 min):** scope menu → Farmers and customers → a farmer → environment menu → Simulate tank full →
the pump stop is confirmed by the simulated controller and the farmer's screen and bell update → Download report (PDF).
On real sites automatic control is off until real actuation is approved, installed and safety-tested.

## 5. Relevance to the Problem (10)
| Ngomano problem (IFSL 3.2) | AquaSentinel response | Where |
|---|---|---|
| Unreliable pumping, solar downtime | Pump, flow and solar readings; "no flow while the pump runs" and offline rules; alerts | Dashboard (Pumps & solar), Alerts |
| Aging pipelines | Leak detection, map, geofence, repair and verified restoration | Incident page, Infrastructure |
| Limited storage | Storage level, estimated supply, "storage below 30% within 72 h" insight | Dashboard |
| Limited technical capacity | Clear next action, assignment, SMS to the technician, maintenance board and history | Operator Home, Maintenance |
| Weak governance, no community structures | Water committee role and dashboard, organisations, audit, reports | Organisations, Reports, Security & audit |
| Remote; basic phones | SMS in Kiswahili; community notices; works on 360 px phones | Communications, previews |

**Demonstration (30 s):** open `/challenge`, then show that each point maps to a screen.

## 6. Technical Viability (10)
**Evidence**
- Live production app at https://ifsl.vercel.app; `/api/health` reports the deployed commit and the database status.
- Next.js and TypeScript; Supabase Postgres with Row Level Security on every table; Realtime, so screens update with
  no reload. Background jobs (`pg_cron`) for controller confirmation, meters, payments, billing and SMS retries.
- **Hardware path, ready today:**
  - a monitoring unit sends sensor readings to `ingest_readings` (per-device revocable key, rate limit, offline replay);
  - a meter gateway sends smart-meter readings to `ingest_meter_readings` (new, 18 Dec);
  - both use the public REST endpoint `POST /rest/v1/rpc/<function>` with the publishable key and the device key.
  - The parts are planned for the Gate C monitoring unit (photos under the simulation): ESP32, ultrasonic level
    sensor, float switch, smart water meter, relay, ADS1115, GSM modem and LoRa.
- SMS through Africa's Talking (sign-in codes, alerts, invitations). Delivery is confirmed by the provider's report.
- **Tests** (local run, 18 Dec): 190 unit tests; 382 database assertions in 23 pgTAP files; smoke tests; end-to-end
  browser runs of every workflow (below). CI runs lint, types, tests, build, smoke, migration replay and RLS checks on
  every pull request.

**Remaining gaps:**
- the monitoring unit and meter gateway are not built or bench-tested yet (Gate C);
- the pump controller is simulated;
- the demonstration layout is illustrative, not surveyed;
- live SMS depends on the Africa's Talking account (below).

**Demonstration (1 min):** `/demo/water-flow` (the simulation and parts) → `/api/health` → Smart meters (reading source
"Meter device", "Simulated meter" or "Read by staff").

---

## End-to-end workflows: verification (local, 18 December 2026)
| Workflow | Result |
|---|---|
| Leak → incident → map red + geofence → alerts (app, SMS record, push) → protective stop requested → controller confirms → technician assigned → repair recorded → restart → recovery verified from readings → map green → resolved; bell links; phone layout | Pass (incident suite), live updates with no reload |
| Meter readings (simulated every 15 min; manual; **device gateway over HTTP**) → consumption → monthly bills → simulated M-Pesa / cash → receipt → SMS to consenting customers | Pass (billing suite; HTTP device test saved 1, rejected an unknown meter) |
| Unified administration: Super, County (read-only, no personal data), Company, Committee, site roles; View as; Organisations | Pass (dashboard and nav suites; pgTAP 011, 014) |
| Every sidebar module opens a working screen; phones at 360 px have no overflow | Pass (nav, ops, billing, reports suites) |
| Notifications: roles, Kiswahili community notices, honest delivery states, retry, provider delivery report, push, opt-out | 23 checks pass. 3 checks are out of date: they expect a technician to be alerted *before* assignment, which the owner's 17 Dec routing rule (technician told only when assigned) correctly prevents. |
| Users: add, invite, suspend, inactive, reactivate, delete, live sign-out | Pass |
| Farmer: tank full → automatic stop requested → simulated controller confirms → farmer sees it live (about 2 s) and gets the notice (app, SMS record, push) → Download report (PDF); farmer sees Dashboard only; scope menu opens county, company, committee and farmer views; pump fault circled on the map; Stop pump on the incident page and system dashboard | Pass (farmer suite, 18 checks; pgTAP 022) |
| Sign in again in the same tab (email, then a number) | Pass, 0.06–0.27 s to the dashboard (#82) |
| Reports: conservation and response figures, weekly trend, CSV | Pass, laptop and phone |

What is verified on the **live** site: `/api/health` shows the deployed commit; signed-out module routes redirect to
sign-in; public pages load. Signed-in walkthroughs on the live site need the owner's own sign-in.

## External dependencies (outside the software)
| Dependency | Needed for | Status |
|---|---|---|
| Africa's Talking live account, balance, sender ID; `SMS_LIVE_APPROVED=true` | Real SMS to phones, including sign-in codes by SMS | Owner settings; phone sign-in failed on 17 Dec. **Sign in by email for the presentation.** |
| Two-way shortcode or keyword (cost) | Inbound SMS replies (`STOP PUMP`, `MAJI`) | Not requested (cost approval) |
| VAPID keys in Vercel | Phone (web push) notifications | Owner settings |
| Safaricom Daraja and paybill | Real M-Pesa | Not started |
| Gate C monitoring unit and meter gateway | Field readings | Parts planned; not built |
| Certified pump controller, installed and safety-tested | Real protective stops | Not started (by design) |
| Survey of the pipeline route | A surveyed map | Not started |

## The presentation path (about 7 minutes)
1. **Problem (30 s):** `/challenge`.
2. **Sign in (by email)** → Super administrator dashboard: water systems, map, health.
3. **Leak (2 min):** environment menu → Simulate pipeline leak → map turns red → open the incident → Automated actions
   (stop requested, controller confirms) → Assign technician → Record repair → Request pump start → the readings
   verify recovery → map green → Mark as resolved.
4. **Impact (1 min):** Reports → Water conservation and response; Download report (CSV).
5. **Service and revenue (1 min):** Smart meters → Billing → simulated M-Pesa → receipt.
6. **Inclusion (1 min):** View as Registered customer / General community (basic-phone SMS, Kiswahili, noticeboard).
7. **Scale and governance (1 min):** View as County (read-only, no personal data) → Organisations → Security & audit.
8. **Viability (30 s):** the hardware path, `/demo/water-flow` parts, tests and the pilot plan on `/pilot`.

Say once, at the start: "The water system you will see is a demonstration: its readings, controller and payments are
simulated; the software, rules, alerts and records are real."
