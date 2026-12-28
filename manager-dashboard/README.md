# IT Manager & SLA Analytics Dashboard (`manager-dashboard/`)

Exclusive workspace for **Member 3** of the IT Helpdesk & Ticket Management System.

## KPI Definitions & SLA Formulas (PR #28)

- **SLA Compliance %:** `Math.round(((total - breached) / total) * 100)` (displays `0%` when `total === 0`).
  - A ticket is **Breached** if it is not `Resolved` / `Closed` and `(now - createdAt) > slaPolicies[priority].resolutionHours`.
  - A ticket is **At Risk** if remaining time to breach is `> 0` and `<= 2 hours`.
- **First Response Time (FRT):** Average hours from `ticket.createdAt` to the earliest **public** (non-internal) reply where `role !== "Employee"`. Displays `N/A` if no replied tickets exist.
- **Mean Time to Resolve (MTTR):** Average hours from `ticket.createdAt` to `ticket.resolvedAt` across resolved tickets. Displays `N/A` if none are resolved.
- **CSAT Rating:** Arithmetic mean of numeric `ticket.rating` values (1–5 scale). Displays `N/A` when unrated.
- **Period-over-Period Delta:** `Math.round(((current - previous) / Math.abs(previous)) * 100)` shown when `Today`, `Last 7 Days`, or `Last 30 Days` is selected.
- **Aging Unassigned Spotlight:** Unassigned open tickets whose age exceeds `slaPolicies[priority].responseHours`.

## Running Tests
```bash
node manager-dashboard/tests.js
```
Or in browser DevTools on `manager-dashboard/index.html`:
```js
window.runManagerTests();
```

## v1.0 Release Checklist & Stakeholder Sign-Off (PR #30)

- [x] **Milestone 1 (PRs #01–#06):** Time-window selector, stacked status progress bar, inline SVG daily trend chart, FRT KPI, SLA Alert Banner, Department breakdown.
- [x] **Milestone 2 (PRs #07–#12):** Expanded Agent Performance Scorecard, configurable High Load threshold, Auto-Balance Unassigned, Escalation reason modal & audit log, interactive drill-down modal, Aging unassigned spotlight.
- [x] **Milestone 3 (PRs #13–#18):** Enhanced CSV export (SLA, Resolution Hours, CSAT), Print / PDF executive summary (`@media print`), JSON analytics snapshot, Live Wallboard / TV Mode, async REST service wrapper (`service.js`), auto-refresh interval (`Off`/`15s`/`60s`).
- [x] **Milestone 4 (PRs #19–#24):** Safe division-by-zero guards, CSV formula-injection neutralization, color-blind-safe patterns & ARIA labels, URL query filter persistence, inactive/historical agent accuracy, period-over-period KPI deltas.
- [x] **Milestone 5 (PRs #25–#30):** Unit & integration tests (`tests.js`), single-pass `O(N)` aggregation, KPI/SLA documentation, responsive & print stylesheet QA, v1.0 release checklist.

### Tag Release
```bash
git tag -a v1.0.0-manager-dashboard -m "Release v1.0: IT Manager & SLA Analytics Dashboard (PRs 01-30)"
git push origin v1.0.0-manager-dashboard
```
