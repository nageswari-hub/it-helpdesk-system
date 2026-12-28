function createDefaultData() {
  const now = Date.now();
  return {
    users: [
      { id: "u1", name: "Aarav Sharma", email: "aarav@company.com", role: "Employee", department: "Finance", supportGroup: null, active: true },
      { id: "u2", name: "Priya Nair", email: "priya@company.com", role: "Employee", department: "Marketing", supportGroup: null, active: true },
      { id: "u3", name: "Rohan Verma", email: "rohan@company.com", role: "Support Agent", department: "IT Support", supportGroup: "L1 Desk", active: true },
      { id: "u4", name: "Sneha Patel", email: "sneha@company.com", role: "Support Agent", department: "Network & Infra", supportGroup: "Network", active: true },
      { id: "u5", name: "Vikram Rao", email: "vikram@company.com", role: "IT Manager", department: "IT Operations", supportGroup: null, active: true },
      { id: "u6", name: "Ananya Iyer", email: "ananya@company.com", role: "System Admin", department: "IT Security", supportGroup: "Security", active: true }
    ],
    categories: [
      "Hardware",
      "Software",
      "Network / VPN",
      "Access & Passwords",
      "Email & Collaboration"
    ],
    slaPolicies: {
      Critical: { responseHours: 1, resolutionHours: 4 },
      High: { responseHours: 2, resolutionHours: 8 },
      Medium: { responseHours: 4, resolutionHours: 24 },
      Low: { responseHours: 8, resolutionHours: 48 }
    },
    kbArticles: [
      {
        id: "kb1",
        title: "How to reset your VPN connection",
        category: "Network / VPN",
        solution: "Disconnect Cisco AnyConnect, clear cached credentials, and sign in again with MFA.",
        helpfulCount: 0
      },
      {
        id: "kb2",
        title: "Outlook keeps asking for password",
        category: "Email & Collaboration",
        solution: "Open Windows Credential Manager, remove old Office entries, and restart Outlook.",
        helpfulCount: 0
      },
      {
        id: "kb3",
        title: "Requesting new software installation",
        category: "Software",
        solution: "Raise a ticket under Software with manager approval attached.",
        helpfulCount: 0
      }
    ],
    cannedResponses: [
      "We have reviewed your issue and are investigating it now.",
      "Could you please restart your system and confirm if the issue persists?",
      "This has been resolved. Please verify and rate your support experience."
    ],
    routingRules: {},
    settings: {
      ticketPrefix: "TKT-",
      ticketSequenceStart: 1001,
      slaMode: "24x7",
      businessHours: { start: "09:00", end: "18:00", days: "Mon-Fri" },
      auditRetention: 50,
      highLoadThreshold: 4,
      notifications: {
        slackWebhookUrl: "",
        teamsWebhookUrl: "",
        alertEmail: "",
        triggers: {
          onCritical: true,
          onSlaBreach: true,
          onNewTicket: false,
          onResolved: false
        }
      }
    },
    tickets: [
      {
        id: "TKT-1001",
        title: "VPN disconnects every 10 minutes on Windows 11",
        description: "Since this morning's update, corporate VPN drops repeatedly while accessing internal ERP.",
        category: "Network / VPN",
        priority: "High",
        status: "In Progress",
        createdById: "u1",
        createdByName: "Aarav Sharma",
        assignedToId: "u4",
        assignedToName: "Sneha Patel",
        createdAt: new Date(now - 5 * 3600 * 1000).toISOString(),
        updatedAt: new Date(now - 1 * 3600 * 1000).toISOString(),
        resolvedAt: null,
        rating: null,
        escalationReason: null,
        comments: [
          {
            id: "c1",
            author: "Aarav Sharma",
            role: "Employee",
            text: "Happens on both home Wi-Fi and mobile hotspot.",
            internal: false,
            createdAt: new Date(now - 4 * 3600 * 1000).toISOString()
          },
          {
            id: "c2",
            author: "Sneha Patel",
            role: "Support Agent",
            text: "Checking gateway session timeout logs for Aarav's profile.",
            internal: true,
            createdAt: new Date(now - 2 * 3600 * 1000).toISOString()
          }
        ]
      },
      {
        id: "TKT-1002",
        title: "Laptop battery swelling & overheating",
        description: "Trackpad is lifting slightly and laptop gets very warm during video calls.",
        category: "Hardware",
        priority: "Critical",
        status: "Open",
        createdById: "u2",
        createdByName: "Priya Nair",
        assignedToId: null,
        assignedToName: "Unassigned",
        createdAt: new Date(now - 2 * 3600 * 1000).toISOString(),
        updatedAt: new Date(now - 2 * 3600 * 1000).toISOString(),
        resolvedAt: null,
        rating: null,
        escalationReason: null,
        comments: []
      },
      {
        id: "TKT-1003",
        title: "Need Figma Pro license access",
        description: "Joined the Q1 campaign redesign team and need editor permissions.",
        category: "Access & Passwords",
        priority: "Medium",
        status: "Waiting on User",
        createdById: "u1",
        createdByName: "Aarav Sharma",
        assignedToId: "u3",
        assignedToName: "Rohan Verma",
        createdAt: new Date(now - 20 * 3600 * 1000).toISOString(),
        updatedAt: new Date(now - 6 * 3600 * 1000).toISOString(),
        resolvedAt: null,
        rating: null,
        escalationReason: null,
        comments: [
          {
            id: "c3",
            author: "Rohan Verma",
            role: "Support Agent",
            text: "Please reply with your reporting manager's approval email.",
            internal: false,
            createdAt: new Date(now - 6 * 3600 * 1000).toISOString()
          }
        ]
      },
      {
        id: "TKT-1004",
        title: "Shared drive permission error on Finance folder",
        description: "Getting 'Access Denied' when opening FY26 budget workbook.",
        category: "Access & Passwords",
        priority: "Low",
        status: "Resolved",
        createdById: "u1",
        createdByName: "Aarav Sharma",
        assignedToId: "u3",
        assignedToName: "Rohan Verma",
        createdAt: new Date(now - 30 * 3600 * 1000).toISOString(),
        updatedAt: new Date(now - 18 * 3600 * 1000).toISOString(),
        resolvedAt: new Date(now - 18 * 3600 * 1000).toISOString(),
        rating: 5,
        escalationReason: null,
        comments: [
          {
            id: "c4",
            author: "Rohan Verma",
            role: "Support Agent",
            text: "Added you to the Finance-ReadWrite AD group. Please test now.",
            internal: false,
            createdAt: new Date(now - 18 * 3600 * 1000).toISOString()
          }
        ]
      }
    ],
    auditLogs: [
      {
        id: "a1",
        actor: "Ananya Iyer",
        action: "Initialized SLA policies and 5 default ticket categories",
        timestamp: new Date(now - 48 * 3600 * 1000).toISOString()
      },
      {
        id: "a2",
        actor: "Rohan Verma",
        action: "Resolved ticket TKT-1004",
        timestamp: new Date(now - 18 * 3600 * 1000).toISOString()
      },
      {
        id: "a3",
        actor: "Priya Nair",
        action: "Created Critical ticket TKT-1002",
        timestamp: new Date(now - 2 * 3600 * 1000).toISOString()
      }
    ]
  };
}

module.exports = { createDefaultData };
