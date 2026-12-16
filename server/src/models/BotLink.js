import mongoose from 'mongoose';

const { ObjectId, Mixed } = mongoose.Schema.Types;

// Messages from the CRM to the WhatsApp platform ("something changed on this lead"). Kept until they
// are delivered, so a restart or an outage loses nothing.
const outboxSchema = new mongoose.Schema(
  {
    lead: { type: ObjectId, ref: 'Lead' },
    order: { type: ObjectId, ref: 'Order' },
    phone: String,
    event: { type: String, default: 'crm.changed' },
    reached: [String],
    data: Mixed,
    status: { type: String, enum: ['pending', 'sent', 'failed'], default: 'pending', index: true },
    attempts: { type: Number, default: 0 },
    nextAt: { type: Date, default: Date.now, index: true },
    lastError: { type: String, maxlength: 300 },
    sentAt: Date,
  },
  { timestamps: true }
);
outboxSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });

// Answers already given to the bot, by request key: a repeated request gets the same answer and
// changes nothing again.
const requestSchema = new mongoose.Schema({
  _id: String,
  status: { type: String, enum: ['working', 'done'], default: 'working' },
  answer: Mixed,
  at: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 7 },
});

// Payment gateway events already handled.
const gatewayEventSchema = new mongoose.Schema({
  _id: String,
  event: String,
  at: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 60 },
});

export const Outbox = mongoose.model('Outbox', outboxSchema);
export const BotRequest = mongoose.model('BotRequest', requestSchema);
export const GatewayEvent = mongoose.model('GatewayEvent', gatewayEventSchema);
