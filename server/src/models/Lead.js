import mongoose from 'mongoose';
import { LEAD_SOURCES, LEAD_STAGES, LEAD_STATUSES, OCCASIONS, ORDER_TYPES, PRIORITIES } from '../constants.js';
import { phoneKey } from '../lib/http.js';

const { ObjectId } = mongoose.Schema.Types;

const activitySchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['note', 'status', 'message', 'system'], default: 'note' },
    text: { type: String, required: true, trim: true, maxlength: 2000 },
    by: { type: ObjectId, ref: 'User' },
    byName: String,
    at: { type: Date, default: Date.now },
  },
  { _id: true }
);

const leadSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Name is required.'], trim: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 30 },
    phoneKey: { type: String, index: true },
    // Who the lead is on the channel it came from: wa:<phone>, fb:<page-scoped id>, ig:<instagram id>, fbl:<lead ad id>.
    channelId: { type: String, index: true },
    channel: { type: String, trim: true, maxlength: 40 },
    email: { type: String, trim: true, lowercase: true, maxlength: 160 },
    handle: { type: String, trim: true, maxlength: 80 },
    source: {
      type: String,
      enum: { values: LEAD_SOURCES, message: 'Pick where this lead came from.' },
      required: [true, 'Pick where this lead came from.'],
      index: true,
    },
    status: { type: String, enum: LEAD_STATUSES, default: 'new', index: true },
    occasion: { type: String, enum: OCCASIONS, default: 'birthday' },
    eventDate: Date,
    cake: {
      flavour: { type: String, trim: true, maxlength: 60 },
      weightKg: { type: Number, min: 0, max: 100 },
      tiers: { type: Number, min: 1, max: 6 },
      eggless: { type: Boolean, default: false },
      theme: { type: String, trim: true, maxlength: 200 },
    },
    budget: { type: Number, min: 0 },
    message: { type: String, trim: true, maxlength: 2000 },
    followUpAt: { type: Date, index: true },
    assignedTo: { type: ObjectId, ref: 'User' },
    lostReason: { type: String, trim: true, maxlength: 200 },
    activity: [activitySchema],
    customer: { type: ObjectId, ref: 'Customer' },
    order: { type: ObjectId, ref: 'Order' },
    createdBy: { type: ObjectId, ref: 'User' },
    isDemo: { type: Boolean, default: false },

    // --- Cake enquiries from the WhatsApp bot. Older leads simply leave these empty. ---
    enquiryId: { type: String, index: { unique: true, sparse: true } },
    // Set while the bot is still collecting an enquiry for a number, so two messages arriving at
    // the same moment can never start two leads.
    openKey: { type: String, index: { unique: true, sparse: true } },
    stage: { type: String, enum: Object.keys(LEAD_STAGES) },
    orderType: { type: String, enum: Object.keys(ORDER_TYPES) },
    occasionText: { type: String, trim: true, maxlength: 80 },
    images: [{ file: { type: ObjectId, ref: 'MediaFile' }, at: { type: Date, default: Date.now }, _id: false }],
    fulfilment: { type: String, enum: ['delivery', 'pickup'] },
    store: { type: ObjectId, ref: 'Store' },
    dueAt: { type: Date, index: true },
    address: { type: String, trim: true, maxlength: 400 },
    location: { lat: Number, lng: Number, text: { type: String, maxlength: 500 } },
    receiverName: { type: String, trim: true, maxlength: 120 },
    receiverPhone: { type: String, trim: true, maxlength: 30 },
    cakeMessage: { type: String, trim: true, maxlength: 200 },
    instructions: { type: String, trim: true, maxlength: 2000 },
    voiceNotes: [{ file: { type: ObjectId, ref: 'MediaFile' }, at: { type: Date, default: Date.now }, byName: String, _id: false }],
    interest: { type: String, trim: true, maxlength: 200 },
    alternative: { type: String, trim: true, maxlength: 1000 },
    campaign: { type: String, trim: true, maxlength: 120 },
    department: { type: String, trim: true, maxlength: 40 },
    priority: { type: String, enum: PRIORITIES, default: 'normal' },
    tags: [{ type: String, trim: true, maxlength: 40 }],
    quotation: { type: ObjectId, ref: 'Quotation' },
    paymentStatus: { type: String, enum: ['', 'awaiting', 'pending', 'failed', 'partial', 'paid'], default: '' },
    assignments: [{ user: { type: ObjectId, ref: 'User' }, name: String, how: String, byName: String, at: { type: Date, default: Date.now }, _id: false }],
    lastInteractionAt: Date,
    // The WhatsApp chat and where the bot is in it.
    bot: {
      linked: { type: Boolean, default: false },
      chat: String,
      step: { type: String, maxlength: 120 },
      paused: { type: Boolean, default: false },
      at: Date,
    },
    websiteToken: { type: String, index: { unique: true, sparse: true } },
    // What has happened so far: { quotation_sent: Date, payment_verified: Date … } (lib/progress.js).
    milestones: { type: mongoose.Schema.Types.Mixed, default: {} },
    // Automatic messages already sent: { enquiry: { count, at } … }.
    automation: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, minimize: false }
);

leadSchema.pre('validate', function setPhoneKey() {
  this.phoneKey = phoneKey(this.phone);
});

export const Lead = mongoose.model('Lead', leadSchema);
