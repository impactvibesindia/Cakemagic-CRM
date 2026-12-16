import mongoose from 'mongoose';

const { ObjectId, Mixed } = mongoose.Schema.Types;

// The bell in the top bar: one row per person.
const noticeSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, maxlength: 160 },
    body: { type: String, maxlength: 300 },
    ref: { type: { type: String, enum: ['lead', 'order', 'task'] }, id: ObjectId },
    readAt: Date,
  },
  { timestamps: true }
);
noticeSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 });

// A complaint or a low rating somebody has to put right.
const taskSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    detail: { type: String, trim: true, maxlength: 1000 },
    rating: String,
    lead: { type: ObjectId, ref: 'Lead' },
    order: { type: ObjectId, ref: 'Order' },
    customer: { type: ObjectId, ref: 'Customer' },
    assignedTo: { type: ObjectId, ref: 'User' },
    status: { type: String, enum: ['open', 'resolved'], default: 'open', index: true },
    resolution: { type: String, trim: true, maxlength: 1000 },
    resolvedAt: Date,
    resolvedByName: String,
    // One task for one complaint, however often the bot asks.
    key: { type: String, index: { unique: true, sparse: true } },
  },
  { timestamps: true }
);

// Who did the things that matter: money, quotations, production, assignments and the bot link.
const auditSchema = new mongoose.Schema({
  action: { type: String, required: true },
  by: { type: ObjectId, ref: 'User' },
  byName: String,
  lead: { type: ObjectId, index: true },
  order: { type: ObjectId, index: true },
  detail: Mixed,
  at: { type: Date, default: Date.now, index: true },
});

export const Notice = mongoose.model('Notice', noticeSchema);
export const SupportTask = mongoose.model('SupportTask', taskSchema);
export const AuditLog = mongoose.model('AuditLog', auditSchema);

export const audit = (action, { by, byName, lead, order, ...detail } = {}) =>
  AuditLog.create({ action, by, byName, lead, order, detail }).catch((err) => console.error(`[audit] ${action}: ${err.message}`));
