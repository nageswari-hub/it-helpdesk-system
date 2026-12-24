# Employee Self-Service Portal (`employee-dashboard/`)

Module allowing employees to raise technical support tickets, browse self-help Knowledge Base articles, track resolution progress, reply to agents, reopen issues, and submit CSAT ratings.

## Files
- `index.html` — Portal markup, ticket table, KB panel, Raise Ticket modal, and Ticket Details modal.
- `app.js` — UI state, validation, pagination, notifications, shortcuts, XSS sanitization, and deep-linking.
- `styles.css` — Isolated module styles (category pills, mobile card view, 4-step stepper, print rules, toasts).
- `service.js` — Async `EmployeeService` adapter wrapping `HelpdeskStore` for future REST API migration (`API_BASE`).
- `tests.js` — Standalone Node unit and end-to-end flow tests.

## Shared Data Contract
Reads and writes via frozen `window.HelpdeskStore` (`../shared/store.js`):
- `load()`, `createTicket()`, `updateTicket()`, `addComment()`, and `patch()` (for attachments, KB helpful counts, and CSAT feedback).
- Dashboard-scoped `localStorage` keys: `employee_ticket_draft_<userId>`, `employee_kb_votes_v1`, and `employee_last_seen_v1`.

## Key Features
- **Ticket Creation:** Min/max length validation, live character counters, dynamic SLA target preview, live KB suggestions while typing, auto-saved drafts, and PNG/JPG/TXT/LOG attachments (≤ 300 KB).
- **Ticket Tracking:** Search (debounced 150 ms), status filter, sortable columns, pagination (10 / 25 / 50), 4-step progress stepper, unread agent-reply badges, and header notification bell (`🔔`).
- **Resolution & Feedback:** Reopen resolved tickets, 1–5★ CSAT rating with optional comment, one-click **Clone / Follow-Up**, JSON export, and print view.
- **Safety & Access:** `safeHtml()` + `safeImageDataUrl()` sanitization, disabled-account guard, ARIA roles/live announcements, and URL deep-linking (`?ticket=TKT-XXXX`).

## Keyboard Shortcuts
- `/` — Focus ticket search input
- `n` — Open Raise New Ticket modal
- `Esc` — Close open modal or notification dropdown

## Verification
```powershell
node --check employee-dashboard/app.js
node --check employee-dashboard/service.js
node employee-dashboard/tests.js
```
