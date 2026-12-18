# AquaSentinel product requirements document (living)

**Every agent reads this file before starting work and updates it in the same pull request as every change.**
Rules for how to work are in [`AGENT_RULES.md`](AGENT_RULES.md) (portable), [`../CLAUDE.md`](../CLAUDE.md)
(project) and [`../AQUASENTINEL_ENGINEERING_DOCTRINE.md`](../AQUASENTINEL_ENGINEERING_DOCTRINE.md) (method) and
[`../ALL_SYSTEMS.md`](../ALL_SYSTEMS.md) (Universal Design & Interaction Constitution v1.1). Governing requirements remain [`PROJECT_RULES.md`](PROJECT_RULES.md); design in
[`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md); method in [`PRODUCT_DOCTRINE.md`](PRODUCT_DOCTRINE.md).

Last updated: 18 December 2026 (scenario controls in real time on every role's dashboard).

## 1. Product
AquaSentinel is a community water-system monitoring and maintenance platform for Ngomano, Makueni (KRCS/ICHA IFSL
Digital Innovation Challenge). It **improves and maintains existing water systems**: it watches the system, warns
early and helps local people respond and repair. It never replaces the system and never controls a pump.

- Owner: Nicholas Kioko (GitHub `nicsdeep`), solo team. KRCS final pitch held 26 November 2026; now in the final
  development and revamp phase (December 2026).
- Production: https://ifsl.vercel.app. Repository: `nicsdeep/aquasentinel` (public: no secrets, no unrelated
  project names).
- Stack: Next.js (App Router) + TypeScript, Tailwind, Supabase (Postgres, Auth, RLS, Realtime), Vercel, GitHub Actions.

## 2. Owner decisions in force
| Date | Decision |
|---|---|
| 13 Nov 2026 | Continuous deployment: agent merges after green CI; merging to `main` deploys. No data-deleting demo reset. |
| 14 Nov 2026 | "Always make it live." Production-realistic presentation; demo environment identified once, in the account menu; SMS "Delivered" only when a real provider confirms. |
| 14 Nov 2026 | Logo kit in `public/brand/` is the approved logo; Logo2 (white wordmark) for dark backgrounds; accents aligned to the logo; orange is the one primary action per screen. |
| 16 Nov 2026 | Design lock: approved layout, colours (water theme), typography, imagery placement and navigation change only on explicit request. |
| 16 Nov 2026 | Owner screenshots come from the live site via `scripts/live-screenshots.cjs` (phone 360×800 @2.5, laptop 1440×900). |
| 18 Nov 2026 | Signed-in app restarts from zero, one dashboard at a time; Operator Home is next. Sign-in is invite-only email one-time code; mobile-number codes later (needs an SMS provider). |
| 26 Nov 2026 | Homepage hero = the owner's River Athi video, full width, minimal text on the left (owner's brief + mockups; the official logo unchanged). "The Problem" replaces "The Challenge" in public labels. Demo PPT moves from the hero to the footer + phone menu. The 3D deck is removed. |
| 19 Nov 2026 | Simulation uses the owner's photos (photo chain, Option A), captioned with each real place, owner confirms permission. Logos/signage photos, screenshots and watermarked images excluded; faces blurred. Simulation shared live across pages and devices via a Realtime broadcast (no storage). |
| 14 Dec 2026 | **ALL_SYSTEMS.md adopted permanently** (Universal Design & Interaction Constitution v1.1, repository root), alongside the brand/design system and the engineering doctrine. Conflicts are reported, not silently resolved (§2a). Commerce sections do not apply. |
| 14 Dec 2026 | **Engineering doctrine** (`AQUASENTINEL_ENGINEERING_DOCTRINE.md`): Question → Eliminate → Simplify → Accelerate → Automate, in order, with KEEP/ELIMINATE/CONSOLIDATE/SIMPLIFY/OPTIMIZE/AUTOMATE/DEFER verdicts on every resource. Deterministic logic for money, permissions and safety; AI only where it adds value. |
| 14 Dec 2026 | Public header (owner's mockup): Home + Who We Are only, next to the logo, plus a working site search (pages and sections, built-in index, no outside service) and Sign In. Other pages are reached from the homepage, footer, phone menu and search. |
| 14 Dec 2026 | Homepage elimination pass: "One connected platform" directly under the hero, owner's choice **Option D3 "Engineering section"** (Options A–C and D1/D2 rejected). The problem is stated in two sentences at most. Waves, the principles band, the problem section and the pilot strip are removed. |
| 14 Dec 2026 | **Status labels (Live / Simulated / Planned) are allowed on the public website only**, to separate implemented, simulated and planned capabilities. The signed-in app stays production-realistic (14 Nov rule unchanged). |
| 14 Dec 2026 | Footer keeps its Explore list. The Legal column moves into the bottom strip, and the description is updated to the real capabilities. *Superseded 16 Dec: pre-#54 footer restored.* |
| 16 Dec 2026 | **Footer restored to the design before PR #54** (owner's request): water wave, Explore and Legal columns, original description, "Ngomano, Makueni County" in the bottom strip. |
| 15 Dec 2026 | **Passwordless OTP sign-in by SMS and email** (owner's brief and desktop/iPhone mockups). SMS codes through **Twilio** (*superseded 16 Dec: Africa's Talking*) (owner changed from Africa's Talking; Supabase supports Twilio natively, so no hook, server route or app secret); email codes through **Gmail SMTP**. Invite-only, sign-ups disabled, 5-minute codes. The mockups replace the 18 Nov sign-in Option A. |
| 16 Dec 2026 | **SMS sign-in codes through Africa's Talking** (owner's request; supersedes Twilio, whose trial account refused a number, Messaging Service and Verify without an upgrade). Supabase Auth still creates, expires and checks every code; a Supabase **Send SMS hook** calls our route `/api/auth/send-sms`, which checks Supabase's signature and sends through Africa's Talking (justified exception to "no server route": Supabase has no built-in Africa's Talking provider; no Edge Function, no table). |
| 16 Dec 2026 | **All SMS through Africa's Talking: sign-in codes and alerts; sandbox first.** Keys only in server-only Vercel variables. Username `sandbox` sends to the Africa's Talking simulator only; a live account sends nothing until `SMS_LIVE_APPROVED=true`, set only after the owner approves texting real people. Twilio settings removed. Demo-site alerts stay recorded, never texted (*superseded 17 Dec for real people: they get real SMS*). |
| 16 Dec 2026 | **Add user from the People console** (owner's choice: side panel "Add user" with Name, Email, Tel). The mobile number is the main identifier (many community users have no email); email is optional. Platform administrator only, recent code required, audited. Supersedes "adding new people stays in Supabase" (18 Nov). |
| 16 Dec 2026 | **User management in the app** (owner's brief and mockup): the "People" console becomes **Users** (sidebar Admin → Users only; the rest of the sidebar unchanged). One orange **Add user**; drawer for add and edit; ellipsis menu for secondary actions; confirmation dialogs for suspend, make inactive and delete. States: Active, Pending invitation (derived: never signed in), Suspended, Inactive, Deleted. **Phone required, email optional**; numbers **masked** in the list, full number only in the edit drawer. Suspension/inactivity/deletion are enforced in the database (RLS helpers require an active account) and by a Supabase Auth ban; deletion is a soft delete that keeps history. Nobody can change their own account or remove the last active administrator. Invitations are an SMS with the sign-in link through Africa's Talking (sandbox until approved). |
| 16 Dec 2026 | **Database consistency rules** (owner's request after a rename did not reach the Supabase Auth display name): one fact, one owner; Auth display name and ban are mirrors written through the Auth Admin API; write-then-verify; partial failures reported; drift checked in the database (`admin_identity_drift`) and repaired automatically. Applies to every module (`AQUASENTINEL_ENGINEERING_DOCTRINE.md`). Supabase Auth accounts on no site are shown in Users as **No site access** (add to site or delete; never deleted automatically). |
| 16 Dec 2026 | **Administrator sidebar** (owner's mockup): groups Overview (Dashboard, Water systems), Operations (Infrastructure, Smart meters, Alerts & incidents, Maintenance), Services (Customers, Billing & payments, Communications, Reports & analytics), Administration (Users, Security & audit, Settings → Trust & legal). Unfinished modules open one reusable **Coming soon** page (no fake data, tables or backend). Sign out at the bottom; Switch workspace in the account menu. Collapsible on laptops, hamburger menu on phones. Users moves to `/users` (`/console` redirects). |
| 17 Dec 2026 | **Unified two-way notifications** (owner's brief and mockups): one engine (`_notify`) for every module, role-specific messages (EN + SW) by in-app notification, SMS (Africa's Talking) and web push; replies by SMS and in the app; managed in the existing **Communications** module (sub-items Inbox, Sent messages, Announcements, Delivery history, Message templates) and a bell for every signed-in user. Owner's choices: **community contacts** list (consent recorded, STOP/ACHA opts out); **web push now**; **email deferred**; Africa's Talking **live with a two-way number** (still gated by `SMS_LIVE_APPROVED`). Permanent architecture in `AQUASENTINEL_ENGINEERING_DOCTRINE.md`. |
| 17 Dec 2026 | **Alert routing by role, real SMS for real people** (owner's choices in chat, 17 Dec): administrators and the owner/operator hear about **every** incident change (detected, acknowledged, assigned, flow restored, closed) in the app, by SMS and push; technicians only **when assigned**, then flow restored and closed for their job; the water committee only when an incident **opens** and when **flow is restored**. Each message gives the site, the alert, the status and the next action. On a demonstration site, **real people** (accounts not marked demo) with a number now get **real SMS**; demo accounts and community contacts there stay recorded as "Sent" and are never texted, so no real community member is told water is off because of a simulation. Supersedes "Demo-site alerts stay recorded, never texted" (16 Dec) for real people only. Live sending is still gated by `SMS_LIVE_APPROVED`. |
| 17 Dec 2026 | **Dashboard map: Option A, a real satellite map** (owner's choice): Leaflet with Esri satellite and OpenStreetMap, coordinates only from the database, never invented; privacy and cookie pages updated (v2.1). Measures without a data source show "Not set up yet". |
| 17 Dec 2026 | **Instant, plain SMS; replies when two-way is real** (owner's request): every SMS and push is handed to the sender the moment it is queued (database trigger + pg_net; the once-a-minute job stays only as the retry safety net); each stage is timed (`created_at` queued, `dispatched_at`, `sent_at` accepted by Africa's Talking, `delivered_at`). Messages are short and role-specific (reference, place, problem, status, one action, EN + SW) with **no reply instructions until a two-way number or keyword is live**. Replies show on the incident timeline. No paid shortcode or keyword is requested before the owner approves the cost. |
| 17 Dec 2026 | **Unified administration** (owner's doctrine and dashboard mockups): four administrator categories (Super, County, Water company, Water committee) on one authentication, one dashboard architecture, one permission framework and one sidebar registry. Access follows explicit organisation-to-water-system links in the database; county administrators get read-only oversight with no customer or personal records. The mockups are **perspectives of one dynamic dashboard**, not alternatives. **View as** (Super administrator): read-only, audited, Exit preview. Delivered in three PRs: foundation, administrator dashboards, incident management. Permanent rules in `AQUASENTINEL_ENGINEERING_DOCTRINE.md`. |
| 17 Dec 2026 | **Intelligent incident management and pump control requests** (owner's mockup and Option A): one reusable incident page `/alerts/<reference>` for every incident type; a suspected **pipeline leak** (water pumped in not reaching storage) opens an incident on the asset and automatically **requests** a pump stop from the local controller; people request a stop or start in the app (recent code) or by SMS (`STOP PUMP` then `YES`, staff only). A request counts only when the controller confirms; on the demonstration site a labelled **simulated controller** confirms; on real sites nothing is actuated (requests expire, "act at the site") until real actuation is designed, approved, installed and safety-tested. A restart is refused while a leak is unrepaired. Evidence photos are private. Exception recorded in PROJECT_RULES §5. |
| 18 Dec 2026 | **Manual meter readings are checked** (owner's choice, option 1): a typed reading implying more than 5 × the meter's normal daily use (minimum 2 m³ a day, at least one day) since the last reading is stopped with the figures; staff may still save it by ticking "I have checked, this reading is correct" and giving a reason, which is audited. |
| 18 Dec 2026 | **Presentation completion** (owner's brief "Final system completion", answers in chat): every sidebar module built; the demonstration map anchored on the OpenStreetMap Ngomano point with an illustrative layout said once ("not surveyed"); **billing at a flat KSh 100 per m³** (editable) with a **simulated M-Pesa** provider and receipts on demonstration sites only (never shown as real settlement; real sites record cash until a real provider is approved); insights stay deterministic rules titled "Insights" (Lightbulb), no AI claim. |
| 18 Dec 2026 | **No "not surveyed" line under the map** (owner's request: "when presenting I will later say it's a simulation"). The demonstration layout stays recorded as not surveyed in the database (`is_surveyed` false), and the Infrastructure register still shows "Illustrative"; nothing claims it was surveyed. |
| 18 Dec 2026 | **Green means okay** (owner's answer in chat): green actions and statuses that confirm a good outcome (for example "Mark as resolved", flow restored) are approved alongside the one orange primary action. **Use the map as it is**: the demonstration map and its location stay unchanged, and agents do not raise the location question again. |
| 18 Dec 2026 | **Farmer accounts, role-based scope menu and automatic pump control** (owner's request, 17 Dec): the scope menu at the top lets the Super administrator open the **platform**, a **county**, a **water company**, a **water committee**, a **farmer/customer** or a water system, each a read-only View as showing only what that person is linked to. A customer can be given **their own sign-in** (Customers → App access; platform administrator, recent code, audited): they see only **Your water** (tank, pump, their use, bill, payments, pump events) and download their own **PDF report**. On **demonstration sites only**, a full tank (95%) makes AquaSentinel **request** a pump stop and a low tank (40%) a restart after its own stop; it counts only when the (simulated) local controller confirms, then the farmer is told in the app, by SMS and push. Never on real sites (`sites.auto_pump_control` false) and never undoing a person's or a protective stop. A **pump fault is circled on the map** like a leak, and the pump can be stopped or started from the incident page and the system dashboard (request + controller confirmation). **Repair recorded** now alerts administrators and the owner/operator. |
| 18 Dec 2026 | **Invitations by SMS and email** (owner's request: "if invitations are not going through on SMS, they should also go through email … says where it sent the invitation"): Add user and Resend invitation send the SMS and, when the account has an email, Supabase Auth's sign-in email; the message names each channel that went through and why another failed ("Invitation sent by email. SMS failed: …"). "Sent" means the provider accepted it, never that it was received. |
| 18 Dec 2026 | **The simulation page drives the demonstration system** (owner's request: "when i do the simulation … whoever is logged in in e.g water comitee dashboard … if i turn pump on, it shows water running, when i do fault it shows as notification and an issue to the dashboard … always ensure nicholas gets notifications"): a pump ON/OFF, pump fault, leak, or clearing a fault on `/demo/water-flow` pressed by a **signed-in committee member or administrator** also reaches the demonstration site (`demo_simulate`, simulated sites only, audited `demonstration_input`), so every dashboard follows live and a fault opens a real incident that alerts administrators (the owner included, also when he pressed the button), the owner/operator and the committee. Visitors who are not signed in write nothing (the page stays its own simulation). Automatic-mode switching inside the page is not sent. Supersedes "frontend only" (18 Nov) for signed-in staff. |
| 18 Dec 2026 | **Solar failure and a low river raise incidents** (owner's request: "make solar failure and low river also raise incidents"): on demonstration sites, "Solar power failure" (battery below 23 V for 10 minutes: the panels are not charging it; never at night in normal running) and "River too low at the intake" (intake level sensor below 20% of the safe working depth for 10 minutes) are ordinary alert rules, so the simulation page's Solar failure and Low river buttons open incidents and alert administrators (the owner included), the owner/operator and the committee; restoring records the recovery. The dashboard's Source stage shows "Too low". |
| 18 Dec 2026 | **Incidents close automatically after a verified recovery; every simulated fault is circled on the map** (owner's request: "make closing the incident automatic after recovery / Ensure also when a fault is simulated it shows also in the gps well circled in all dashboards"): once recovery is verified (readings, or confirmed at the site) the incident closes itself (outcome "Fault repaired" when a repair was recorded, else "No action needed"; audited as a system action; the recovery message is the only message, no extra "closed" SMS). A fault that returns afterwards opens a **new** incident (supersedes 17 Dec "reopens the same incident"). Every active fault is circled where it is on every map: pump fault at the pump, low river at the intake, solar failure at the solar array (the pump when the array has no position), storage at the tank, leak as before; the circle clears when the incident closes. |
| 18 Dec 2026 | **Scenario controls in real time on every role's dashboard** (owner's brief: leak, pump fault, solar failure, low river and tank full must update the map, readings, pump status, incidents and every relevant role dashboard without a refresh, target one second from the committed change; notifications at once; delivery tracked separately; the database the only source of truth; simulation never operates real equipment): screens reload the moment a change arrives (no waiting period), and the **simulated** controller confirms a pump request within about 2–7 seconds (was up to 80). Real sites are unchanged: nothing is actuated. |
| 18 Dec 2026 | **Farmer role and farmer dashboard to the owner's mockup** (owner's request: "this is the look i want a farmer to have. also add farmer user to database and ensure he is roled"; the owner's mockup is the chosen design, no options round): a **Farmer** site role, chosen in Users like the other roles (Customers → App access also gives it), so farmers appear in Users. A farmer sees only their own water system: greeting and status, five tiles (Water flow, Tank level, Pump, Pipeline, Solar power), My water system (source → pump → tank → your farm) and the map, Alerts & updates, Water overview (today), Quick actions (**Stop pump / Start pump requests**, recent code and reason, counted only when the controller confirms; **Generate report (PDF)** the one orange action), and collapsible Tank level trend, System activity & records, Your bill & payments (customers only), Messages and Infrastructure health. The farmer's sidebar (Dashboard, My water system, Alerts & incidents, Water usage, Reports, Messages) opens sections of that one page. Honest deviations from the mockup: **no weather** (no data source), **no photo** (initials), **no irrigation/livestock split** (no meter records it; "Your farm" and the farmer's meter instead), **tank in % only** (no capacity recorded), and no Settings for farmers. |
| 17 Dec 2026 | **Sign-in to the owner's new mockup** ("replace current login page with this, don't touch the functionality, I need it as it is"; no options round, owner's explicit design): River Athi full screen (a frame of the owner's video), one centred card (logo + "Intelligent Water Management Platform", "Intelligent Water Management System", Phone/Email tabs, Kenya flag +254, **Continue**, helper line, "Secure and trusted access" box with Terms and Privacy), three benefits and "River Athi · Makueni County, Kenya" on the left (under the card on phones), a teal wave. The sign-in flow is unchanged. Two honest deviations: the helper says "To sign in, …" (not "or create an account": sign-ups are invite-only) and the logo is the approved artwork (no ® added). Supersedes the 15 Dec sign-in mockups' layout. |
| 15 Dec 2026 | The administrator's email and phone belong to **one account**: the phone is linked by a code sent to it (Supabase phone change), never typed in by someone else. Administrator changes need a code sign-in from the last 15 minutes ("recent-code check", owner's choice). |
| 15 Dec 2026 | **Switch Workspace replaces "View as"** (owner's choice; supersedes the 18 Nov real role switch): the platform administrator previews System Administrator, Owner/Operator, Technician, Registered Customer and General Community as screen-only previews, with actions off, no role change and no writes. |
| 12 Dec 2026 | Device photos on the simulation page: Option A "Photo grid" (8 parts, role + credit only). Free-licence photos only, credited; no BenchTwin 3D models or stock photos. BenchTwin share link and recording to be added once the owner has a BenchTwin project. |
| 18 Nov 2026 | Live water-flow simulation at `/demo/water-flow`, linked from the homepage. Frontend only; never touches equipment or production data. In automatic mode **AquaSentinel requests and the local controller acts** (operator confirms or auto-confirm), so "never controls pumps" stays true. Built directly without an options round (owner's explicit instruction). |
| 18 Nov 2026 | Trust & legal pages simplified for judges: small centred page, summary rows with the full text on tap, one button (Email us) (Option A). Legal text unchanged. |
| 18 Nov 2026 | Same light water theme on every device; the device's dark mode never changes colours (laptop = phone). |
| 18 Nov 2026 | Demo PPT: homepage link (Option B) to `/demoppt`; the Microsoft viewer loads only on tap, so no third-party cookies by default (Cookies/Privacy v1.4). |
| 18 Nov 2026 | Owner's account is the **platform administrator**: holds every role, switches role for real ("View as" in the account menu, Option A; *superseded 15 Dec by the Switch Workspace preview*), and manages people in the People console (sidebar → Admin → People). The owner's email is recognised by a SHA-256 hash, never written in the public repo. Adding new people stays in Supabase for now (*superseded 16 Dec: Add user in the console*); removing people needs owner approval (destructive SQL). |
| 18 Nov 2026 | Sign-in page shows only the logo, the sign-in card and the Trust & legal links (Option A). The product explanation lives on the public website, not repeated here. *Superseded 15 Dec by the owner's sign-in mockups.* |
| 18 Nov 2026 | One journey, no duplication (see §4a). |
| 18 Nov 2026 | Operator Home: owner chose Option A "Status first" from three screenshot options. |
| 18 Nov 2026 | Permanent agent rules (`AGENT_RULES.md`): no hallucination, no regressions, design lock, ~3 screenshot options before any UI change, views over new tables, no Edge Functions, no legacy code, realtime UI with no page reload, PRD updated with every change. "Always make it live" applies **after** the owner picks an option. |

## 2a. How the three doctrines fit together (14 Dec 2026)
- **Order of authority:**
  1. safety, security, law and accessibility;
  2. owner decisions in §2;
  3. brand and design system (the look);
  4. `ALL_SYSTEMS.md` (interaction and release standards);
  5. the engineering doctrine (what to build).
- **Agree already:**
  - light theme only (`ALL_SYSTEMS` §3 allows light/dark "only where required");
  - one primary action per screen;
  - realtime updates with no reload (§8);
  - RLS and least privilege (§12);
  - views over duplicated tables (§15);
  - mockups before significant visual change: our ~3 screenshot options satisfy §16.
- **Known conflicts and gaps, reported for owner decision (not changed silently):**
  - **Long-stem arrows on calls to action:** `ArrowRight` on "See Our Approach", the "Read more" links and sign-in's
    **Continue** (owner's mockup, 17 Dec), versus
    §4 "chevrons for sequential navigation".
  - **Two token families:** `lp-*` and `as-*`, versus §3's single set of centralised semantic tokens.
  - **Spacing:** some arbitrary pixel sizes, versus the 4px scale.
  - ~~Sign-in redirect in the browser only~~: resolved 15 Dec, the server checks the session first (`src/proxy.ts`).
  The full gap report goes to the owner before any broad remediation.
- **Not applicable:** commerce (§13A/§13B); AI surfaces (§11) until AI is approved.

## 3. Current live state
**Public website** (route group `(site)`, shared header with menu drawer and footer):
- **Header** (14 Dec): the logo, then **Home** and **Who We Are** (`/about`); a search field (laptop) or search icon
  (tablet/phone) over a built-in index of public pages and sections (`src/lib/site/search.ts`), then Sign In; the menu
  on tablet and phone.
- `/` homepage (gateway): **full-width hero video of the River Athi** (the owner's recorded footage,
  `public/landing/river-athi.mp4` + first-frame poster). It is muted, looping and inline, with no controls; reduced
  motion and blocked autoplay show the poster. Over a left navy fade (bottom fade on phones):
  - "NGOMANO, MAKUENI COUNTY";
  - "A smarter way to manage community water.";
  - one line;
  - **See Our Approach** + **Explore Live Simulation**;
  - a discreet "River Athi · Recorded footage" label.
  Then **One connected platform** (14 Dec, Option D3 "Engineering section", `src/components/public/ecosystem.tsx`,
  content `src/lib/site/ecosystem.ts`):
  - a fine-line hydraulic drawing of River Athi → Solar pumping → Water storage → Distribution → Smart metering →
    Households and farms;
  - water as a solid line, data as dashed cyan telemetry to the AquaSentinel line;
  - select a stage (or the logo) to see its photo, what AquaSentinel does there, and each capability's status:
    **Live** (in the app today), **Simulated** (simulated readings or the interactive simulation) or **Planned**;
  - a two-sentence problem and solution lead, a one-line benefits row and the photo honesty note.
  The old principles band, "Water problems in Ngomano" section, phone pilot strip and decorative waves are removed
  (the problem detail stays on `/challenge`). There is one hero video and one `h1`.
- **Footer** (restored 16 Dec to the pre-#54 design, owner's request): a water wave on top; the logo, "A proposed tool to help
  communities monitor, respond to and maintain their water systems. It would never control pumps." and the email; an
  **Explore** column and a **Legal** column (Privacy Policy, Terms of Service, Cookie Policy, Security); bottom strip
  "© 2026 AquaSentinel. All rights reserved." · "Ngomano, Makueni County".
- Public label **"The Problem"** replaces "The Challenge" (the route `/challenge` is unchanged; the official
  programme name "IFSL Digital Innovation Challenge" is kept).
- `/challenge`, `/approach`, `/pilot`, `/about`, `/contact` (content in `src/lib/site/content.ts`, IFSL §3.2 facts).
- `/demoppt` **Demo PPT**: the owner's OneDrive PowerPoint (`src/components/public/ppt-embed.tsx`), loaded only after
  "View presentation" is tapped. Reached from the footer's Explore list and the phone menu (under Contact).
- `/demo/water-flow` **Live water-flow simulation**, labelled "Interactive Simulation — No Physical Equipment
  Connected." Reached from the hero's "Explore Live Simulation" button.
  - **Engine:** `src/lib/sim/engine.ts`, one deterministic engine that drives the SVG digital twin and every number
    (River Athi → intake → pump → smart meter → distribution pipe → storage tank).
  - **Water and metering:** water moves inside the pipes only while it flows. The meter counts L/min and the
    cumulative total. The tank changes by net volume ÷ capacity.
  - **Controls:** manual ON/OFF; automatic mode (low/high thresholds with hysteresis); water use; speed ×1/×60/×300;
    faults (solar, leak, pump fault, low river) with restore; reset; a 10-step guided demo.
  - **Automatic mode:** AquaSentinel detects the low level and sends a start request; the simulated local pump
    controller starts the pump (operator confirms, or auto-confirm).
  - **Frontend only** for visitors: no database writes or API calls. **Signed-in committee members and administrators** (18 Dec, #90, `src/lib/sim/system-link.ts`): their button presses (pump ON/OFF, pump fault, leak, solar failure, low river, clear) also reach the demonstration site through `demo_simulate`, so the dashboards, incidents and notifications follow the page.
  - **Photo digital twin** (Option A "photo chain", 19 Nov): the owner's photos sit on the components, with live
    water, levels and meter drawn on top. The photos are `public/sim/*.jpg` (metadata stripped, faces blurred),
    captioned with their real place, plus a note that they show existing systems for illustration and are not
    AquaSentinel installations.
  - **Shared across pages and devices:**
    - Pages: `/demo/water-flow` (whole system), `/demo/technician` (controls), `/demo/community` (photo chain, tank,
      alerts). All are linked by a tab bar and a "Live on n screens" badge.
    - One screen leads and runs the engine (presence election); the others send actions and render snapshots
      (Supabase Realtime **broadcast** channel `sim-demo`). No tables, no writes.
    - The shared simulation is public: everyone who opens a demo page at the same time controls the same simulation.
  - **Monitoring unit's parts** (Option A "Photo grid", 12 Dec): under the simulation on `/demo/water-flow`, 8 example
    photos of the parts planned for the Gate C monitoring unit (ESP32, ultrasonic level sensor, float switch, smart
    water meter, relay, ADS1115, GSM modem, LoRa), each with its role and credit. Wikimedia Commons, CC0 / CC BY-SA 4.0,
    resized, in `public/sim/parts/` (`src/components/sim/unit-parts.tsx`). Note: "Not AquaSentinel hardware." From the
    BenchTwin audit (9–10 Dec). No BenchTwin embed, link or recording yet: the owner has no BenchTwin project yet.

**Trust & legal** (English + Kiswahili, `src/lib/legal/content.ts`): `/legal`, `/privacy`, `/terms`, `/cookies`,
`/security`. Public for visitors; inside the app shell for signed-in users. A simplified, small centred page
(Option A):
- each section as one summary row; tap a row to open its full text;
- one button, **Email us**;
- Back and English · Kiswahili as quiet text links.

**Sign-in** `/sign-in` (15 Dec, owner's mockups; `src/components/auth/sign-in.tsx`, `otp-sign-in.tsx`, wording EN + SW in
`src/lib/auth/copy.ts`):
- layout (17 Dec, owner's mockup): River Athi full screen (`public/sign-in/river-athi.jpg`, a frame of the owner's
  video), one centred card with the logo and "Intelligent Water Management Platform", the title "Intelligent Water
  Management System", the form, a helper line and the "Secure and trusted access" box (Terms, Privacy); three benefits
  and the place beside the card on laptops (under it on phones and tablets); a teal wave. EN | SW toggle (`?lang=sw`);
- Phone number (default, Kenya flag `+254`, normalised to E.164) or Email address; **Continue**; six code boxes with
  autofill and paste; "Code expires in mm:ss" (5 minutes); "Resend code" after 60 s; change number/email; inline errors;
- Supabase Auth creates, expires and checks every code; email through Gmail SMTP, SMS through the Send SMS hook
  `src/app/api/auth/send-sms/route.ts` → Africa's Talking (`src/lib/sms/africas-talking.ts`; sandbox simulator until the owner
  approves live SMS; signed requests only, code never logged or stored); `shouldCreateUser: false`
  and the same screen for unregistered addresses (no enumeration). No passwords, role picker or sign-up link;
- **server-side session check** `src/proxy.ts`: `/dashboard`, `/users` and every sidebar module route need a valid session (checked with
  Supabase Auth), `/sign-in` sends signed-in people to `/dashboard` (the server is the only place that redirects; stale browser sign-in data is
  cleared on the sign-in page, so the two can never loop). Sign out ends the session.
- Email template: `supabase/templates/magic_link.html`. Hosted Auth settings: `docs/ENVIRONMENTS.md`.

**Signed-in app** (route group `(app)`): `/dashboard` is one dynamic dashboard (17 Dec, Unified administration,
`src/components/admin-dashboard/`; perspectives of the owner's mockups, PR 2 #72). One read function,
`dashboard_summary(org, site, days)`, feeds every perspective; the layout follows the perspective
(`src/components/admin-dashboard/variant.ts`, unit-tested):
- **Super administrator console:** View as in the header, counties / water companies / water committees / water systems
  / active users, active-alerts strip, **coverage map**, water supplied chart, system health ring, organisation
  performance, Recent activity, Audit events, water systems list;
- **County oversight:** water systems, infrastructure reliability, active incidents, county coverage map, supply trend,
  service availability, maintenance progress, insights, activity, with **no names, messages or audit log** (enforced in
  the function);
- **Water company** and **Water committee:** production, assigned water systems, supply status, maintenance, incidents,
  community communications, insights and activity;
- **System overview** (a water system in an administrator's focus, with a Back link) and the system **Dashboard** (site
  administrators and committee members): Operator Home's next-action card (same actions), the water journey
  (source → pumping → storage → distribution → metering, each in words), storage with an estimated supply, supply chart,
  pumps & solar, key figures, activity and insights;
- **Customers, meters and collections** (18 Dec, #77): from `billing_summary` (providers only): customers and meters,
  water consumed today with the busiest zone, revenue collected against the amount billed for last month; the supply chart
  adds "Consumed today (smart meters)". **Not set up yet:** distributed volume and non-revenue water (and every measure
  where a water system has no customers, meters or bills yet);
- **Insights** (Lightbulb, "rules, not AI"): storage falling below 30% within 72 hours at the last 24 hours' rate,
  repeated faults, systems not reporting, each with its evidence;
- **Period** Last 24 hours / 7 days / 30 days kept in the URL (`?range=`); live via Realtime (readings, incidents, audit
  log, SMS, notifications, organisation links) with a 60 s safety poll; loading, empty and error states;
- **Map** (`src/components/map/water-map.tsx`, Leaflet, loaded only when a dashboard shows it): OpenStreetMap map and
  Esri satellite with attribution, map/satellite switch, zoom, full screen, markers that open the water system. Only
  systems with a **recorded location** are placed; the Super administrator records one with its source ("Record a
  location", recent code, audited); nothing is invented.
- **Infrastructure on the map** (18 Dec, owner's screenshot "show as it is where there is pipeline leakage";
  `src/components/map/infrastructure-map.tsx`, pure layout `src/lib/map/layout.ts`, unit-tested): intake, pump, tank and
  pipeline routes from `assets` as round icon pins with white labels; the pipeline green; an **active suspected leak**
  turns its affected stretch red with a "Leak (AS-…)" pin and a red area (dashboards) or a dashed geofence (incident
  page); the place and coordinates chip, zoom and a metric scale. When restoration is verified (recovered or closed)
  the same records draw it green again, live (Realtime on `assets` and `incidents`). Shown on the system dashboards,
  every coverage map and the incident page ("Where it is", with sensors, coordinates, an "All infrastructure" filter
  and the map key). The demonstration site is anchored on the one verified OpenStreetMap place named Ngomano in
  Makueni (-1.7674, 37.8293, Kalawa/Kako ward, owner's choice); its intake, pump, pipeline, sensors and tank are an
  **illustrative layout** (`assets.is_surveyed` false; no line under the map since 18 Dec, owner's request: the owner
  says it is a simulation when presenting). The map is used as it is (owner's decision, 18 Dec);
  the location is not raised again.
**Farmers and customers with an account** (18 Dec, #86; `src/components/farmer/farmer-home.tsx`): a customer linked to a
sign-in account (and the Super administrator's "Farmer / customer" View as) sees only **Your water**, read by
`farmer_home`: tank and pump status (with "Pump stopped automatically: tank full" when it happened), used today and
in the last 30 days, the latest bill with payments, "What happened" (pump and service events), and one orange
**Download report (PDF)** (`src/lib/farmer/report.ts`, `src/lib/pdf/simple-pdf.ts`: summary, pump and tank events with
who confirmed them, interruptions, daily use, payments, honesty notes). The sidebar shows Dashboard only. Live via
Realtime. On demonstration sites a full tank (95%) requests an automatic pump stop and a low tank (40%) a restart after
that stop (`_tank_guard`); the farmer is told when the controller confirms.
**Farmer role and dashboard** (18 Dec, #88, owner's mockup; `src/components/farmer/farmer-home.tsx`, read
`farmer_dashboard`): people with the **Farmer** role (Users) or a linked customer account see the farmer dashboard
(greeting, five tiles, My water system and map, Alerts & updates, Water overview (today), Quick actions with Stop/Start
pump requests and Generate report (PDF), collapsible records). The sidebar is `FARMER_NAV` (section links on the one
page). Farmers are not site members for staff purposes (`is_site_member` excludes them): they never see staff, other
customers, messages of others, contacts or the audit log.
**Scope menu** (top bar, Super administrator): Platform, then Counties, Water companies, Water committees,
Farmers and customers (`farmer_people`: customers and Farmer-role members) and Water systems; choosing one starts the
same read-only View as.
**Faults on the map** (18 Dec, #92): every active incident is circled where it is (red area, the marker turns red and
links to the incident), like a leak: pump faults at the pump, a low river at the intake, a solar failure at the solar
array (or the pump when the array has no position), storage at the tank; on every map (coverage, Water systems,
Infrastructure, the system and farmer dashboards, the incident page), cleared live when the incident closes. **Stop pump / Start pump** (`src/components/incidents/pump-request.tsx`) sits in the incident
page's Next step row and under Storage / Pumps & solar on the system dashboards (operators, technicians, site
administrators; reason and recent code; counts only when the controller confirms).
Operators and technicians (and the Operator / Technician / Customer / Community previews) keep **Operator Home**
(Option A "Status first", `src/components/operator-home/operator-home.tsx`):
- greeting with the status in words;
- next-action card (most urgent alert, who is responsible, one orange button: Acknowledge / Assign technician /
  Close incident / Take this job, or Report a problem when all is well);
- four reading tiles (flow, storage, pump, solar).
Live via Realtime; no reload. Shell: sidebar (below), site chip, **notification bell** (17 Dec), account/environment menu,
and **Sign out** at the bottom of the sidebar (16 Dec, owner's request). Sign out (sidebar or account menu) ends
the session and returns to `/sign-in`; Back does not reopen the app.

**Sidebar architecture** (16 Dec, owner's mockup; registry `src/lib/nav/modules.ts`, shell
`src/components/shell/app-shell.tsx`):
- one registry lists every module (group, label, Lucide icon, route, status, one-line description, admin only); the
  sidebar, the routes, the proxy matcher and a unit test (`tests/unit/nav-modules.test.ts`) all follow it;
- sentence-case group labels; the active item highlighted; every module is built (18 Dec), so the Coming soon page and
  marker are removed;
- laptop: collapse to an icon rail (PanelLeftClose / PanelLeftOpen), remembered in the browser; phone: a Menu button
  opens the same list in a left panel; all links are client-side (no full reloads);
- admin-only items are hidden from others; the database still enforces access;
- by administrator category (17 Dec, `visibleModule`): the Super administrator sees every module; county administrators
  see no Customers, Billing, Smart meters, Communications or administration modules; water companies and committees see
  their service modules; a site role keeps its own modules.

| Group | Module | Route | Status |
|---|---|---|---|
| Overview | Dashboard | `/dashboard` | Live (Operator Home) |
| Overview | Water systems | `/water-systems` | Live (18 Dec): systems in scope on the map and in a list |
| Operations | Infrastructure | `/infrastructure` | Live (18 Dec): asset register, map, add and edit |
| Operations | Smart meters | `/smart-meters` | Live (18 Dec): meters, today's use, 7-day average, "Higher than usual", 14-day chart, manual reading (unusually high readings need a confirmation and a reason, audited) |
| Operations | Alerts & incidents | `/alerts`, `/alerts/<reference>` | Live (17 Dec): incident list and the incident page |
| Operations | Maintenance | `/maintenance` | Live (18 Dec): planned work, repairs from incidents, history |
| Services | Customers | `/customers` | Live (18 Dec): search, zone and type filters, add/edit (recent code), meter, bills and payments |
| Services | Billing & payments | `/billing` | Live (18 Dec): tariff, Generate bills, bills, simulated M-Pesa and cash payments, printable receipts |
| Services | Communications | `/communications` (+ `/sent`, `/announcements`, `/delivery`, `/templates`) | Live (17 Dec), admin/operator/committee and platform admin |
| Services | Reports & analytics | `/reports` | Live (18 Dec): supplied vs metered, non-revenue water, consumption by zone and weekly trend, incident response times, **water conservation and response** (leaks, water lost, water kept by protective stops, detection → alert and → pump stopped), collections; 7/30 days; CSV export |
| Administration | Users | `/users` | Live, platform admin only (`/console` redirects) |
| Administration | Organisations | `/organisations` | Live (17 Dec), Super administrator only |
| Administration | Security & audit | `/security-audit` | Live (18 Dec), platform admin only: security figures, identity drift, filtered audit log, CSV export |
| Administration | Settings | `/settings` | Live (18 Dec): water tariff, alert thresholds (audited), notifications; sub-item **Trust & legal** (`/legal`) |

**Notifications and Communications** (17 Dec 2026; engine in the database, see §5):
- **Bell** in the top bar for every signed-in user: unread count, the newest 30 notifications, Acknowledge, Reply (same
  commands as SMS), Open, Mark all as read, and a Phone notifications switch (web push, `public/sw.js`).
- **Communications** (sidebar → Services, collapsible with five sub-items; site managers and the platform admin):
  - **Inbox**: SMS and in-app replies with sender (name or masked number), linked incident, reply box;
  - **Sent messages**: each event with recipients, reads, acknowledgements and SMS/push status counts;
  - **Announcements**: the one orange action **New announcement** (audiences with live counts, EN + SW text, SMS-length
    counter; recent code required) and **Community contacts** (add, edit, Stop messages; masked numbers);
  - **Delivery history**: every SMS and push with honest status; filter Failed; **Send again** for failed SMS under 24 h;
  - **Message templates**: every event × audience × language; the platform admin edits with placeholder check and preview.
- Server routes: `/api/sms/inbound` (Africa's Talking incoming messages; token + shortcode), `/api/push/subscribe`;
  `/api/sms/dispatch` also sends pending push. Statuses: "Delivered" only on Africa's Talking's report; push "Sent" at most.
- The old Messages sheet (`src/components/sms/phone.tsx`, `openMessages`, `as-messages-seen`) is removed (replaced by the bell).
- **Who is told (17 Dec, owner's choices):** administrators and owner/operator every incident change (detected,
  acknowledged, assigned, flow restored, closed); technicians when assigned (then restored and closed for their job);
  committee on opened and flow restored. In the app, by SMS and push. Real people on the demonstration site get real SMS;
  demo accounts and community contacts there are recorded only.
- **Automatic close** (18 Dec, #92): a verified recovery closes the incident at once (audited, system); the recovery
  message is the only one sent. A fault that comes back afterwards opens a new incident and alerts again (supersedes the
  17 Dec reopen rule).
- **Realtime volume** (18 Dec, #92): screens subscribe to one reading per batch (`pump_running`) and reload 5 s after the
  last event, and a demonstration fast-forward shifts only its own window of readings, so a simulated fault no longer
  exceeds Realtime's message limit.
- **Speed of screens** (18 Dec, #93; `liveScheduler` in `src/lib/comms/use-live.ts`, unit-tested): a change reloads the
  screen within 40 ms of arriving (one reload for a burst, never two at once, one catch-up 5 s later). Measured locally
  with six accounts open together (Super, County, Water company, Water committee, Technician, Farmer), from the
  committed change to the screen: faults 0.6–1.4 s, restorations 0.3–0.8 s, tank full 0.2–0.4 s (before: 1–2 s). The
  remaining time is Realtime's own delivery; production adds the network.
- **Speed (17 Dec, #71):** queuing an SMS or push calls `/api/sms/dispatch` at once (trigger → `_dispatch_now` → pg_net, once per transaction, only where the dispatch tick is scheduled); the minute job retries. Before: event → Africa's Talking 52–98 s; Africa's Talking → phone 2–4 s.
- **Wording (17 Dec, #71):** concise role-specific templates, no "Reply …" lines until two-way SMS works (the current sender cannot take replies).
- **Not yet verified live:** inbound replies and push need the owner's Vercel and Africa's Talking settings (§7). Inbound SMS needs a two-way shortcode or a keyword on Africa's Talking's shared shortcode 20880; the route accepts an optional keyword prefix (`AFRICASTALKING_KEYWORD`, "AQUA 1").

**Platform admin (owner only):**
- **View as** (account menu; 15 Dec Switch Workspace, extended 17 Dec): Super administrator, then **County, Water
  company and Water committee administrator** (each opens its organisations, with water-system counts; the preview bar
  names the organisation; starting and ending are audited by `admin_view_as`), then Operator, Technician, Registered
  customer and General community. A screen-only preview (`src/lib/auth/workspace-preview.tsx`): a "Previewing …" bar with Exit,
  actions off, no role change, no writes. Customer and Community previews show the demo site's water status as
  a service notice, an SMS on a basic phone and a noticeboard notice (EN + SW); the Customer preview also shows one
  demonstration customer's meter, latest bill and receipts (simulated sites only; never a real person's account).
- **Mobile number for sign-in** (account menu, everyone): add or change a number by entering the code sent to it.
- **Confirm it's you:** People console changes refused for want of a recent code ask for a fresh code, then retry.
- **Organisations** `/organisations` (17 Dec; sidebar → Administration; `src/components/admin/organisations-screen.tsx`):
  counties, water companies and water committees; one orange **Add organisation**; a side panel to rename, set the
  county, link water systems and add or remove administrators (people from Users). Recent code required, audited,
  live; links and administrators end softly (history kept).
- **Users** `/users` (16 Dec, owner's mockup; sidebar → Administration → Users; also "Open Users" in the account menu;
  `src/components/admin/users-console.tsx`, `user-drawer.tsx`, logic `src/lib/admin/users.ts`):
  - status filter buttons with counts (All users, Active, Pending invitation, Suspended, Inactive, Deleted), search by
    name, email or number, role filter, sort by name or last sign-in, 10 per page with chevrons; compact table on
    laptops, stacked rows on phones;
  - ellipsis menu: View and edit, Resend invitation (pending only), Suspend account, Make inactive, Reactivate account,
    Delete user; unavailable items say why (own account, last active administrator);
  - server routes `/api/admin/people` (add, optional invitation), `/api/admin/people/:id` (PATCH edit, DELETE),
    `/:id/status`, `/:id/invite`: the database decides and audits first, Supabase Auth follows (ban/unban, soft delete,
    contact change), the final state is read back, and a half-finished sync is reported, never shown as success;
  - **invitations** (17 Dec; email too since 18 Dec, #87): sent by SMS and, when the account has an email, by Supabase Auth's sign-in email; the message says which went through; the account is created first and kept even if the SMS fails; the toast reports the account
    and the invitation separately, with Africa's Talking's refusal in plain words; the provider's status is audited
    (`invitation_failed`); Resend invitation works from the ellipsis menu while the user is Pending invitation;
  - a suspended, inactive or deleted person's open app signs out live with "Your account is not active" (EN + SW);
  - the list updates live (Realtime on `site_members`, `profiles`, `audit_log`);
  - **consistency** (16 Dec): every edit, delete and status change mirrors the Supabase Auth display name and ban
    through the Admin API and verifies both sides; opening Users repairs name and ban drift automatically
    (`/api/admin/people/reconcile`); accounts on no site show as **No site access** with **Add to site**.
- *Previous People console (superseded 16 Dec by Users):*
  - lists everyone on the site with name, email, role, last sign-in and masked phone;
  - **Add user** (16 Dec): a side panel with Name, Email (optional), Tel (+254) and Role; the server route
    `/api/admin/people` creates the sign-in account with the secret key, the database adds the membership
    (`admin_add_member`, recent code, audited `member_added`); people without email show "No email";
  - inline role change and name edit, each with a spinner, a green "Saved" check and a success toast;
  - updates live; non-admins are redirected to Home.

**Alerts & incidents** (17 Dec 2026, owner's mockup; `src/components/incidents/`):
- `/alerts`: every incident the person may see (RLS; during View as an organisation, its linked water systems only),
  Open / Closed tabs in the URL, priority, water system, status; Report a problem for site members;
- `/alerts/<reference>` (also by id; the bell, the dashboards, Operator Home and activity rows link here): one read,
  `incident_detail`, live through Realtime. Status, **estimated water loss** (pumped minus arrived, leaks only),
  priority; inlet/outlet flow (L/min), pressure with its change against the pre-alert level, tank; the flow chart with
  the detection marker; "Where it is" (asset schematic from the records, the map only where a location is recorded,
  never a surveyed route); **Automated actions** (detection, alerts, controller requests and confirmations, labelled
  simulated controller); Response team; **Evidence** (private photos, signed links); Notifications with honest SMS
  counts; the stage timeline (Detected → Alerts sent → Pump stopped → Technician assigned → Repair recorded → Water
  restored → Resolved, each from a recorded fact); actions: Acknowledge / Assign / Record findings and repair
  (Update progress) / Confirm water is flowing / Mark as resolved, Add evidence, Request pump stop or start;
- county oversight (and View as County) sees no names, photos or messages; organisations not linked to the water
  system get "Incident not found";
- demonstration: "Simulate pipeline leak" in the environment dialog; the simulated controller answers within a few seconds
  (18 Dec, #93); restarting after a recorded repair repairs the simulated pipe, readings verify recovery.
- `/incidents` and `/incidents/<id>` redirect permanently to `/alerts`.

**Parked (not routed, kept for reuse)** in `src/_parked/` (excluded from build/lint): old Site, Tasks, Brief
and dashboard screens, and the old Home components (`src/_parked/components/home/`). `/site`, `/tasks`, `/brief` redirect to `/`.

## 4. Design system (locked)
Water colour theme; tokens are defined in `src/app/globals.css` and documented in `DESIGN_SYSTEM.md`.
- **One light theme on every device:** the site ignores the device's dark mode (`color-scheme: light`, no dark
  tokens), so a laptop in dark mode looks exactly like the phone.
- Public site `lp-*`: ink #0c1a3a, navy #0a3a6c, body #3e4f69, blue #015a86, blue-deep #01426f, cyan #08a8cd,
  band #f7fafb, pill #e2f3f9, wave #c7eaf6. Headings Instrument Serif (`.lp-heading`), body Geist.
- App: canvas #f5fbfa, line #dce8e6, teal #00afce, teal-strong #0093ae, accent #00738c, navy #003a72,
  orange #fb4803 (one primary action per screen only). Status colours always paired with an icon and a word.

## 4a. Experience principle: one journey, no duplication (owner decision, 18 Nov 2026)
- **Say it once.** Each piece of content lives in one place and is linked, not repeated:
  - what AquaSentinel is and the challenge → public website;
  - policies → Trust & legal;
  - work → the signed-in app.
  Before adding text or a section, check whether it already exists elsewhere.
- **One common navigation journey:** public site → Sign in → Home → detail screens → back to Home. It uses the same
  shell, the same back behaviour and the same patterns on every screen, so people always know where they are.
- **Keep the eye on the task:** short, purposeful screens with one obvious next step (one orange action). No filler,
  repeated marketing or dead ends, so nothing makes the user lose interest.
- Agents check every new screen and option against this before proposing it.

## 5. Data model (reuse before adding)
- **Tables (26):** `alert_rules`, `assets`, `audit_log`, `bills`, `community_contacts`, `control_requests`, `customers`, `devices`,
  `incident_evidence`, `incidents`, `maintenance_tasks`, `meter_readings`, `meters`, `payments`, `tariffs`,
  `notification_templates`, `notifications`, `organisation_members`, `organisation_sites`, `organisations`, `profiles`,
  `push_subscriptions`, `readings`, `site_members`, `sites`, `sms_messages`. RLS on all; writes through SECURITY DEFINER
  functions.
- **Organisations** (`20261217013000_organisations.sql`, 17 Dec 2026, expand-only; pgTAP 011). Three tables, justified
  because `sites` has no parent organisation and `site_members` holds work roles on one system: `organisations`
  (enum `organisation_kind` county | company | committee, optional parent county), `organisation_sites` (explicit link)
  and `organisation_members` (administrators). Links and memberships end with `ended_at` (no deletes). Helpers
  `_org_site_access`, `_oversight_access`, `site_access`, `_is_org_admin`, `_org_visible`; additional read policies on
  `sites`, `assets`, `devices`, `readings`, `alert_rules`, `incidents` (Super administrator and linked organisations) and
  `audit_log` (Super administrator, companies, committees; never counties). RPCs `admin_scopes`, `scope_sites`,
  `admin_view_as`, `admin_org_save`, `admin_org_link_site`, `admin_org_member_set`, `admin_org_members` (management:
  Super administrator + recent code, audited). Realtime adds the three tables. Demo seed (simulated site only):
  "Makueni County" and "Ngomano Water Committee", both `is_simulated`; no company invented.
- **Platform admin** (`20261118100000_platform_admin.sql`):
  - column `profiles.is_platform_admin`;
  - trigger `on_auth_user_owner` grants it, plus admin on every site, to the owner's email (matched by hash);
  - RPCs `switch_my_role`, `admin_list_members`, `admin_set_member_role`, `admin_update_profile`, all audited.
- **User management** (`20261216213216_user_management.sql`, 16 Dec 2026, expand-only): enum `account_status`,
  `profiles.account_status` + `status_changed_at`; `is_site_member`, `site_role` and `_is_platform_admin` require an
  active account (every policy and role-checked function follows); `_is_last_admin`; `admin_set_account_status`,
  `admin_delete_user` (soft delete: "Deleted user", number cleared, memberships and history kept, audited with the
  footprint), `admin_user_footprint`, `admin_list_users`, `admin_get_user` (full number, admin only),
  `admin_invitation_check` / `admin_record_invitation` (one a minute, audited), `admin_record_contact_change`;
  `admin_set_member_role` keeps one active administrator per site; `profiles` added to Realtime. pgTAP 008.
  `admin_list_members` is no longer used by the app: revoke it in a follow-up migration (contract step).
- **Identity consistency** (`20261216223426_identity_consistency.sql`, 16 Dec 2026, expand-only): backfills a profile
  for any Auth account without one; `admin_identity_drift()` (missing profile, name, ban, phone, no membership; platform
  admin only); `admin_list_users` also returns accounts on no site (role null). pgTAP 009.
- **Adding people** (`20261216210703_admin_add_people.sql`, 16 Dec 2026): `admin_can_add_people()` (checked before an
  account is created) and `admin_add_member(site, user, role)`, both platform admin + recent code; pgTAP 007.
- **Notifications** (`20261216232058_notifications.sql`, 17 Dec 2026, expand-only; pgTAP 010). Four new tables, each
  justified because no existing table can hold it: `notifications` (one in-app message per recipient per event, the
  parent of every channel delivery; `sms_messages` is only the SMS channel log and has no reader, read or acknowledged
  state), `community_contacts` (people without a Supabase Auth account; `profiles` requires one), `notification_templates`
  (editable wording, previously hard-coded in SQL) and `push_subscriptions` (browser keys have no other home). `sms_messages`
  gains `notification_id`, `contact_id` and `channel` ('sms' | 'app'). Engine `_notify`, `_queue_sms`, `_render`,
  `_handle_reply`; `_notify_incident`, `_assign`, `_mark_recovered`, `_close`, `_handle_inbound_sms` and `report_problem`
  now go through it. RPCs `notification_mark_read`, `notification_acknowledge`, `notification_reply`, `comms_*`
  (announcement, reply, retry, template save, contact save / opt-out, audience counts), `push_*` (service role).
  `_send_sms` and `sms_simulate_reply` stay as compatibility wrappers (contract later). Realtime adds `notifications`,
  `community_contacts`, `notification_templates`.
- **Alert routing and real SMS for real people** (`20261217010000_alert_routing_real_sms.sql`, 17 Dec 2026, expand-only;
  pgTAP 010 updated): redefines `_queue_sms` (demo accounts and contacts of demonstration sites recorded only, real people
  queued), `_notify_incident`, `_acknowledge` (new event `incident_acknowledged`), `_assign`, `_mark_recovered`, `_close`
  (audiences above; the assigned technician only). New template rows (acknowledged; administrator wording for assigned
  and restored); administrator and operator rows gain SMS only where they still hold the original wording.
- **Instant dispatch** (`20261217030000_instant_sms_dispatch.sql`, 17 Dec 2026, expand-only; pgTAP 013): `sms_messages.dispatched_at`, `sent_at`; `sms_claim_outbound` and `sms_record_send` record them; `_dispatch_now` (pg_net call to `/api/sms/dispatch`, skipped where the dispatch tick is not scheduled, once per transaction) fired by triggers on queued SMS (new or requeued) and pending push; `_audit_incident_reply` writes each incident reply to `audit_log` (`reply_received`, shown by `incident_timeline`); unedited templates rewritten.
- **Fault recurrence** (`20261217020000_fault_recurrence_alerts.sql`, 17 Dec 2026, expand-only; pgTAP 012): redefines
  `_evaluate_rules` (a recovered incident whose fault returns is reopened, audited `recurred`, alerted again) and
  `_mark_recovered` (each recovery has its own dedupe key).
- **Administrator dashboards** (`20261217040000_dashboards.sql`, 17 Dec 2026, expand-only; pgTAP 014): `sites` gains
  `latitude`, `longitude`, `location_source` (paired, with a source); `admin_site_location_set` (Super administrator,
  recent code, audited `site_location_set`); `dashboard_summary(p_org, p_site, p_days)` (SECURITY DEFINER, read-only):
  decides the scope (platform, organisation or one system) from the caller, aggregates existing tables and views only
  (water supplied = flow m³/h × time to the next reading, at most 15 minutes), and leaves out names, message figures and
  the activity log for county oversight. Repeated faults count new incidents and faults that came back (`recurred`). No new table.
- **Incidents v2** (`20261217050000_incident_metrics.sql` + `20261217050100_incidents_v2.sql`, 17 Dec 2026,
  expand-only; pgTAP 015, 25 assertions): metrics `outlet_flow` (m³/h) and `pressure` (bar); rule condition
  `flow_imbalance`; `alert_rules.asset_id`, `incidents.asset_id`; scenario `pipeline_leak` (check widened);
  `devices.simulation_pump`. Two tables, justified because no existing table holds them: `control_requests` (a request
  to a local controller and its answer; one waiting request per site and action) and `incident_evidence` (photo
  metadata for the private Storage bucket `incident-evidence`, 8 MB, JPEG/PNG/WebP, path `<site>/<incident>/<file>`).
  Functions: `_control_request` (safety checks: no restart into an unrepaired leak, no duplicates, pump state; audited
  `control_requested`), `control_request` (operator/technician/site admin, recent code, reason), `_control_controller_tick`
  (pg_cron `aquasentinel-controller` every minute: simulated sites confirm after 20 s, audit `control_confirmed` and
  notify through `_notify('control_confirmed')`; real sites expire after 30 min, audit `control_expired`),
  `incident_evidence_add`, `incident_detail(reference or id)` (scoped like `dashboard_summary`; county: no names,
  photos, messages or event details). Redefined: `_ingest`, `_simulated_reading_set`, `_simulate_step`,
  `demo_simulate`, `_evaluate_rules` (leak detection and recovery, readings paired by batch), `_handle_reply`
  (`STOP PUMP`/`ZIMA PAMPU` + `YES`/`NDIYO`). Realtime adds `control_requests`, `incident_evidence`. A demo leak rule on
  simulated sites only.
- **Metering and billing** (`20261217063405_metering_billing.sql`, 18 Dec 2026, expand-only; pgTAP 018, 18 assertions).
  Six tables, justified because no existing table can hold them: `customers` (people and water points served; `profiles`
  needs a sign-in account and `community_contacts` only holds SMS consent), `meters`, `meter_readings` (`readings` are per
  monitoring device and metric), `tariffs`, `bills` (unique customer + month: never billed twice) and `payments`. Read only
  by providers (`_can_manage_site`); never county oversight or technicians. View `meter_status` (latest reading, today,
  7-day average, `higher` above twice the average). Functions: `customer_save` (recent code; consent creates a community
  contact, withdrawal opts it out), `meter_reading_add`, `tariff_set` (recent code), `bills_generate` (finished months only)
  and `_bills_monthly_tick` (pg_cron `aquasentinel-billing`, 1st of the month), `payment_request` (simulated sites only,
  else `provider_not_configured`), `payment_record_cash`, `_payments_simulated_tick` (pg_cron `aquasentinel-payments`
  every 10 s, labelled simulated provider), `_payment_confirm` (receipt, bill status, audited), `_meters_tick` (pg_cron
  `aquasentinel-meters`, simulated meters every 15 min), `billing_summary`. Events `bill_issued` and `payment_received`
  reach the customer by SMS through `_notify` (community audience, one contact; EN + SW templates). Demonstration
  (simulated site only): 36 customers in four zones, meters, 35 days of readings, KSh 100/m³, last month's bills and about
  70% paid; their placeholder numbers are recorded, never texted. pgTAP 001 and 010 opt these demo contacts out so their
  counts stay exact.
- **Reports and settings** (`20261217065448_reports_settings.sql`, 18 Dec 2026, expand-only; pgTAP 019, 10 assertions;
  no new table): `consumption_report(sites, days)` (metered use per day, zone and customer type; providers only, null
  for county oversight), `incident_report(sites, days)` (counts, mean hours to acknowledge and to restore, by rule; no
  names), `alert_rule_set(rule, threshold, sustain, enabled)` (site administrators and providers, not operators; recent
  code; validated; audited `alert_rule_updated` with before and after), `security_overview()` (platform admin only:
  audit events, sensitive actions, account states, identity drift, failed SMS, administrators). Realtime adds
  `alert_rules`. Non-revenue water is computed in the app from supplied (flow readings) and metered use; on the
  demonstration site both are simulated independently, so the figure is illustrative and says so.
- **Impact measures and meter gateway** (`20261217140000_impact_measures.sql`, 18 Dec 2026, IFSL judging readiness,
  expand-only; pgTAP 020, 12 assertions; no new table): `_leak_measures(incident)` (water lost = Σ(inlet − outlet) × time;
  leak rate; water kept = leak rate × hours the pump stayed off after a confirmed protective stop, until restored);
  `incident_report` adds `leaks`, `water_lost_m3`, `leak_rate_m3_h`, `water_kept_m3`, `protective_stops`,
  `mean_minutes_to_alert`, `mean_minutes_to_protective_stop`; `ingest_meter_readings(device_key, readings)` lets a
  registered meter gateway send readings (`source` 'device') for meters on its own water system, with the device key
  check and rate limit of `ingest_readings`; readings never go backwards; exact replays ignored.
- **Farmer access** (`20261217200000_farmer_access.sql`, 18 Dec 2026, expand-only; pgTAP 022, 17 assertions; no new
  table): `customers.profile_id` (unique, the customer's own sign-in); `_my_customer_ids`, `_my_customer_sites` and read
  policies so a customer reads only their own customer, meter, readings, bills, payments and their site's readings;
  `admin_customer_link` (platform admin, recent code, audited); audience `customer` in `notifications` and templates,
  `_notify` reaches profiles linked to active customers; `sites.auto_pump_control` (true on simulated sites only);
  `control_requests.origin` adds `automatic`; trigger `readings_tank_guard` → `_tank_guard`; trigger
  `control_requests_automatic_notify` (events `pump_auto_stopped`, `pump_auto_started`, EN + SW); `_control_request`
  lets a protective stop adopt a waiting stop that has no incident; `demo_simulate` scenario `tank_full`; trigger
  `incidents_repair_recorded_notify` (event `repair_recorded` to admin and operator); `farmer_home`, `farmer_choices`;
  `admin_list_users` adds `customer_site` (Users shows "Customer").
- **Farmer role** (`20261217223000_farmer_role.sql` adds the enum value `farmer` to `member_role` on its own;
  `20261217223100_farmer_role_access.sql`, 18 Dec 2026, expand-only; pgTAP 023, 17 assertions; no new table):
  `is_site_member` excludes farmers; `_farmer_site_access` and read policies on `sites`, `assets`, `readings`,
  `alert_rules`, `incidents`, `control_requests`; members read their own membership; `control_request` accepts farmers;
  `_notify` reaches farmer members with the `customer` audience (never incident-linked staff messages);
  `admin_customer_link` also gives the Farmer role; `farmer_dashboard(p_customer, p_profile, p_days)` and
  `farmer_people(p_site)`. `farmer_home` and `farmer_choices` are no longer called by the app: contract later.
- **Solar and river incidents** (`20261218110000_source_level_metric.sql` adds the metric `source_level` on its own; `20261218110100_solar_river_incidents.sql`, 18 Dec 2026, expand-only; pgTAP 025, 12 assertions; no new table): `_ingest` accepts `source_level` (0–100 %); simulated readings add the intake level; scenarios `solar_fault` and `source_low` (`devices.simulation_scenario`, `demo_simulate`); demonstration rules "Solar power failure" and "River too low at the intake" on simulated sites only.
- **Automatic close and lighter fast-forward** (`20261218120000_auto_close_on_recovery.sql`, `20261218120100_light_fast_forward.sql`, 18 Dec 2026, expand-only; no new table; pgTAP 001, 010, 012, 015, 025 updated): `_mark_recovered` closes the incident after notifying the recovery (outcome `fault_repaired` when `action_taken` is recorded, else `no_action_needed`; `close_reason` "Closed automatically: …"; audited `closed` with `automatic`); recovered incidents already open are closed the same way; `demo_simulate` shifts only the readings inside its fast-forward window.
- **Quick simulated controller** (`20261218130000_controller_quick_confirm.sql`, 18 Dec 2026, expand-only; no new table): `_control_controller_tick` confirms simulated requests 2 seconds after they are made (was 20) and pg_cron `aquasentinel-controller` runs every 5 seconds (was every minute). Real sites unchanged (expire after 30 minutes, nothing actuated).
- **Simulation link** (`20261218100000_simulation_dashboard_link.sql`, 18 Dec 2026, expand-only; pgTAP 024, 10 assertions; no new table): `devices.simulation_pump` accepts `on` (held running, any hour); `demo_simulate` adds `pump_on` and `pump_off`.
- **Meter reading check** (`20261217160000_meter_reading_check.sql`, 18 Dec 2026, expand-only; pgTAP 021, 9 assertions; no new
  table): `meter_reading_record(meter, reading, confirm_reason)` returns `ok`, `unusually_high` (used, normal daily use,
  limit), `reading_lower_than_last`, `invalid_reading` or `not_authorised`; a confirmed high reading is audited
  (`meter_read` with `confirmed_unusually_high` and the reason). `meter_reading_add` now delegates to it with no
  confirmation (no bypass); it is no longer called by the app: contract later.
- **Operations modules** (`20261217061829_operations_modules.sql`, 18 Dec 2026, expand-only; pgTAP 017): table
  `maintenance_tasks` (planned work on an asset: inspection, service, cleaning, repair; planned → scheduled →
  in progress → done or cancelled), justified because `incidents` are detected faults and `maintenance_history` is a view
  of closed incidents. `_can_manage_site` (Super administrator, water company or committee administrators, site
  administrator, operator, committee member; never county oversight), `maintenance_save` (assignment notifies the
  technician through `_notify('maintenance_assigned')`, EN + SW templates), `maintenance_set_status` (the assigned
  technician or a manager), `maintenance_board` (tasks, incident repairs and assignable technicians; no names for county
  oversight), `asset_save` (recent code, audited; `is_surveyed` only when the person says the point was measured).
  Realtime adds `maintenance_tasks`. Demonstration schedule on simulated sites only.
- **Asset geography** (`20261217055748_asset_geography.sql`, 18 Dec 2026, expand-only; pgTAP 016): `assets` gain
  `latitude`, `longitude` (paired), `route` ([[lat, lng], …] for pipelines) and `is_surveyed` (default false; nothing
  is shown as surveyed unless true). Sensors, map labels, the intake point and the simulated leak stretch live in
  `assets.details` (no new table). Demonstration layout on simulated sites only; `assets` added to Realtime.
- **Views (8):** `device_health`, `device_uptime_24h`, `incident_timeline`, `kpi_summary`, `latest_readings`,
  `maintenance_history`, `meter_status`, `site_status`. New read needs are met with views first.
- **OTP hardening** (`20261215003929_auth_otp_hardening.sql`, 15 Dec 2026): trigger `on_auth_user_phone_verified`
  copies a phone verified by Supabase Auth to `profiles.phone_e164` (never moves a number another profile holds);
  `_recent_otp_sign_in()` (JWT `amr`, 15 minutes) guards `admin_set_member_role`, `admin_update_profile` and
  `switch_my_role` (`reauth_required`). `switch_my_role` is no longer called by the app; revoke it in a follow-up
  migration once this version is live (expand → contract). pgTAP 005.
- **Security hardening** (`20261214230806_security_hardening.sql`, 14 Dec 2026):
  - the phone number and demo flag come only from server-side account data (`raw_app_meta_data`), never sign-up input;
  - `sms_simulate_reply` acts only when the incident's own site is simulated and the caller is a member there;
  - devices are rate-limited per call (30 per minute, columns `devices.rate_window_*`), duplicates included;
  - `incident_verify_recovery` locks the incident row;
  - `audit_log` is append-only by trigger (actor anonymisation and explicit retention runs excepted);
  - new functions get no execute grant by default (`alter default privileges`); each migration grants explicitly.
  - Kept on purpose: a lower `seq` is still accepted, because buffered offline readings arrive out of order and exact
    replays are already ignored as duplicates.
- **Alert SMS through Africa's Talking** (`20261216185636_sms_africas_talking.sql`, 16 Dec 2026, expand-only):
  - `sms_messages` + `provider_message_id`, `claimed_at`, `attempts` (no new table);
  - `sms_claim_outbound`, `sms_record_send`, `sms_delivery_report` (service role only): queued alerts (real sites, and real people on demonstration sites since 17 Dec) from the
    last 24 hours are claimed once (`skip locked`), sent, retried up to 3 times, and become **Delivered** only on Africa's
    Talking's "Success" delivery report; all audited;
  - `pg_net` + pg_cron job `aquasentinel-sms-dispatch` (every minute, only while alerts wait) calls
    `/api/sms/dispatch`; the delivery report arrives at `/api/sms/delivery?token=…`. Local `seed.sql` unschedules it.
  - Server routes use `SUPABASE_SECRET_KEY` (server-only) only for these functions. pgTAP 006.
- **Edge Functions:** none (`supabase/functions` does not exist). Time-based checks use `pg_cron`.
- **Realtime:** publication `supabase_realtime` covers `incidents`, `sms_messages`, `audit_log`, `readings`, `profiles` (16 Dec), `notifications`, `community_contacts`, `notification_templates`, `control_requests`, `incident_evidence` (17 Dec), `assets`, `maintenance_tasks`, `customers`, `meters`, `meter_readings`, `tariffs`, `bills`, `payments`, `alert_rules` (18 Dec)
  (`supabase/migrations/20261113100100_workflow.sql`) and `site_members` (platform admin migration). The client subscribes per site in
  `src/lib/data/site-data.tsx` and refetches in place; a 60 s poll is only a safety net.

## 6. Build roadmap (one screen per PR; owner picks one of ~3 screenshot options first)
1. ~~Operator Home~~: done, 18 Nov 2026 (Option A).
2. **Alert / incident detail** (next).
3. Technician jobs.
4. Site readings.
5. Committee reports.
6. Admin and user management: People console v1 done (18 Nov); Add user done (16 Dec); full user management (Users: edit, invite, suspend, inactive, reactivate, safe delete) done (16 Dec).
7. Administrator sidebar with Coming soon pages: done (16 Dec).
8. Unified two-way notifications under Communications: done (17 Dec); live SMS, replies and push await the owner's settings.
9. Unified administration (17 Dec): **PR 1 foundation done** (four categories, organisations, database isolation,
   category sidebar, one dashboard, View as); **PR 2 administrator dashboards done** (mockup perspectives, map); PR 3 incident
   management (pipeline leak, map, control requests): **PR 3 done** (#74).
10. Presentation completion (18 Dec, owner's brief "complete every sidebar section"): leak map (#75); Water systems,
   Infrastructure, Maintenance (#76); Customers, Smart meters, Billing & payments (#77); Reports, Security & audit, Settings (#79). Every sidebar module is live.

## 7. Open owner actions
- **Notifications go-live (17 Dec):** in Vercel set `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (pair given in
  chat, never in the repo), the live Africa's Talking username and API key, `AFRICASTALKING_SHORTCODE`, and
  `SMS_LIVE_APPROVED=true` when approved; Redeploy. In Africa's Talking set the incoming-messages callback
  `https://ifsl.vercel.app/api/sms/inbound?token=<SMS_CALLBACK_TOKEN>` and the delivery-report URL on the live app. Then
  send an announcement to your own number, reply, and turn on phone notifications from the bell.
- **Sign-in go-live (15 Dec):** the Supabase dashboard settings in `docs/ENVIRONMENTS.md` (sign-ups off, Phone +
  Gmail SMTP (done, email codes verified 16 Dec), 5-minute codes, rate limits, Magic Link template). SMS (sandbox first): the Africa's
  Talking Sandbox API key, the Vercel variables, the Supabase Send SMS hook and the delivery-report URL, step by step in
  `docs/ENVIRONMENTS.md` → "Where to paste each value"; clear the Twilio fields in Supabase and delete or rotate the
  Twilio Auth Token (it was shared in chat). Test codes and an alert in the Africa's Talking simulator. Live SMS to real
  phones only after the owner approves (`SMS_LIVE_APPROVED=true`, live app with balance).
- Supabase Auth: **invite the owner's own email** (Authentication → Users → Invite user); the account becomes platform admin automatically; paste the Magic Link template; connect SMTP (e.g. Resend) and name the provider
  so it is added to the Privacy Notice and `DATA_PROTECTION_POLICY.md`. SMS provider later for mobile codes.
- Rotate the Supabase DB password and secret key exposed earlier.
- Create and monitor `info@aquasentinel.com`.
- Retention is applied manually; an automated job is due before the pilot.

## 7a. Full-platform audit (14 Dec 2026, read-only)
Target vision: the whole water journey (source → pumping → storage → distribution → metering → consumption → billing →
payment → maintenance), plus multi-organisation support. Audit findings:
- **Verified:** public site; sign-in; roles and People console; site-level RLS; rules and offline detection; incident
  acknowledge/assign/close; CI/CD.
- **Simulated:** water-flow demo; SMS (rows only, "sent"); sensor readings (virtual unit).
- **Partial:** IoT ingestion (replay gaps, no device docs); infrastructure register; record-work and verify-recovery
  screens (parked); leak detection; workspaces; reports.
- **Missing:** smart meters, customers, consumption, tariffs, billing, water balance, abnormal consumption, mapping,
  multi-organisation, AI, spare parts.
- **Blocked:** M-Pesa (Daraja keys, paybill); mobile sign-in and real SMS (provider).
- **Security fixed (14 Dec, security hardening PR):** signup phone no longer trusted; `sms_simulate_reply` site check;
  per-call ingestion rate limit; append-only audit log; default function privileges. The exposed secrets still need
  rotating (owner). Still open (low): unsalted owner-email hash. The client-side route guard was fixed on 15 Dec
  (server session check).
- **Proposed order:**
  1. security;
  2. dead-code elimination;
  3. incident detail;
  4. metering core;
  5. tariffs and billing;
  6. payments (sandbox);
  7. workspaces;
  8. public site;
  9. organisations (if needed);
  10. credential go-live.
- **Before billing/payments, owner decisions needed:** the scope extension to PROJECT_RULES §1/§5, tariff, customer
  channel, organisations now or later, paybill owner and SMS provider.

## 8. Changelog (newest first; add one row per merged PR)
| Date | PR | Change |
|---|---|---|
| 18 Dec 2026 | #93 | Scenario controls in real time (owner's brief): screens reload the moment a change arrives; simulated controller confirms in 2–7 s; measured locally on six role accounts open together (faults 0.6–1.4 s, restorations 0.3–0.8 s, tank full 0.2–0.4 s); migration `controller_quick_confirm`; unit tests for the scheduler (199 unit tests). |
| 18 Dec 2026 | #92 | Incidents close automatically after a verified recovery (existing recovered ones closed too) and a returning fault opens a new incident; every active fault circled at its place on every map (pump, intake, solar array, tank, leak), cleared on close; Realtime overload during simulated faults fixed (one reading per batch, catch-up reload, lighter fast-forward). Migrations `auto_close_on_recovery`, `light_fast_forward`; pgTAP updated (402 assertions in 25 files); unit test for the fault circles; verified locally in the browser on four screens. |
| 18 Dec 2026 | #91 | Solar failure and a low river raise incidents (owner's request): two demonstration rules, intake level reading, scenarios `solar_fault` and `source_low` from the simulation page, Source stage "Too low" on the dashboard; migrations `source_level_metric`, `solar_river_incidents` + pgTAP 025 (12); unit tests; verified locally in the browser (incidents open and recover; committee and administrator notified). |
| 18 Dec 2026 | #90 | The simulation page drives the demonstration system for signed-in committee members and administrators (owner's request): pump ON/OFF shows on every dashboard live, a pump fault or leak opens a real incident and notifies administrators (the owner too), owner/operator and committee; clearing it records the recovery. Migration `simulation_dashboard_link` + pgTAP 024 (10); unit tests for the press → scenario mapping; verified locally in the browser (admin and committee). No new personal data. |
| 18 Dec 2026 | #89 | Owner's request "change Stella to Farmer for me": migration `owner_farmer_role_assignment` gives one existing account (matched by the SHA-256 hash of its email, no address in the repository) the Farmer role where it is a non-administrator member; audited `member_role_changed` (system), idempotent, data only. |
| 18 Dec 2026 | #88 | Farmer role and farmer dashboard to the owner's mockup: Farmer in Users (role select and filter), Customers → App access gives it; farmer page with greeting, five live tiles, schematic and map, alerts and updates, today's water, Quick actions (pump stop/start requests confirmed by the controller, PDF report), collapsible trend, records, bill, messages and infrastructure health; farmer sidebar of section links; previews of farmer members and customers. Migrations `farmer_role`, `farmer_role_access` + pgTAP 023 (17); unit tests for the farmer sidebar and a report without a customer record; Privacy v2.6 and data protection policy v2.6. |
| 18 Dec 2026 | #87 | Invitations by SMS and email (owner's request): both channels on Add user and Resend invitation, each outcome reported in the message and audited with its channel (migration `invitation_channels`: `admin_record_invitation(user, outcome, channel)`, the two-argument version kept for the deployed app; pgTAP 008 +3); provider transport errors in plain words; Privacy v2.5 and data protection policy v2.5. |
| 18 Dec 2026 | #86 | Farmer accounts and role-based views (owner's request): scope menu with counties, water companies, committees, farmers/customers and water systems (read-only View as, audited for organisations); customer sign-in (Customers → App access, route `/api/admin/customers/:id/access`), farmer dashboard **Your water** with a PDF report (built in the browser, no new dependency); automatic full-tank pump stop and low-tank restart on demonstration sites, confirmed by the simulated controller, then app + SMS + push to the farmer (EN + SW); a leak's protective stop joins a waiting full-tank stop; pump faults circled on the map; Stop/Start pump requests on the incident page and the system dashboards; repair recorded alerts administrators and owner/operator; "Simulate tank full" demo control. Migration `farmer_access` (no new table) + pgTAP 022 (17); unit tests for the report and the farmer sidebar; Privacy v2.4 and data protection policy v2.4 (customer app access). |
| 18 Dec 2026 | #85 | Manual meter readings are checked (owner's choice, option 1): an unusually high reading shows "This reading means … used since the last reading. This meter normally uses about … a day. Please check the reading." and can be saved only with "I have checked, this reading is correct" and a reason (audited). Migration `meter_reading_check` + pgTAP 021; verified in the browser at 1440 and 360 px. |
| 17 Dec 2026 | #84 | Sign-in page rebuilt to the owner's mockup (River Athi full screen, centred card, Phone/Email tabs, Continue, secure-access box, benefits, place, wave), EN + SW wording; sign-in behaviour unchanged; smoke test heading updated. |
| 18 Dec 2026 | #83 | IFSL judging readiness (owner's brief: the official rubric, six criteria, target 60/60): `IFSL_JUDGING_READINESS.md` maps each criterion to evidence, verified vs simulated, gaps, test results and the demonstration path. Gaps closed: Reports gains **Water conservation and response** (evidence-based estimates from recorded readings and controller confirmations, with formulas on screen and in the CSV) and a weekly consumption trend; smart meters can now report from field hardware through `ingest_meter_readings` (verified over HTTP). Migration `impact_measures` + pgTAP 020; unit tests for the trend. No new page or table. |
| 18 Dec 2026 | #82 | Fix (owner's report): signing in again in the same tab, for example by email and then with a different number, no longer hangs. Next.js kept the previous sign-in page alive, so it reopened on the old "Verify" step with the button still spinning, and the cached app then sent the new session back to sign-in. The sign-in form now starts fresh each time it is shown, the app re-checks the session when shown again, and a code check that has not answered in 15 s is reported. Measured locally: code to dashboard 0.06–0.27 s in five sign-in sequences (before: stuck). No database change. |
| 18 Dec 2026 | #81 | The "Infrastructure layout is illustrative, not surveyed." line under every map is removed (owner's request), and migration `demo_location_source` trims the same words from the demonstration site's recorded location source (now "OpenStreetMap: Ngomano (Kalawa/Kako ward, Makueni County)"); the unused map `note` option and layout flag go with it. |
| 18 Dec 2026 | #80 | Owner decisions recorded: green means okay (green confirm actions such as "Mark as resolved" are approved); the map is used as it is and the location question is closed. Docs only. |
| 18 Dec 2026 | #79 | Reports & analytics, Security & audit and Settings live; every sidebar module is now built, so the Coming soon page and marker are removed. Reports: supplied vs metered chart, non-revenue water (labelled illustrative on the demonstration site), consumption by zone, incident response, collections, CSV export (formula-safe). Security & audit (platform admin): security figures, identity drift, audit log with filters and CSV. Settings: tariff, alert thresholds (audited, live), notifications, Trust & legal. Activity rows name billing, meter and asset events. The Customer preview shows a demonstration customer's meter, bill and receipts (simulated sites only). Fix: the "Water consumed today" tile rendered itself when a water system had no meters (since #77), crashing that dashboard; it now shows "Not set up yet", and a unit test blocks self-rendering components. Migration `reports_settings` + pgTAP 019; unit tests for the CSV export. |
| 18 Dec 2026 | #78 | Release fix: production deploys upload one archive (`vercel deploy --archive=tgz`) because Vercel's free plan refused the #77 deploy after 5,000 file uploads in a day; the #77 database migration had already applied (backward compatible). No product change. |
| 18 Dec 2026 | #77 | Customers, Smart meters and Billing & payments live (owner's brief and choices: KSh 100/m³, simulated M-Pesa with receipts): customer register with search, filters, add/edit (recent code, audited) and SMS consent; meters with today's use, 7-day average, "Higher than usual" and a 14-day chart; tariff, idempotent monthly bills (button and automatic on the 1st), simulated M-Pesa (demonstration only) and cash payments, printable receipts, bill and receipt SMS to consenting customers; county oversight sees none of it (database, plus a plain message); dashboard tiles now show customers, meters, consumption and collections; migration `metering_billing` + pgTAP 018; Privacy v2.3, data protection policy v2.3, PROJECT_RULES scope extension. |
| 18 Dec 2026 | #76 | Water systems, Infrastructure and Maintenance live (owner's brief): systems in scope on the map and list with links to their dashboard, infrastructure and maintenance; asset register with condition, location (surveyed, illustrative or not recorded), open alert and next job, add/edit (recent code, audited); maintenance board with planned work (plan, assign with notification, start, complete, cancel), repairs from incidents and history; county oversight read-only without names; `useLive` refresh key; migration `operations_modules` + pgTAP 017 (12). |
| 18 Dec 2026 | #75 | Pipeline leak on the map (owner's screenshot): one infrastructure map for the dashboards and the incident page (icon pins, labels, green pipeline, red affected stretch, leak pin, geofence, place and coordinates, scale, layer filter, key), live return to normal after verified restoration; migration `asset_geography` (illustrative demonstration layout around the OpenStreetMap Ngomano point) + pgTAP 016; unit tests for the layout. |
| 17 Dec 2026 | #74 | Intelligent incident management (owner's mockup, Option A): Alerts & incidents live (`/alerts` list, one reusable incident page `/alerts/<reference>`); suspected pipeline leak detection (inlet vs outlet flow), protective pump stop **requests** confirmed by a local controller (labelled simulated controller on the demo site; none on real sites), app and SMS (`STOP PUMP` + `YES`) requests with safety checks, private evidence photos, estimated water loss, stage timeline; links from dashboards, Operator Home, activity and the bell; `/incidents` redirects; parked incident routes removed; migrations `incident_metrics`, `incidents_v2` + pgTAP 015 (25); unit tests; PROJECT_RULES §5 exception; Privacy v2.2 and data protection policy v2.1 (incident photos). |
| 17 Dec 2026 | #72 | Administrator dashboards (owner's mockups as perspectives of one dashboard): Super console, County oversight, Water company, Water committee, System overview and site Dashboard; migration `dashboards` (`dashboard_summary`, recorded site locations, no new table) + pgTAP 014 (21 assertions); reusable Leaflet map (Esri satellite / OpenStreetMap) and shared dashboard sections; period in the URL; deterministic insights; "Not set up yet" for measures without data; Operator Home's next-action card reused; Privacy/Cookies v2.1 and data protection policy v2.0 (map tile providers); unit tests. |
| 17 Dec 2026 | #71 | Instant SMS and push (trigger + pg_net, minute job as retry net), delivery stage times (`dispatched_at`, `sent_at`), concise role-specific EN + SW templates without reply instructions, replies on the incident timeline, optional shared-shortcode keyword (`AFRICASTALKING_KEYWORD`); migration `instant_sms_dispatch`, pgTAP 013, unit tests. |
| 17 Dec 2026 | #70 | Fault recurrence (owner's report: three pump faults on the "recovered" AS-0019 notified nobody): a fault that returns before the incident is closed reopens the same incident (still one per rule), is audited `recurred` and alerts again (administrators, owner/operator, committee, assigned technician); every recovery is announced again. Each recurrence/recovery has its own dedupe key (its sequence number). Migration `fault_recurrence_alerts`; pgTAP 012. |
| 17 Dec 2026 | #69 | Unified administration foundation: four administrator categories; migration `organisations` (3 tables, isolation policies, audited View as and management RPCs, simulated demo county and committee) + pgTAP 011 (24 assertions); one dynamic dashboard (scope overview or Operator Home for a focused system); scope chip; category sidebar (`visibleModule`); View as with organisations, audited start/exit; Organisations page; unit tests for the resolver, the sidebar and one dashboard route; doctrine, PROJECT_RULES scope note. |
| 17 Dec 2026 | #68 | Invitations: Africa's Talking's own refusal status (e.g. `UserInBlacklist`) is kept in the audit log (`invitation_failed`, outcome `sms_failed: <status>`) and the server log (never the number); Add user reports the account and the invitation separately ("… added successfully. SMS invitation failed: <plain reason>. You can resend the invitation from Users."); Resend invitation shows the same plain reason. No database change. |
| 17 Dec 2026 | #67 | Alert routing by role (owner's choices): administrators and owner/operator on every incident change by app, SMS and push; technicians when assigned; committee on opened and flow restored; new "acknowledged" follow-up; messages with site, status and next action. Real SMS for real people on the demonstration site (demo accounts and contacts recorded only). Migration `alert_routing_real_sms`; pgTAP 010 updated. |
| 17 Dec 2026 | #66 | Unified two-way notifications: engine `_notify` with templates (EN + SW), recipients by role, deduplication and honest statuses; Communications live (Inbox, Sent messages, Announcements with community contacts, Delivery history with retry, Message templates); bell for every user with acknowledge/reply and phone notifications (web push); Africa's Talking incoming-message route; migration `notifications` + pgTAP 010; architecture rule and unit tests; Privacy v2.0; old Messages sheet removed. |
| 16 Dec 2026 | #65 | Administrator sidebar (owner's mockup): module registry, four groups, Coming soon pages for 11 unfinished modules (one reusable component, no fake data), Trust & legal under Settings, collapsible laptop sidebar, phone menu; Users moved to `/users` with a permanent redirect from `/console`; old nav and incident sub-nav removed; unit tests for the registry and routes. |
| 16 Dec 2026 | #64 | Identity consistency: the Supabase Auth display name now mirrors the AquaSentinel name on every edit and delete (Admin API, verified both sides; retry repairs a partial failure); automatic drift repair when Users opens; accounts on no site shown as "No site access" with Add to site; migration `identity_consistency` + pgTAP 009; permanent database consistency rules in the engineering doctrine. |
| 16 Dec 2026 | #63 | **Users** (user management, owner's mockup): add with invitation, view/edit, role, resend invitation, suspend, make inactive, reactivate, safe soft delete; search, status/role filters, sort, pages; access blocked in the database and by a Supabase Auth ban, open sessions signed out live; self and last-administrator guards; migration `user_management` + pgTAP 008; 12 unit tests; Privacy v1.9 (account status, full number for the administrator, invitation SMS). |
| 16 Dec 2026 | #62 | People console **Add user** side panel (owner's choice): Name, Email (optional), Tel, Role; server route `/api/admin/people` (secret key creates the account; rolled back if the membership fails); migration `admin_add_people` + pgTAP 007; Privacy v1.8 (the administrator may add your number); 7 unit tests. |
| 16 Dec 2026 | #61 | Footer fix: the wave sat 1 px above the footer, showing a thin white line (present in the original design too); it now sits flush. `DESIGN_SYSTEM.md` footer spec updated to the restored design. |
| 16 Dec 2026 | #60 | Footer restored exactly to its design before PR #54 (owner's request): wave, Explore + Legal columns, original description, place name in the bottom strip. |
| 16 Dec 2026 | #59 | All SMS through Africa's Talking, sandbox first: one shared sender (`src/lib/sms/africas-talking.ts`, sandbox endpoint for username `sandbox`, live gate `SMS_LIVE_APPROVED`) for sign-in codes and alerts; alert dispatch `/api/sms/dispatch` (pg_cron + pg_net, claim/lock/retry) and delivery reports `/api/sms/delivery` (token, "Delivered" only on provider confirmation); migration `sms_africas_talking` (3 columns, 3 service-role functions, pgTAP 006); local Twilio placeholder replaced by the Send SMS hook; Privacy v1.7 and data protection policy name Africa's Talking for alerts too; where-to-paste guide in `docs/ENVIRONMENTS.md`. |
| 16 Dec 2026 | #58 | SMS sign-in codes through Africa's Talking: Supabase Send SMS hook route `/api/auth/send-sms` (Standard Webhooks signature check, 5-minute replay window, bilingual message, success only on Africa's Talking "Success"), server-only config in `src/lib/env.ts`, 11 unit tests; verified locally end to end with a real Supabase signature. Privacy v1.6 and data protection policy name Africa's Talking (Kenya) instead of Twilio. |
| 16 Dec 2026 | #57 | Fix: sign-in could loop between `/sign-in` and `/dashboard` when the browser held stale sign-in data from an earlier session (found live by the owner; Incognito worked). The server (`src/proxy.ts`) is now the only place that redirects signed-in people; the sign-in page clears stale browser sign-in data, and the app shell sends a lost session to `/sign-in?ended=1`, which the server shows instead of bouncing back. |
| 16 Dec 2026 | #56 | Sign out at the bottom of the laptop sidebar (owner's request); every sign-out returns to `/sign-in` instead of the homepage. |
| 15 Dec 2026 | #55 | Passwordless OTP sign-in by SMS (Twilio) and email (Gmail SMTP) to the owner's mockups, EN + SW; server-side session check (`src/proxy.ts`); verified-phone sync and 15-minute recent-code check for admin changes (migration `auth_otp_hardening`, pgTAP 005); Switch Workspace preview replaces "View as"; add mobile number; Privacy v1.5 and data protection policy (Twilio, Google). |
| 14 Dec 2026 | #54 | Homepage: "One connected platform" (Option D3 engineering drawing with selectable stages and honest statuses) under the River Athi hero. Removed the problem section, principles band, pilot strip, hero and footer waves, and the duplicate hero video/`h1`. Footer: honest description, one Explore list, policies in the bottom strip. Search entry for the section. Unit tests for the content's honesty. |
| 14 Dec 2026 | #53 | Search field keeps the site's standard 3 px focus outline (ALL_SYSTEMS §7 visible focus; found in the gap sweep). |
| 14 Dec 2026 | #52 | Public header refinement (owner's mockup): Home + Who We Are, working site search (static pages/sections index with suggestions, unit-tested), 76 px white bar, phone = logo + search icon + menu. Section anchors derived from `Block` titles. Unused app `search-box.tsx` removed (replaced, not duplicated). Checked 12 public pages at 320/360/390/768/1024/1440 with no overflow. |
| 14 Dec 2026 | #51 | Security hardening migration + pgTAP 004 (13 assertions): server-set phone only, simulated-site check on demo SMS replies, per-call device rate limit, append-only audit log, recovery row lock, no default function grants. Data protection policy §4 updated. |
| 14 Dec 2026 | #50 | `ALL_SYSTEMS.md` added and referenced from `CLAUDE.md`, `AGENTS.md` and `AGENT_RULES.md`; doctrine fit (§2a). Engineering doctrine added and referenced from `CLAUDE.md`; `PRODUCT_DOCTRINE.md` §5 now links to it; full-platform audit summary (§7a); stale pitch date fixed. |
| 12 Dec 2026 | #49 | "The monitoring unit's parts" photo grid under the simulation on `/demo/water-flow` (8 credited free-licence photos). |
| 26 Nov 2026 | #45 | Full-width River Athi video hero; "The Problem" labels; Demo PPT in the footer; deck component and images removed. |
| 19 Nov 2026 | #43 | Sync resilience: if the leading screen goes silent (closed abruptly but still listed), another screen takes over within about 3 s and replays unconfirmed presses; two leaders settle on the earlier one. |
| 19 Nov 2026 | #42 | Fix: button presses made in the first second, before a screen has joined the shared simulation, are now queued and applied, not lost. |
| 19 Nov 2026 | #41 | Photo digital twin; technician and community demo pages; live cross-device sync (Realtime broadcast, leader election), unit tests. |
| 18 Nov 2026 | #40 | Live water-flow simulation (`/demo/water-flow`) with engine unit tests; homepage "Explore Live Simulation" link. |
| 18 Nov 2026 | #39 | Trust & legal simplified (Option A): summary rows, full text on tap, only "Email us". Removed the toolbar, chips, Print, At a glance, contents list, copy-link buttons and related cards; unused content removed. |
| 18 Nov 2026 | #38 | Dark-mode colour swap removed: laptop and phone show the same light theme (policy pages were turning dark on laptops in dark mode). |
| 18 Nov 2026 | #37 | Demo PPT page `/demoppt` with tap-to-load PowerPoint viewer; homepage link and phone menu item. Cookies/Privacy v1.4. |
| 18 Nov 2026 | #36 | Platform admin: owner account with every role, "View as" role switch, People console. Privacy Notice v1.3 and data protection policy updated. |
| 18 Nov 2026 | #35 | Sign-in page: intro and product story removed (Option A: logo, card, legal links). PRD §4a "one journey, no duplication". |
| 18 Nov 2026 | #34 | Operator Home (Option A) replaces the welcome placeholder. "Report a problem" stays on Home instead of opening a parked page. Old Home components parked. |
| 18 Nov 2026 | #33 | Added `docs/PRD.md` and portable `docs/AGENT_RULES.md`; `CLAUDE.md` loads both before every task. |
| 18 Nov 2026 | #32 | Old app screens parked; email OTP sign-in; welcome placeholder. |
| 16 Nov 2026 | #31 | Live screenshot tool and rule. |
| 16 Nov 2026 | #30 | Design-lock rule. |
| 16 Nov 2026 | #29 | Homepage 3D swipe deck; text never overlaps imagery. |
| 16 Nov 2026 | #28 | Mobile: four destinations moved into the menu. |
| 16 Nov 2026 | #27 | Homepage gateway; dedicated public pages. |
| 16 Nov 2026 | #26 | Homepage to the approved brief. |
| 16 Nov 2026 | #25 | Public website at `/`; sign-in moved to `/sign-in`. |
| 16 Nov 2026 | #22–#24 | Trust & legal centre (EN + SW), inside the app shell when signed in. |
| 13–14 Nov 2026 | #18–#21 | Logo kit, water background, Home rebuild, clean workspace. |
