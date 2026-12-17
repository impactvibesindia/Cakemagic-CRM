import mongoose from 'mongoose';
import { randomKey } from '../lib/security.js';

const LINK = /^https?:\/\//i;

// One document holds the bakery's settings.
const settingSchema = new mongoose.Schema(
  {
    _id: { type: String, default: 'bakery' },
    bakeryName: { type: String, trim: true, maxlength: 80, default: 'Cake Magic' },
    phone: { type: String, trim: true, maxlength: 30 },
    email: { type: String, trim: true, maxlength: 160 },
    address: { type: String, trim: true, maxlength: 400 },
    countryCode: { type: String, trim: true, match: [/^\d{1,4}$/, 'Country code is digits only, like 91.'], default: '91' },
    currency: { type: String, trim: true, maxlength: 4, default: '₹' },
    dailyCapacity: { type: Number, min: 1, max: 500, default: 15 },

    // Public enquiry form (/enquiry) that customers fill in from Instagram, Facebook, WhatsApp or the website.
    enquiryEnabled: { type: Boolean, default: true },
    enquiryNote: { type: String, trim: true, maxlength: 300 },

    // Online store (the public website).
    website: {
      ordersOpen: { type: Boolean, default: true },
      closedMessage: { type: String, trim: true, maxlength: 200, default: 'We are not taking online orders right now. Please call us.' },
      announcement: { type: String, trim: true, maxlength: 160 },
      tagline: { type: String, trim: true, maxlength: 120, default: 'Fresh cakes, baked to order' },
      bannerImage: { type: String, trim: true, maxlength: 1000, match: [/^https?:\/\//i, 'The banner must be a web link starting with http.'] },
      deliveryEnabled: { type: Boolean, default: true },
      pickupEnabled: { type: Boolean, default: true },
      deliveryFee: { type: Number, min: 0, max: 100000, default: 0 },
      freeDeliveryAbove: { type: Number, min: 0, max: 10000000, default: 0 },
      minOrder: { type: Number, min: 0, max: 10000000, default: 0 },
      // Earliest a cake can be ready, counted from when the order is placed.
      leadTimeHours: { type: Number, min: 0, max: 240, default: 4 },
      deliveryNote: { type: String, trim: true, maxlength: 120, default: 'Delivered fresh at your chosen time' },
      // Customer logins (sign up, saved addresses, order history).
      accountsEnabled: { type: Boolean, default: true },
      // Contact links shown in the website footer and header.
      hours: { type: String, trim: true, maxlength: 80 },
      mapUrl: { type: String, trim: true, maxlength: 1000, match: [/^https?:\/\//i, 'The map link must start with http.'] },
      whatsappUrl: { type: String, trim: true, maxlength: 300, match: [/^https?:\/\//i, 'The WhatsApp link must start with http.'] },
      instagramUrl: { type: String, trim: true, maxlength: 300, match: [/^https?:\/\//i, 'The Instagram link must start with http.'] },
      facebookUrl: { type: String, trim: true, maxlength: 300, match: [/^https?:\/\//i, 'The Facebook link must start with http.'] },
      // Flavours, cake types, categories, weights and shapes customers pick from (see lib/cakeOptions.js).
      cakeOptions: { type: mongoose.Schema.Types.Mixed },
    },

    // Key other systems send with POST /api/capture/lead.
    captureKey: { type: String, select: false },

    // Meta (Facebook, Instagram, WhatsApp) webhook connection.
    metaVerifyToken: { type: String, select: false },
    metaAppSecret: { type: String, select: false },
    metaPageToken: { type: String, select: false },
    graphVersion: { type: String, trim: true, default: 'v23.0', match: [/^v\d+\.\d+$/, 'Graph version looks like v23.0.'] },
    metaLastEventAt: Date,
    metaLastEventNote: { type: String, maxlength: 200 },

    // The WhatsApp bot (Vera) and what it may tell customers (Settings > WhatsApp bot).
    bot: {
      // Address of the WhatsApp platform that gets our updates; filled in when it connects.
      callbackUrl: { type: String, trim: true, maxlength: 500 },
      inboxUrl: { type: String, trim: true, maxlength: 500 },
      businessName: { type: String, trim: true, maxlength: 120 },
      connectedAt: Date,
      lastSeenAt: Date,
      lastError: { type: String, maxlength: 300 },
      websiteUrl: { type: String, trim: true, maxlength: 500, match: [LINK, 'The website link must start with http.'] },
      publicUrl: { type: String, trim: true, maxlength: 500, match: [LINK, 'The CRM address must start with http.'] },
      reviewUrl: { type: String, trim: true, maxlength: 500, match: [LINK, 'The review link must start with http.'] },
      assignment: { type: String, enum: ['round_robin', 'least_busy', 'manual'], default: 'round_robin' },
      // Which pipeline column each bot step uses, when the admin changed it.
      stageStatus: { type: mongoose.Schema.Types.Mixed, default: {} },
      advancePercent: { type: Number, min: 50, max: 100, default: 50 },
      taxPercent: { type: Number, min: 0, max: 100, default: 0 },
      quoteValidDays: { type: Number, min: 1, max: 90, default: 3 },
      slotMinutes: { type: Number, min: 15, max: 240, default: 120 },
      maxPerSlot: { type: Number, min: 0, max: 500, default: 0 },
      deliveryMode: { type: String, enum: ['all', 'pincode', 'radius'], default: 'all' },
      pincodes: { type: [String], default: [] },
      radiusKm: { type: Number, min: 0, max: 500, default: 10 },
      // Production planning: how long a cake takes, and which early orders are made the night before.
      prepHours: { type: Number, min: 0, max: 240, default: 6 },
      morningUntil: { type: String, match: [/^([01]\d|2[0-3]):[0-5]\d$/, 'The time looks like 12:00.'], default: '12:00' },
      offerText: { type: String, trim: true, maxlength: 300 },
      // Website orders go to the customer's WhatsApp. "Ready" once WhatsApp approved that message.
      orderMessages: { type: Boolean, default: true },
      orderMessagesReady: { type: Boolean, default: false },
      reminderDaysBefore: { type: Number, min: 0, max: 60, default: 7 },
      // Days after the last order before a "we miss you" offer; 0 switches it off.
      repeatAfterDays: { type: Number, min: 0, max: 720, default: 60 },
    },
    // Shared with the WhatsApp platform; signs every request both ways.
    botKey: { type: String, select: false },

    // How customers pay for WhatsApp and website orders.
    pay: {
      provider: { type: String, enum: ['manual', 'razorpay'], default: 'manual' },
      keyId: { type: String, trim: true, maxlength: 80 },
      upiId: { type: String, trim: true, maxlength: 120 },
      upiName: { type: String, trim: true, maxlength: 80 },
      upiQr: { type: mongoose.Schema.Types.ObjectId, ref: 'MediaFile' },
      note: { type: String, trim: true, maxlength: 300 },
      lastEventAt: Date,
    },
    payKeySecret: { type: String, select: false },
    payWebhookSecret: { type: String, select: false },
  },
  { timestamps: true }
);

export const Setting = mongoose.model('Setting', settingSchema);

export const SECRET_KEYS = ['captureKey', 'metaVerifyToken', 'metaAppSecret', 'metaPageToken', 'botKey', 'payKeySecret', 'payWebhookSecret'];
const SECRET_FIELDS = SECRET_KEYS.map((key) => `+${key}`).join(' ');

export async function ensureSettings({ secrets = false } = {}) {
  let settings = await Setting.findById('bakery').select(SECRET_FIELDS);
  if (!settings) settings = new Setting({ _id: 'bakery' });
  let changed = settings.isNew;
  if (!settings.captureKey) {
    settings.captureKey = randomKey();
    changed = true;
  }
  if (!settings.metaVerifyToken) {
    settings.metaVerifyToken = randomKey(18);
    changed = true;
  }
  if (!settings.botKey) {
    settings.botKey = randomKey(32);
    changed = true;
  }
  if (changed) await settings.save();
  if (secrets) return settings;
  const plain = settings.toObject();
  for (const key of SECRET_KEYS) delete plain[key];
  return plain;
}
