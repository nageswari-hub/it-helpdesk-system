# System Admin & Configuration Console (`admin-dashboard/`)

Exclusive workspace for **Member 4** of the IT Helpdesk & Ticket Management System. All features modify only files inside `admin-dashboard/` and persist shared data via the frozen `HelpdeskStore` API (`localStorage` key `it_helpdesk_system_v1`).

## File Structure

- `index.html` — Console markup, modals (Edit User, Bulk CSV Import, Two-Step Reset Confirmation), and ARIA links.
- `styles.css` — Admin-specific styles, toasts, unsaved badges, diagnostics grid, pagination controls, and responsive media queries (`<= 1024px`, `<= 768px`).
- `service.js` — Async `window.AdminService` adapter wrapping user, category, SLA, settings, and audit mutations.
- `app.js` — UI rendering, validation, XSS sanitization, pagination, backup/restore, audit retention, and diagnostics.
- `tests.js` — Unit & integration test suite (runnable in Node or browser).

## Operations Guide (PR #28)

### SLA Tuning Rules
1. Every priority (`Critical`, `High`, `Medium`, `Low`) must have `responseHours >= 1` and `resolutionHours >= 1`.
2. Within each priority: `responseHours <= resolutionHours`.
3. Across priorities: `Critical <= High <= Medium <= Low` for both response and resolution targets.
4. SLA mode supports **Business Hours** (configurable working days + start/end times) and **24/7 Continuous**, persisted in `data.settings`.

### Role Governance & Last-Admin Protection
- Roles: `Employee`, `Support Agent`, `IT Manager`, `System Admin`.
- Support Agents can be assigned to support groups (`L1 Desk`, `Network`, `Hardware`, `Security`) and mapped as default assignees in Category-to-Agent Auto-Routing rules.
- System blocks disabling or downgrading the **last active System Admin** via inline dropdowns, Disable buttons, and the Edit User modal.
- Disabling an agent with open assigned tickets triggers an explicit warning prompt.

### JSON Backup & Restore Format
Export downloads `helpdesk-backup-YYYY-MM-DD.json`. Restoring validates:
- Root value is a JSON object.
- Required arrays: `users` (non-empty), `categories` (non-empty), `tickets`, `auditLogs`.
- Required object: `slaPolicies` with numeric `responseHours` and `resolutionHours` for all 4 priorities.
- Optional arrays (if present): `kbArticles`, `cannedResponses`.

### Audit Log Retention & Compliance Export
- Retention policy (`data.settings.auditRetention`): `50`, `200`, or `500` records.
- Use **Prune Now** to trim older entries immediately.
- Filter by actor or keyword and click **Export CSV** for RFC-4180 escaped compliance downloads.

### Running Tests
```bash
node admin-dashboard/tests.js
```
Or in the browser DevTools console on `admin-dashboard/index.html`:
```js
window.runAdminTests();
```

## v1.0 Release Checklist & Governance Audit Sign-Off (PR #30)

- [x] **Milestone 1 (PRs #01–#06):** Search/Role filter, Edit user modal & duplicate-email check, active-ticket disable warning, Role Permissions Matrix, Support Group tags, Bulk CSV import.
- [x] **Milestone 2 (PRs #07–#12):** Category rename cascade, Auto-routing rules table, SLA policy validation, Business Hours vs. 24/7 SLA mode, Knowledge Base CRUD, Global Canned Responses.
- [x] **Milestone 3 (PRs #13–#18):** Filterable Audit Trail & CSV export, JSON Backup & Restore with schema check, Ticket ID prefix & sequence config, Notification Webhook & Email settings, Async `service.js` adapter, Save toasts & unsaved-changes guard.
- [x] **Milestone 4 (PRs #19–#24):** Last active System Admin guard, Input validation & XSS sanitization, Two-step Reset All Demo Data modal, Accessible error summaries & ARIA attributes, Audit log retention & manual prune, System health & `localStorage` diagnostics card.
- [x] **Milestone 5 (PRs #25–#30):** Unit & integration tests (`tests.js`), Paginated User Directory & Audit Log, Operations & backup/restore docs, Responsive laptop/tablet CSS QA, v1.0 release checklist & sign-off.
- [x] **Zero-Merge-Conflict Check:** Zero modifications outside `admin-dashboard/`.
- [x] **Audit Logging Coverage:** Every user, role, category, routing, SLA, settings, KB, canned response, backup restore, and retention mutation records an entry via `HelpdeskStore.addAudit()`.

### Tag Release
```bash
git tag -a v1.0.0-admin-console -m "Release v1.0: System Admin & Configuration Console (PRs 01-30)"
git push origin v1.0.0-admin-console
```
