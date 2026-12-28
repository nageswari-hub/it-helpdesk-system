(function (global) {
  function getStore() {
    if (!global.HelpdeskStore) {
      throw new Error("HelpdeskStore is not loaded.");
    }
    return global.HelpdeskStore;
  }

  function runAsync(fn) {
    return new Promise((resolve, reject) => {
      try {
        resolve(fn(getStore()));
      } catch (err) {
        reject(err);
      }
    });
  }

  const AdminService = {
    getSnapshot() {
      return runAsync(store => store.load());
    },

    addUser(user, actor = "System Admin") {
      return runAsync(store =>
        store.patch(d => {
          d.users.push({ ...user, active: user.active !== false });
          store.addAudit(d, actor, `Created ${user.role} account for ${user.name}`);
        })
      );
    },

    updateUser(userId, updates, actor = "System Admin") {
      return runAsync(store =>
        store.patch(d => {
          const user = d.users.find(u => u.id === userId);
          if (!user) return;
          Object.assign(user, updates);
          store.addAudit(d, actor, `Updated profile for ${user.name} (${user.email})`);
        })
      );
    },

    setUserRole(userId, role, actor = "System Admin") {
      return runAsync(store =>
        store.patch(d => {
          const user = d.users.find(u => u.id === userId);
          if (!user) return;
          user.role = role;
          store.addAudit(d, actor, `Changed ${user.name}'s role to ${role}`);
        })
      );
    },

    toggleUserActive(userId, actor = "System Admin") {
      return runAsync(store =>
        store.patch(d => {
          const user = d.users.find(u => u.id === userId);
          if (!user) return;
          user.active = !user.active;
          store.addAudit(d, actor, `${user.active ? "Enabled" : "Disabled"} user ${user.name}`);
        })
      );
    },

    addCategory(name, actor = "System Admin") {
      return runAsync(store =>
        store.patch(d => {
          if (!d.categories.includes(name)) {
            d.categories.push(name);
            store.addAudit(d, actor, `Added ticket category "${name}"`);
          }
        })
      );
    },

    renameCategory(index, nextName, actor = "System Admin") {
      return runAsync(store =>
        store.patch(d => {
          const oldName = d.categories[index];
          if (!oldName || oldName === nextName) return;
          d.categories[index] = nextName;
          let ticketCount = 0;
          let kbCount = 0;
          (d.tickets || []).forEach(t => {
            if (t.category === oldName) {
              t.category = nextName;
              ticketCount += 1;
            }
          });
          (d.kbArticles || []).forEach(kb => {
            if (kb.category === oldName) {
              kb.category = nextName;
              kbCount += 1;
            }
          });
          if (d.routingRules && Object.prototype.hasOwnProperty.call(d.routingRules, oldName)) {
            d.routingRules[nextName] = d.routingRules[oldName];
            delete d.routingRules[oldName];
          }
          store.addAudit(d, actor, `Renamed category "${oldName}" to "${nextName}" (updated ${ticketCount} tickets, ${kbCount} KB articles)`);
        })
      );
    },

    removeCategory(index, actor = "System Admin") {
      return runAsync(store =>
        store.patch(d => {
          const [removed] = d.categories.splice(index, 1);
          if (removed) store.addAudit(d, actor, `Removed ticket category "${removed}"`);
        })
      );
    },

    updateSlaPolicies(policies, actor = "System Admin") {
      return runAsync(store =>
        store.patch(d => {
          d.slaPolicies = policies;
          store.addAudit(d, actor, "Updated SLA target response and resolution hours");
        })
      );
    },

    updateSettings(partialSettings, auditMessage, actor = "System Admin") {
      return runAsync(store =>
        store.patch(d => {
          d.settings = { ...(d.settings || {}), ...partialSettings };
          if (auditMessage) store.addAudit(d, actor, auditMessage);
        })
      );
    },

    logAudit(action, actor = "System Admin") {
      return runAsync(store =>
        store.patch(d => store.addAudit(d, actor, action))
      );
    }
  };

  global.AdminService = AdminService;
})(window);
