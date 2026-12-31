(function (global) {
  const Store = global.HelpdeskStore;
  const API_BASE = "";

  async function requestOrStore(apiPath, options, storeFn) {
    if (API_BASE) {
      const res = await fetch(`${API_BASE}${apiPath}`, {
        headers: { "Content-Type": "application/json" },
        ...options
      });
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      return res.json();
    }
    return storeFn();
  }

  global.EmployeeService = {
    getState: () => requestOrStore("/api/state", { method: "GET" }, () => Store.load()),
    createTicket: payload => requestOrStore("/api/tickets", { method: "POST", body: JSON.stringify(payload) }, () => Store.createTicket(payload)),
    updateTicket: (id, updates, actor) => requestOrStore(`/api/tickets/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ ...updates, actor }) }, () => Store.updateTicket(id, updates, actor)),
    addComment: (id, comment) => requestOrStore(`/api/tickets/${id}/comments`, { method: "POST", body: JSON.stringify(comment) }, () => Store.addComment(id, comment)),
    patch: (mutatorFn, actor, auditAction) => Promise.resolve(Store.patch(mutatorFn, actor, auditAction))
  };
})(window);
