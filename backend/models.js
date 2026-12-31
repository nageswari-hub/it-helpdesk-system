const mongoose = require("mongoose");

const { Schema } = mongoose;

const UserSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 120 },
    role: {
      type: String,
      enum: ["Employee", "Support Agent", "IT Manager", "System Admin"],
      default: "Employee"
    },
    department: { type: String, required: true, trim: true, maxlength: 80 },
    supportGroup: { type: String, default: null },
    availability: { type: String, enum: ["Online", "Busy", "Away"], default: "Online" },
    active: { type: Boolean, default: true }
  },
  { timestamps: true, versionKey: false }
);

const CategorySchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 60 }
  },
  { versionKey: false }
);

const SlaPolicySchema = new Schema(
  {
    priority: {
      type: String,
      required: true,
      unique: true,
      enum: ["Critical", "High", "Medium", "Low"]
    },
    responseHours: { type: Number, required: true, min: 1 },
    resolutionHours: { type: Number, required: true, min: 1 }
  },
  { versionKey: false }
);

const KbArticleSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    category: { type: String, required: true, trim: true, maxlength: 60 },
    solution: { type: String, required: true, trim: true, maxlength: 2000 },
    helpfulCount: { type: Number, default: 0, min: 0 }
  },
  { timestamps: true, versionKey: false }
);

const CannedResponseSchema = new Schema(
  {
    order: { type: Number, required: true, default: 0 },
    text: { type: String, required: true, trim: true, maxlength: 600 }
  },
  { versionKey: false }
);

const RoutingRuleSchema = new Schema(
  {
    category: { type: String, required: true, unique: true, trim: true },
    agentId: { type: String, required: true }
  },
  { versionKey: false }
);

const SettingsSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: "global" },
    ticketPrefix: { type: String, default: "TKT-" },
    ticketSequenceStart: { type: Number, default: 1001 },
    slaMode: { type: String, enum: ["business", "24x7", "24/7"], default: "24x7" },
    businessHours: {
      start: { type: String, default: "09:00" },
      end: { type: String, default: "18:00" },
      days: { type: String, default: "Mon-Fri" }
    },
    auditRetention: { type: Number, default: 50 },
    highLoadThreshold: { type: Number, default: 4 },
    notifications: {
      slackWebhookUrl: { type: String, default: "" },
      teamsWebhookUrl: { type: String, default: "" },
      alertEmail: { type: String, default: "" },
      triggers: {
        onCritical: { type: Boolean, default: true },
        onSlaBreach: { type: Boolean, default: true },
        onNewTicket: { type: Boolean, default: false },
        onResolved: { type: Boolean, default: false }
      }
    }
  },
  { timestamps: true, versionKey: false }
);

const CommentSchema = new Schema(
  {
    id: { type: String, required: true },
    author: { type: String, required: true },
    role: { type: String, required: true },
    text: { type: String, required: true, maxlength: 2000 },
    internal: { type: Boolean, default: false },
    createdAt: { type: String, required: true }
  },
  { _id: false }
);

const AttachmentSchema = new Schema(
  {
    name: { type: String, maxlength: 200 },
    size: { type: Number, min: 0 },
    type: { type: String, maxlength: 100 },
    dataUrl: { type: String },
    textPreview: { type: String, maxlength: 8000 }
  },
  { _id: false }
);

const TicketSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 4000 },
    category: { type: String, required: true, index: true },
    priority: {
      type: String,
      enum: ["Critical", "High", "Medium", "Low"],
      default: "Medium",
      index: true
    },
    status: {
      type: String,
      enum: ["Open", "In Progress", "Waiting on User", "Resolved", "Closed"],
      default: "Open",
      index: true
    },
    createdById: { type: String, required: true, index: true },
    createdByName: { type: String, required: true },
    assignedToId: { type: String, default: null, index: true },
    assignedToName: { type: String, default: "Unassigned" },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
    resolvedAt: { type: String, default: null },
    rating: { type: Number, min: 1, max: 5, default: null },
    ratingComment: { type: String, default: null, maxlength: 1000 },
    resolutionSummary: { type: String, default: null, maxlength: 1000 },
    duplicateOf: { type: String, default: null },
    escalationReason: { type: String, default: null },
    attachment: { type: AttachmentSchema, default: null },
    comments: { type: [CommentSchema], default: [] }
  },
  { versionKey: false }
);

const AuditLogSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    actor: { type: String, required: true, index: true },
    action: { type: String, required: true, maxlength: 500 },
    timestamp: { type: String, required: true, index: true }
  },
  { versionKey: false }
);

module.exports = {
  User: mongoose.model("User", UserSchema),
  Category: mongoose.model("Category", CategorySchema),
  SlaPolicy: mongoose.model("SlaPolicy", SlaPolicySchema),
  KbArticle: mongoose.model("KbArticle", KbArticleSchema),
  CannedResponse: mongoose.model("CannedResponse", CannedResponseSchema),
  RoutingRule: mongoose.model("RoutingRule", RoutingRuleSchema),
  Settings: mongoose.model("Settings", SettingsSchema),
  Ticket: mongoose.model("Ticket", TicketSchema),
  AuditLog: mongoose.model("AuditLog", AuditLogSchema)
};
