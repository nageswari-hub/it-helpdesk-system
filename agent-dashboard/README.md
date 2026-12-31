# Support Agent Operations Dashboard (`agent-dashboard/`)

Exclusive workspace for **Member 2** of the IT Helpdesk & Ticket Management System. All dashboard changes stay isolated inside `agent-dashboard/` and synchronize through `window.HelpdeskStore` (with optional REST API sync via `AgentService`).

## Files
- `index.html` — Queue tabs, multi-facet filters, presets, pagination, Table/Kanban views, Work Ticket modal, Canned Response Manager modal, Resolution Summary modal, and Keyboard Shortcuts cheat-sheet.
- `app.js` — Triage logic, priority+oldest SLA sorting, batched DocumentFragment rendering, debounced search (150ms), drag-and-drop Kanban, internal-note guard, attachment previews, duplicate linking, audit timeline tab, and cross-tab Critical/Unassigned alert toasts.
- `styles.css` — Isolated module styling (Kanban, reading mode, internal/public reply separation, attachment previews, toasts, responsive split-screen layout).
- `service.js` — Async `window.AgentService` REST API wrapper with automatic fallback to `HelpdeskStore`.
- `tests.js` — Standalone unit and integration test suite (Node + browser `window.runAgentTests()`).

## Triage Playbook (PR #28)
1. **Queue Tabs:** Use `All Active`, `Assigned to Me`, `Unassigned`, and `Resolved` tabs with live badge counters.
2. **Priority Sorting:** Tickets sort automatically by severity (`Critical` → `High` → `Medium` → `Low`), then oldest creation time first.
3. **Presets:** One-click pills for **My Criticals** and **Stale >24h**.
4. **Availability:** Toggle `Online` / `Busy` / `Away` in the header bar (saved to the agent's user record).
5. **Claim Guard:** Claiming re-checks `assignedToId` before assigning so two agents cannot silently overwrite each other.
6. **Internal Notes vs. Public Replies:** Use the explicit segmented mode toggle. Internal notes lock into an amber-bordered warning state and require confirmation before posting.
7. **Resolving Tickets:** Marking a ticket `Resolved` prompts for a root-cause / resolution summary and auto-assigns the current agent if the ticket was unassigned.
8. **Snippets & KB:** Manage shared team templates (`data.cannedResponses`) and browser-local personal snippets (`agent_personal_snippets_v1`) via the **Snippets** button, or insert verified KB solutions directly inside the reply box.

## Keyboard Shortcuts
- `/` — Focus search input
- `ArrowUp` / `ArrowDown` — Navigate queue rows
- `Enter` — Open focused ticket
- `c` — Claim focused / active unassigned ticket
- `r` — Open ticket (if needed) and focus reply box
- `e` — Expand / manage focused ticket
- `?` — Toggle shortcuts cheat-sheet
- `Esc` — Clear focused search or close active modal

## Verification
```powershell
node --check agent-dashboard/app.js
node --check agent-dashboard/service.js
node agent-dashboard/tests.js
```

## v1.0 Release Checklist (PR #30)
- [x] **Milestone 1 (PRs #01–#06):** Live tab badges, multi-facet filters, priority+oldest sorting, real-time SLA countdown badges, quick Claim/Start/Resolve row actions, assignee lock indicator.
- [x] **Milestone 2 (PRs #07–#12):** Kanban board toggle, HTML5 drag-and-drop transitions, custom canned response manager (team + personal), KB article insertion, bulk selection & Claim/Status/Assign bar, duplicate ticket linking & merge note.
- [x] **Milestone 3 (PRs #13–#18):** Employee attachment preview (image/log), resolution summary modal, agent availability toggle, cross-tab Critical/Unassigned alert toast, async `service.js` wrapper, claim conflict guard.
- [x] **Milestone 4 (PRs #19–#24):** Strict internal-note vs public-reply separation guard, technician hotkeys (`c`, `r`, `e`, `?`, `Esc`, `/`), modal focus trap & ARIA semantics, auto-assign on resolve, pagination + saved filter presets, ticket audit timeline tab.
- [x] **Milestone 5 (PRs #25–#30):** Unit & integration tests (`tests.js`), debounced search & DocumentFragment batched rendering, triage playbook README, split-screen responsive CSS pass, v1.0 release checklist.

### High-Volume Stress Test Note
To verify 100+ tickets in DevTools console:
```js
HelpdeskStore.patch(d => {
  for (let i = 0; i < 120; i++) {
    d.tickets.push({
      id: `TKT-9${String(i).padStart(3, "0")}`,
      title: `Stress test ticket #${i}`,
      description: "Generated for pagination & rendering check.",
      category: d.categories[i % d.categories.length],
      priority: ["Critical", "High", "Medium", "Low"][i % 4],
      status: ["Open", "In Progress", "Waiting on User", "Resolved"][i % 4],
      createdById: "u1", createdByName: "Aarav Sharma",
      assignedToId: null, assignedToName: "Unassigned",
      createdAt: new Date(Date.now() - i * 1800000).toISOString(),
      updatedAt: new Date(Date.now() - i * 1800000).toISOString(),
      resolvedAt: null, rating: null, comments: []
    });
  }
});
```
