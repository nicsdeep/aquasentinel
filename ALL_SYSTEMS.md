# ALL SYSTEMS
## Universal Design & Interaction Constitution
Version 1.1 | Mandatory baseline for new and existing systems

## 1. Mandatory instructions to every development agent
Before designing, coding, modifying or deploying anything, read this constitution and the project's approved requirements and brand system.

- Existing system: check whether the following standards are already implemented. Identify gaps, conflicts, affected components, risks and proposed corrections with evidence. Preserve working functionality. Obtain approval before broad remediation.
- New system: adopt these standards from the beginning. Establish shared tokens, components, navigation and accessibility foundations before building features.
- Future work: apply these standards to every feature, screen and workflow. Do not silently override approved decisions, introduce duplicate patterns or regress existing functionality.
- Where a rule conflicts with law, security, accessibility, platform requirements or approved project requirements, report the conflict and seek an explicit resolution. Do not blindly apply a visual rule at the expense of correctness.
- MUST means mandatory; SHOULD means preferred unless a documented reason justifies an exception. Future capability standards do not authorize building features prematurely or purchasing services.
- Keep this file in the repository root; reference it in AGENTS.md, CLAUDE.md and other agent instructions. Version changes and record approvals. Audit compliance in pull requests.

## 2. Core philosophy
Respect the user's time. One screen, one primary purpose. Show information when relevant, not merely because it exists. Prefer clarity, consistency, speed, accessibility and trust over decoration. Reduce unnecessary clicks, scrolling, typing and repeated decisions. Do not hide essential costs, risks, permissions or irreversible consequences. Build for real users, not screenshots.

## 3. Brand and design tokens
- The approved original logo and brand guidelines are the source of truth for brand identity. Never redraw or recolour the logo without approval; use approved monochrome variants where appropriate.
- Derive and validate primary, secondary and accent colours from the brand; use accessible neutral and semantic colours independently when necessary. Do not invent brand hex values.
- Centralize semantic tokens for background, surface, elevated surface, text, muted text, border, focus, primary, on-primary, success, warning, error, information and disabled states. Support light/dark themes only where required; test both when supported.
- Prefer subtle neutral or brand-tinted backgrounds and clean content surfaces. Pure white is not mandatory. Avoid arbitrary gradients, glass effects, excessive shadows and generic AI aesthetics.
- Use a consistent type family, hierarchy and numeric formatting. Suggested web defaults: 14–16px body, 12–14px supporting text, 20–32px headings; adapt to accessibility and platform conventions. Use tabular numerals for financial and comparative data.
- Use a 4px spacing scale (4, 8, 12, 16, 24, 32, 48), consistent radii and restrained borders. Do not force uniform heights where content needs to wrap.

## 4. Universal icon registry
Prefer Lucide outline icons wherever supported; use equivalent native icons where required. Verify exports against the installed library version. Centralize semantic mappings, not scattered icon choices. Standard sizes: 16px inline, 20px actions, 24px navigation, 28–32px feature icons; consistent 1.75–2px stroke. Icon-only controls require accessible names and helpful tooltips where appropriate. Never use emojis as ordinary UI controls. Official service logos may use their approved brand assets.

| Purpose | Preferred Lucide icon |
|---|---|
| Back / Previous | ChevronLeft |
| Next / Forward | ChevronRight |
| Expand / Collapse | ChevronDown / ChevronUp |
| First / Last page | ChevronsLeft / ChevronsRight |
| External link | ExternalLink |
| Directional movement / transfer | ArrowLeft / ArrowRight / ArrowLeftRight |
| Close / Dismiss | X |
| Menu / More actions | Menu / Ellipsis |
| Sidebar collapse / expand | PanelLeftClose / PanelLeftOpen |
| Search / Filters / Sort | Search / SlidersHorizontal / ArrowUpDown |
| Add / Reduce quantity | Plus / Minus |
| Edit / Save / Delete | Pencil / Save / Trash2 |
| Copy / Duplicate | Copy |
| Undo / Redo | Undo2 / Redo2 |
| Upload / Download / Print | Upload / Download / Printer |
| Attach / Link | Paperclip / Link |
| Show / Hide | Eye / EyeOff |
| Maximize / Minimize | Maximize2 / Minimize2 |
| Share | Share2 |
| Refresh / Sync | RefreshCw |
| Home / Dashboard | House / LayoutDashboard |
| Account / Users / Roles | UserRound / Users / UserCog |
| Settings / Sign out | Settings / LogOut |
| Notifications / History | Bell / History |
| Calendar / Time | CalendarDays / Clock |
| Location / Map | MapPin / Map |
| Help / Support | CircleHelp / Headset |
| Email / Phone / Chat | Mail / Phone / MessageCircle |
| Send / Voice / Camera | Send / Mic / Camera |
| Success / Selected | CircleCheck / Check |
| Warning / Error / Information | TriangleAlert / CircleAlert / Info |
| Processing / Pending | LoaderCircle / Clock |
| Security / Locked / Unlocked | ShieldCheck / Lock / LockOpen |
| Online / Offline | Wifi / WifiOff |
| AI assistance / Ask AI | Sparkles |
| AI analysis / Intelligence | BrainCircuit |
| AI agents / Automation | Bot / Workflow |
| AI generation / Suggestions | WandSparkles / Lightbulb |
| Visual search / Scan | ScanSearch / ScanBarcode |
| AI feedback | ThumbsUp / ThumbsDown |
| Analytics / Reports / Trends | ChartNoAxesCombined / ChartColumn / TrendingUp |
| Database / Integrations / API | Database / Plug / Code2 |
| Audit / Activity / Logs | ClipboardList / Activity / FileText |
| Files / Folders | File / Folder |
| Inventory / Warehouse | Boxes / Warehouse |
| Orders / Delivery / Tracking | Package / Truck / MapPin |
| Cart / Wishlist / Saved | ShoppingCart / Heart / Bookmark |
| Payments / Revenue / Receipts | CreditCard / Wallet / ReceiptText |
| Discounts / Coupons / Ratings | Tag / TicketPercent / Star |
| Returns / Repeat purchase | RotateCcw |
| Categories / Variants / Compare | LayoutGrid / Layers / GitCompare |
| Rewards / Warranty | Gift / ShieldCheck |
| Documents / Approval | FileText / ClipboardCheck |
| Tasks / Projects | ListTodo / FolderKanban |
| Expand details / Open record | ChevronRight |

Use chevrons for sequential navigation, not long-stem arrows. Reserve arrows for actual direction, transfer, sorting or movement. Do not expose copy, share, maximize or refresh controls unless they serve an approved task. A refresh icon is not a substitute for reactive synchronization. Use standard status text alongside icons; never rely on colour alone.

## 5. Navigation and modular workflows
- Establish clear information architecture and stable routes. Use pages for substantial tasks, drawers for contextual work, tabs for related views, inline controls for small edits and dialogs for essential decisions.
- Back returns to the actual previous context; browser Back works naturally. Preserve filters, search, pagination, selection, scroll and unsaved inputs where safe. Support deep links with authorization.
- Multi-step workflows show current progress, one focused step, Back and Next, and validation before advancing. Completed steps remain editable when safe. Do not render all steps as one long form.
- Use progressive disclosure: compact summaries, expandable history and dedicated detail views. Avoid repeated headings, redundant cards and unnecessary breadcrumbs on small screens.
- Use sticky navigation or actions only when helpful; respect keyboard, safe areas and content visibility. Never trap users in a workflow.

## 6. Components and interaction
- One primary action per task area; secondary actions use quieter styling; tertiary actions use text; destructive actions are explicit and visually distinct. Disabled controls explain why when needed.
- Buttons use concise action verbs, consistent heights and alignment; minimum 44x44 CSS px touch targets preferred. No icon-only ambiguous critical actions.
- Forms: visible labels, required/optional indicators, sensible defaults, autocomplete, appropriate keyboard/input types, paste support, inline validation, and clear correction guidance. Validate on appropriate interaction and submission; avoid premature errors. Focus is not an error state. Server validates independently.
- Checkboxes for independent choices; radio buttons for mutually exclusive options; switches for immediate binary settings; selects or searchable comboboxes for long lists. No preselected optional marketing consent.
- Tables: search, filters, sort, pagination, column alignment, meaningful empty states, stable row actions, accessible headers. Use server-side queries for large datasets. Mobile uses responsive columns or detail cards; contained table scrolling only when necessary.
- Cards: consistent hierarchy, concise content, purposeful imagery, no nested-card clutter. Lists and rows often work better than cards.
- Notifications: concise, actionable, accessible; use inline errors for fields, persistent messages for critical failures, transient toasts for noncritical feedback. Avoid repeated success dialogs.
- Loading: skeletons matching final layout, localized progress, no layout jumps; distinguish loading, empty, no results, error, offline and restricted states. Offer retry where useful.
- Motion: subtle 150–250ms transitions where appropriate; honor reduced motion. No decorative animation that delays tasks.

## 7. Responsive and accessible design
Design for small Android and iPhone screens, tablets, laptops, desktops and zoomed layouts. Test 320, 360, 390, 768, 1024 and 1440 CSS px as representative widths, not fixed device assumptions. No horizontal page overflow, clipped prices, hidden actions or floating controls covering content. Use fluid layouts, wrapping, min-width:0 and responsive images. Respect safe areas and virtual keyboards. Target WCAG 2.2 AA: keyboard access, visible focus, semantic landmarks, accessible names, screen-reader announcements, appropriate contrast (normally 4.5:1 text, 3:1 large text and relevant controls), zoom/reflow and reduced motion. Do not disable browser zoom. Test real devices and assistive technology where feasible.

## 8. Instant updates and state integrity
Users must not be responsible for synchronization. Update affected components automatically without full-page reloads or unnecessary Update buttons. Use safe optimistic updates with rollback, targeted cache invalidation and authorized realtime subscriptions where justified. Reconcile on reconnect and relevant focus changes; handle stale events, races, duplicate requests, concurrent edits and failures. Preserve user context. Database/server remains authoritative. Never optimistically confirm payment, inventory allocation, approval or other consequential transactions. Explicit confirmation remains required where appropriate. Avoid excessive polling, duplicate subscriptions and unnecessary infrastructure. Show pending, confirmed and failed states honestly.

## 9. Admin and operational workspaces
Use a consistent sidebar, compact top bar, contextual actions and responsive navigation. Dashboards prioritize actionable KPIs, exceptions and relevant time ranges; no decorative metrics. Support drill-down from summaries to filtered records, clear back navigation, saved filters where justified, bulk actions with previews and permission checks, and exports that respect filters and authorization. Keep audit history, actor, timestamp and reason for sensitive changes. Use role-based access and least privilege; never rely on hiding buttons for security. Show data freshness and timezone where relevant. Do not expose secrets or unnecessary personal data. Destructive operations require clear confirmation; support undo or recovery when feasible.

## 10. Charts and data visualization
Choose chart types by question: line for trends, bar for comparisons, stacked bar for composition, table for precise values, scatter for relationships. Avoid unnecessary pie charts, 3D effects and misleading scales. Label units, periods, currencies, axes and sources; distinguish zero from missing data. Use accessible palettes and non-colour cues. Provide tooltips, meaningful empty states and accessible data alternatives. Use verified data, consistent date filters and server-calculated metrics. Never fabricate dashboard values or present demo data as live.

## 11. AI and automation
Use Sparkles as the default customer-facing AI icon, BrainCircuit for analysis, Bot for agents, Workflow for automation. AI surfaces inherit project branding; no mandatory purple gradients or glowing effects. Clearly label AI-generated content, distinguish suggestions from facts, show sources and uncertainty when relevant, and provide feedback and correction. Ground recommendations in authorized data. Do not fabricate prices, stock, records, citations or actions. Use explicit confirmation for consequential actions; show what will change, scope, permissions and outcome. Agents must respect least privilege, auditability, cancellation, retry and human escalation. Protect against prompt injection and unauthorized data disclosure. Do not send sensitive data to unapproved models. Document cost and latency implications before enabling services.

## 12. Security, privacy and reliability
Enforce authorization on the server and database; use RLS where supported, tenant isolation, validated inputs, secure sessions and least privilege. Protect secrets, rate-limit abuse, redact sensitive logs, and avoid exposing private identifiers in public links. Use idempotency and transactions for consequential writes. Maintain backups, recovery and migration plans. Separate test and production data and integrations. Never store raw payment card numbers or security codes; use approved payment providers. Respect consent, retention and deletion obligations. Use secure file uploads, validation and access-controlled downloads. Security and accessibility override cosmetic convenience.

## 13. Domain-specific modules (only where applicable)
- Commerce: compact product discovery, accurate inventory, genuine discounts, separate contact/delivery/payment/review steps, actual shipping and applicable taxes, provider-confirmed payments, compact tracking, independent branded receipts and relevant post-purchase actions. Do not guess rates, dates or availability.
- Finance: authoritative ledgers, currency precision, reconciliation, approval controls, immutable transaction history and clear correction workflows.
- Healthcare and other regulated domains: privacy, role restrictions, audit trails, applicable compliance and human review; never assume a generic workflow satisfies legal requirements.
- Booking and scheduling: timezone-aware dates, availability verification, conflict prevention, clear cancellation terms and confirmation.
- Inventory and field operations: validated quantities, barcode scanning where useful, offline state and safe reconciliation; never silently lose or duplicate records.
- Documents and communications: reusable branded templates, print-specific layouts, accessible exports, delivery consent and accurate delivery status. Keep downloadable artifacts independent of page chrome.
- Geographic and contact data: country-specific formatting, address autocomplete and verification where supported; distinguish valid format from existence, reachability and ownership. Never falsely claim verification.

## 13A. World-class product cards and product discovery (commerce systems)
- MUST use reusable product cards driven by authoritative catalog and variant data. Never publish empty, placeholder, demo or misleading product cards. Missing imagery must be resolved before publication or handled with an approved honest fallback.
- Use a consistent image aspect ratio, real product photography, restrained neutral studio backgrounds and accurate product proportions. Preserve image quality; use responsive optimized images and avoid stretching, cropping essential details or decorative overlays.
- Establish a clear hierarchy: product image, concise product name, relevant variant or specification, genuine rating when available, current price, and one primary action. Show secondary actions such as wishlist only when useful. No customer-facing copy, share or maximize controls on cards unless explicitly approved.
- Align price and action areas across grid rows without truncating essential information. Use responsive grids based on available width, not device names alone; avoid horizontal page overflow. Provide accessible touch targets and keyboard focus. On small screens simplify metadata rather than shrinking text excessively.
- Display current price prominently, with a smaller muted struck-through genuine previous price and optional compact discount badge. Calculate savings from the actual applicable variant price; never invent discounts, ratings, scarcity or stock. Show price ranges honestly when variants differ.
- Use clear Add to cart or Choose options actions according to variant requirements. Prevent purchase of unavailable variants; show useful restock options when supported. Update cart count, stock and prices automatically, with safe failure recovery.
- Use search autocomplete, relevant filters, sorting, pagination or accessible load-more, and preserve filter and scroll context when returning from a product. Do not load entire large catalogs at once. Avoid excessive badges, borders, shadows, descriptions and repeated buttons.

## 13B. Product detail pages (commerce systems)
- One primary purpose: help the customer confidently choose and purchase the correct product. Desktop: balanced image gallery and purchase panel; mobile: image gallery followed by essential purchase information in a single column. Use a compact sticky purchase action only if it does not obscure content or navigation.
- Above the fold prioritize product name, genuine ratings if available, current price and genuine savings, variant selection, availability, and primary purchase action. Show shipping estimates and applicable costs when verified; never fabricate them. Use concise delivery and return summaries linked to approved policies.
- Provide accessible image gallery with thumbnails or swipe, optional zoom only when useful and approved, and variant-specific imagery. Avoid unsolicited autoplay, decorative animations and unnecessary controls.
- Use selectable variant chips or swatches with text labels, selected and unavailable states, and accessible quantity controls. Changing variants must update price, imagery, stock, SKU-related information and delivery eligibility without a reload. Never silently substitute a variant.
- Use progressive disclosure for specifications, description, compatibility, dimensions, materials, usage, warranty, delivery, returns and verified reviews. Show only relevant sections; never display empty headings or invented content. Use tabs or accordions consistently, with deep links where useful.
- Offer compatible accessories, related products and recently viewed items below primary purchase content when relevant; avoid intrusive upsells and misleading recommendations. Clearly disclose optional extras and never preselect paid additions.
- Preserve product selection and navigation context on Back. Use canonical product URLs, meaningful page titles, accessible image alternatives and accurate structured product data where applicable. Do not expose private inventory or supplier data.
- Admin product management must reuse catalog validation, support variants, images, pricing, inventory and publication status, and provide preview before publishing. Audit changes and ensure customer-facing data reflects authorized updates automatically. Keep historical order prices immutable.
- Release gate: test long names, missing images, multiple variants, genuine discounts, no reviews, out-of-stock items, slow networks, mobile widths, keyboard navigation, price changes and cart/checkout consistency. Provide visual mockups for approval before significant redesigns.

## 14. Content, policies and localization
Use plain language, consistent terminology and short actionable messages. Avoid internal jargon, test labels and unnecessary technical references in customer interfaces. Use correct locale, currency, number/date formats, timezone, units and language. Support RTL where required; mirror directional navigation appropriately. Keep policies readable and aligned with approved business rules, legal requirements and actual system behavior. Centralize promises such as fees, deadlines and eligibility; do not invent them. Use transparent consent and no dark patterns.

## 15. Architecture and performance
Reuse shared components, tokens, validation, business rules and existing architecture. Separate presentation, domain logic and data access. Prefer authoritative views or queries over redundant tables where appropriate. Avoid unnecessary dependencies, duplicate endpoints and premature abstraction. Use pagination, lazy loading, optimized images, bounded requests and measured performance budgets. Handle offline, slow networks and errors gracefully. Maintain observability without collecting unnecessary personal data. Document integration contracts, ownership and failure modes.

## 16. Verification and release gate
Before implementation, provide gap report with evidence, severity, proposed fix, affected areas, dependencies and risks. For significant visual changes, provide mockups for approval. Before release, verify functional and visual regression tests, mobile and desktop layouts, keyboard/accessibility, permissions, data integrity, loading/error/empty states, concurrent updates, reconnects, browser navigation and production/test separation. Test relevant end-to-end workflows with representative data. Report what was actually tested, what failed and what remains unverified. Do not claim deployment or success without evidence. Update documentation and commit through approved repository workflow. No unrelated changes.

## 17. Permanent acceptance checklist
- [ ] Original branding and approved project requirements preserved.
- [ ] Shared tokens, components and icon mappings reused.
- [ ] One primary purpose per screen; no unnecessary clutter or repeated data.
- [ ] Navigation, focus, validation and responsive behavior verified.
- [ ] Automatic updates and authoritative state verified.
- [ ] Permissions, privacy, accessibility and failure handling verified.
- [ ] No fabricated data, misleading statuses or unapproved integrations.
- [ ] Policies and actual behavior agree where applicable.
- [ ] Regression tests and evidence recorded; exceptions explicitly approved.

**Final rule:** Build once where possible, reuse consistently, improve deliberately, and never regress approved functionality. The user should experience a coherent system, not a collection of disconnected features.
