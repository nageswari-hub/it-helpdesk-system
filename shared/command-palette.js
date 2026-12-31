(function (global) {
  const RECENT_KEY = "helpdesk_cmd_recent_v1";
  let backdrop = null;
  let inputEl = null;
  let listEl = null;
  let activeIndex = 0;
  let renderedItems = [];
  function loadRecent() {
    try {
      const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
    } catch {
      return [];
    }
  }
  function saveRecent(label) {
    if (!label) return;
    const next = [label, ...loadRecent().filter(x => x !== label)].slice(0, 5);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      return;
    }
  }
  function fuzzyScore(text, query) {
    if (!query) return 1;
    const hay = String(text || "").toLowerCase();
    const q = query.toLowerCase();
    if (hay === q) return 100;
    if (hay.startsWith(q)) return 80;
    if (hay.includes(q)) return 55;
    let hi = 0;
    let matched = 0;
    for (let qi = 0; qi < q.length; qi += 1) {
      const found = hay.indexOf(q[qi], hi);
      if (found === -1) return 0;
      hi = found + 1;
      matched += 1;
    }
    return matched ? 20 : 0;
  }
  function collectActions() {
    const actions = [];
    document.querySelectorAll("#portalSidebar [data-sidebar-idx]").forEach(btn => {
      const label = (btn.textContent || "").trim();
      actions.push({
        group: "Dashboard Features",
        label,
        meta: "Jump / Run",
        run: () => btn.click()
      });
    });
    if (global.HelpdeskTheme) {
      actions.push({
        group: "Utilities",
        label: "Cycle Color Theme (Light / Dark / Auto)",
        meta: "Appearance",
        run: () => global.HelpdeskTheme.cycleTheme()
      });
    }
    if (global.HelpdeskReports) {
      actions.push({
        group: "Utilities",
        label: "Open Executive Summary Report",
        meta: "Print / PDF",
        run: () => global.HelpdeskReports.openExecutiveSummary()
      });
      actions.push({
        group: "Utilities",
        label: "Run System Data Integrity Check",
        meta: "Diagnostics",
        run: () => global.HelpdeskReports.showIntegrityReportModal()
      });
      actions.push({
        group: "Utilities",
        label: "Export Full System JSON Snapshot",
        meta: "Download",
        run: () => global.HelpdeskReports.exportFullJson()
      });
    }
    actions.push({
      group: "Navigation",
      label: "Go to Portal Login Home",
      meta: "Sign Out / Switch",
      run: () => {
        const isRoot = (document.body.getAttribute("data-dashboard") || "") === "home";
        window.location.href = isRoot ? "index.html" : "../index.html";
      }
    });
    return actions;
  }
  function collectDataItems() {
    if (!global.HelpdeskStore) return [];
    const data = global.HelpdeskStore.load();
    const isHome = (document.body.getAttribute("data-dashboard") || "") === "home";
    const items = [];
    (data.tickets || []).forEach(ticket => {
      items.push({
        group: "Tickets",
        label: `${ticket.id} — ${ticket.title}`,
        meta: `${ticket.priority} • ${ticket.status}`,
        run: () => {
          if (location.pathname.includes("employee-dashboard")) {
            window.location.href = `index.html?ticket=${encodeURIComponent(ticket.id)}`;
            return;
          }
          const manageBtn = document.querySelector(`[data-work="${ticket.id}"]`);
          if (manageBtn) {
            manageBtn.click();
            return;
          }
          const row = document.querySelector(`[data-ticket-id="${ticket.id}"]`);
          if (row) {
            row.scrollIntoView({ behavior: "smooth", block: "center" });
            row.focus();
            return;
          }
          const target = isHome ? "agent-dashboard/index.html" : "../agent-dashboard/index.html";
          window.location.href = target;
        }
      });
    });
    (data.kbArticles || []).forEach(article => {
      items.push({
        group: "Knowledge Base",
        label: article.title,
        meta: article.category,
        run: () => {
          const box = document.getElementById("kbList") || document.getElementById("kbForm");
          if (box) {
            box.scrollIntoView({ behavior: "smooth", block: "start" });
          } else {
            window.alert(`${article.title}\n\n${article.solution}`);
          }
        }
      });
    });
    return items;
  }
  function renderResults(query) {
    if (!listEl) return;
    const all = [...collectActions(), ...collectDataItems()];
    const q = String(query || "").trim();
    const scored = all
      .map(item => ({ item, score: fuzzyScore(`${item.label} ${item.meta} ${item.group}`, q) }))
      .filter(entry => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 24)
      .map(entry => entry.item);
    renderedItems = scored;
    activeIndex = 0;
    if (!scored.length) {
      listEl.innerHTML = `<div class="cmd-palette-empty">No matches for "${global.HelpdeskStore ? global.HelpdeskStore.escapeHtml(q) : q}".</div>`;
      return;
    }
    const grouped = new Map();
    scored.forEach((item, idx) => {
      if (!grouped.has(item.group)) grouped.set(item.group, []);
      grouped.get(item.group).push({ item, idx });
    });
    const escape = global.HelpdeskStore ? global.HelpdeskStore.escapeHtml : (s => String(s));
    let html = "";
    if (!q) {
      const recents = loadRecent();
      if (recents.length) {
        html += `<div class="cmd-palette-group">Recent</div>`;
        html += recents.map(r => `<div class="cmd-palette-item-meta" style="padding:0.2rem 0.75rem;">• ${escape(r)}</div>`).join("");
      }
    }
    grouped.forEach((entries, group) => {
      html += `<div class="cmd-palette-group">${escape(group)}</div>`;
      entries.forEach(({ item, idx }) => {
        html += `
          <button type="button" class="cmd-palette-item${idx === activeIndex ? " active" : ""}" data-cmd-idx="${idx}" role="option" aria-selected="${idx === activeIndex}">
            <span>${escape(item.label)}</span>
            <span class="cmd-palette-item-meta">${escape(item.meta || "")}</span>
          </button>`;
      });
    });
    listEl.innerHTML = html;
    listEl.querySelectorAll("[data-cmd-idx]").forEach(btn => {
      btn.addEventListener("click", () => executeItem(Number(btn.dataset.cmdIdx)));
      btn.addEventListener("mouseenter", () => setActive(Number(btn.dataset.cmdIdx)));
    });
  }
  function setActive(index) {
    if (!renderedItems.length || !listEl) return;
    activeIndex = (index + renderedItems.length) % renderedItems.length;
    listEl.querySelectorAll("[data-cmd-idx]").forEach(btn => {
      const isMatch = Number(btn.dataset.cmdIdx) === activeIndex;
      btn.classList.toggle("active", isMatch);
      btn.setAttribute("aria-selected", String(isMatch));
      if (isMatch) btn.scrollIntoView({ block: "nearest" });
    });
  }
  function executeItem(idx) {
    const item = renderedItems[idx];
    if (!item) return;
    saveRecent(item.label);
    close();
    item.run();
  }
  function ensureDom() {
    if (backdrop) return;
    backdrop = document.createElement("div");
    backdrop.id = "commandPaletteBackdrop";
    backdrop.className = "cmd-palette-backdrop";
    backdrop.innerHTML = `
      <div class="cmd-palette-dialog" role="dialog" aria-modal="true" aria-label="Global Command Palette">
        <div class="cmd-palette-input-row">
          <span>🔎</span>
          <input type="text" id="commandPaletteInput" placeholder="Search tickets, KB articles, or dashboard actions..." aria-label="Command search" />
          <span class="cmd-palette-kbd">ESC</span>
        </div>
        <div class="cmd-palette-list" id="commandPaletteList" role="listbox"></div>
        <div class="cmd-palette-footer">
          <span>↑↓ Navigate • Enter Run</span>
          <span>Ctrl+K / ⌘K</span>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);
    inputEl = document.getElementById("commandPaletteInput");
    listEl = document.getElementById("commandPaletteList");
    backdrop.addEventListener("click", e => {
      if (e.target === backdrop) close();
    });
    inputEl.addEventListener("input", e => renderResults(e.target.value));
    inputEl.addEventListener("keydown", e => {
      if (e.key === "ArrowDown") { e.preventDefault(); setActive(activeIndex + 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setActive(activeIndex - 1); }
      else if (e.key === "Enter") { e.preventDefault(); executeItem(activeIndex); }
      else if (e.key === "Escape") { e.preventDefault(); close(); }
    });
  }
  function open() {
    ensureDom();
    inputEl.value = "";
    renderResults("");
    backdrop.classList.add("open");
    setTimeout(() => inputEl.focus(), 10);
  }
  function close() {
    if (backdrop) backdrop.classList.remove("open");
  }
  document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (backdrop && backdrop.classList.contains("open")) close();
      else open();
    } else if (e.key === "Escape" && backdrop && backdrop.classList.contains("open")) {
      close();
    }
  });
  global.HelpdeskCommandPalette = { open, close, fuzzyScore };
})(window);
