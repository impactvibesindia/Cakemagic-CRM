import { Router } from 'express';
import { httpError } from '../lib/http.js';
import { compact, idValue, numberValue, oneOf, textValue } from '../lib/input.js';
import { graph } from '../lib/metaGraph.js';
import { randomKey } from '../lib/security.js';
import { cleanOptions } from '../lib/cakeOptionsInput.js';
import { requireAdmin } from '../middleware/auth.js';
import { LEAD_STAGES, LEAD_STATUSES } from '../constants.js';
import { startFestival } from '../lib/retention.js';
import { deliver } from '../lib/outbox.js';
import { Outbox } from '../models/BotLink.js';
import { ensureSettings, SECRET_KEYS } from '../models/Setting.js';
import { audit } from '../models/Work.js';

const router = Router();

const zeroIfBlank = (n) => (n === null ? 0 : n);

const tail = (secret) => (secret ? `••••${String(secret).slice(-4)}` : '');

// Secrets never leave the server in full; admins see whether they are set and the last 4 characters.
function view(settings, isAdmin) {
  const out = settings.toObject ? settings.toObject() : { ...settings };
  const secrets = {
    captureKey: out.captureKey,
    metaVerifyToken: out.metaVerifyToken,
    metaAppSecret: tail(out.metaAppSecret),
    metaPageToken: tail(out.metaPageToken),
    botKey: out.botKey,
    payKeySecret: tail(out.payKeySecret),
    payWebhookSecret: tail(out.payWebhookSecret),
  };
  for (const key of SECRET_KEYS) delete out[key];
  if (isAdmin) Object.assign(out, secrets);
  return out;
}

router.get('/', async (req, res) => {
  const isAdmin = req.user.role === 'admin';
  const settings = await ensureSettings({ secrets: isAdmin });
  res.json({ settings: view(settings, isAdmin) });
});

// WhatsApp bot: what Vera may tell customers, who gets leads, and how orders are planned.
function botInput(settings, b) {
  const put = (key, value) => value !== undefined && settings.set(`bot.${key}`, value);
  for (const key of ['websiteUrl', 'publicUrl', 'reviewUrl']) {
    const value = textValue(b[key]);
    if (value !== undefined) settings.set(`bot.${key}`, value.replace(/\/+$/, '') || undefined);
  }
  put('assignment', oneOf(b.assignment, ['round_robin', 'least_busy', 'manual'], 'Assignment'));
  const number = (key, label, min, max) => put(key, numberValue(b[key], label, { min, max }) ?? undefined);
  number('advancePercent', 'Minimum advance', 50, 100);
  number('taxPercent', 'Tax', 0, 100);
  number('quoteValidDays', 'Quotation days', 1, 90);
  number('slotMinutes', 'Minutes between times', 15, 240);
  number('maxPerSlot', 'Orders per time', 0, 500);
  number('radiusKm', 'Delivery distance', 0, 500);
  number('prepHours', 'Preparation hours', 0, 240);
  number('reminderDaysBefore', 'Days before', 0, 60);
  number('repeatAfterDays', 'Days after the last order', 0, 720);
  put('deliveryMode', oneOf(b.deliveryMode, ['all', 'pincode', 'radius'], 'Delivery area'));
  if (b.pincodes !== undefined) {
    const pins = (Array.isArray(b.pincodes) ? b.pincodes : String(b.pincodes).split(/[\s,;]+/)).map((p) => String(p).trim()).filter(Boolean);
    const wrong = pins.find((p) => !/^[1-9]\d{5}$/.test(p));
    if (wrong) throw httpError(400, `“${wrong}” is not a 6-digit PIN code.`);
    put('pincodes', [...new Set(pins)].slice(0, 2000));
  }
  put('morningUntil', textValue(b.morningUntil) || undefined);
  put('offerText', textValue(b.offerText));
  if (b.orderMessages !== undefined) put('orderMessages', Boolean(b.orderMessages));
  if (b.stageStatus && typeof b.stageStatus === 'object') {
    const map = {};
    for (const [stage, status] of Object.entries(b.stageStatus)) {
      // The two ends of the pipeline stay what they are, or a paid order could land in an open column.
      if (LEAD_STAGES[stage] && !['converted', 'lost'].includes(stage) && LEAD_STATUSES.includes(status) && !['won', 'lost'].includes(status)) map[stage] = status;
    }
    settings.set('bot.stageStatus', map);
    settings.markModified('bot.stageStatus');
  }
}

function payInput(settings, p) {
  const put = (key, value) => value !== undefined && settings.set(`pay.${key}`, value === '' ? undefined : value);
  put('provider', oneOf(p.provider, ['manual', 'razorpay'], 'Payment method'));
  for (const key of ['keyId', 'upiId', 'upiName', 'note']) put(key, textValue(p[key]));
  if (p.upiId && !/^[\w.-]{2,}@[\w.-]{2,}$/.test(String(p.upiId).trim())) throw httpError(400, 'A UPI ID looks like name@bank.');
  if (p.upiQr !== undefined) settings.set('pay.upiQr', idValue(p.upiQr, 'QR picture') || undefined);
}

router.patch('/', requireAdmin, async (req, res) => {
  const settings = await ensureSettings({ secrets: true });
  const body = req.body || {};
  settings.set(
    compact({
      bakeryName: textValue(body.bakeryName),
      phone: textValue(body.phone),
      email: textValue(body.email),
      address: textValue(body.address),
      countryCode: textValue(body.countryCode)?.replace(/^\+/, ''),
      currency: textValue(body.currency),
      dailyCapacity: numberValue(body.dailyCapacity, 'Daily capacity', { min: 1, max: 500 }) ?? undefined,
      enquiryEnabled: body.enquiryEnabled === undefined ? undefined : Boolean(body.enquiryEnabled),
      enquiryNote: textValue(body.enquiryNote),
      graphVersion: textValue(body.graphVersion),
      // Empty string clears a secret; leaving the field out keeps it.
      metaAppSecret: textValue(body.metaAppSecret),
      metaPageToken: textValue(body.metaPageToken),
      payKeySecret: textValue(body.payKeySecret),
      payWebhookSecret: textValue(body.payWebhookSecret),
    })
  );
  if (body.bot && typeof body.bot === 'object') botInput(settings, body.bot);
  if (body.pay && typeof body.pay === 'object') payInput(settings, body.pay);
  if (body.website && typeof body.website === 'object') {
    const w = body.website;
    const bool = (v) => (v === undefined ? undefined : Boolean(v));
    const money = (v, label) => zeroIfBlank(numberValue(v, label, { max: 10000000 }));
    const patch = compact({
      ordersOpen: bool(w.ordersOpen),
      closedMessage: textValue(w.closedMessage),
      announcement: textValue(w.announcement),
      tagline: textValue(w.tagline),
      bannerImage: textValue(w.bannerImage),
      deliveryEnabled: bool(w.deliveryEnabled),
      pickupEnabled: bool(w.pickupEnabled),
      deliveryFee: money(w.deliveryFee, 'Delivery fee'),
      freeDeliveryAbove: money(w.freeDeliveryAbove, 'Free delivery above'),
      minOrder: money(w.minOrder, 'Minimum order'),
      leadTimeHours: zeroIfBlank(numberValue(w.leadTimeHours, 'Lead time', { max: 240 })),
      deliveryNote: textValue(w.deliveryNote),
      accountsEnabled: bool(w.accountsEnabled),
      hours: textValue(w.hours),
    });
    if (patch.deliveryEnabled === false && (patch.pickupEnabled ?? settings.website?.pickupEnabled) === false) {
      throw httpError(400, 'Keep delivery or pickup switched on, or close online orders instead.');
    }
    // Links: an empty value clears the link rather than failing the http check.
    for (const key of ['bannerImage', 'mapUrl', 'whatsappUrl', 'instagramUrl', 'facebookUrl']) {
      const value = key === 'bannerImage' ? patch.bannerImage : textValue(w[key]);
      delete patch[key];
      if (value === undefined) continue;
      if (value === '') settings.set(`website.${key}`, undefined);
      else patch[key] = value;
    }
    for (const [key, value] of Object.entries(patch)) settings.set(`website.${key}`, value);
    if (w.cakeOptions !== undefined) settings.set('website.cakeOptions', cleanOptions(w.cakeOptions));
  }
  await settings.save();
  if (body.pay || body.payKeySecret !== undefined || body.payWebhookSecret !== undefined) void audit('settings.payments', { by: req.user._id, byName: req.user.name });
  res.json({ settings: view(settings, true) });
});

router.post('/capture-key', requireAdmin, async (req, res) => {
  const settings = await ensureSettings({ secrets: true });
  settings.captureKey = randomKey();
  await settings.save();
  res.json({ settings: view(settings, true) });
});

router.post('/verify-token', requireAdmin, async (req, res) => {
  const settings = await ensureSettings({ secrets: true });
  settings.metaVerifyToken = randomKey(18);
  await settings.save();
  res.json({ settings: view(settings, true) });
});

// A new connection key: the old one stops working at once, so the WhatsApp platform needs the new one.
router.post('/bot-key', requireAdmin, async (req, res) => {
  const settings = await ensureSettings({ secrets: true });
  settings.botKey = randomKey(32);
  settings.set('bot.callbackUrl', undefined);
  settings.set('bot.connectedAt', undefined);
  await settings.save();
  void audit('bot.new_key', { by: req.user._id, byName: req.user.name });
  res.json({ settings: view(settings, true) });
});

// Messages to the WhatsApp platform that did not get through yet.
router.get('/bot-status', requireAdmin, async (req, res) => {
  const [waiting, last] = await Promise.all([Outbox.countDocuments({ status: 'pending' }), Outbox.findOne({ status: 'sent' }).sort({ sentAt: -1 }).select('sentAt').lean()]);
  res.json({ waiting, lastSentAt: last?.sentAt || null });
});
router.post('/bot-retry', requireAdmin, async (req, res) => {
  await Outbox.updateMany({ status: { $in: ['pending', 'failed'] } }, { $set: { nextAt: new Date(), status: 'pending' } });
  void deliver();
  res.json({ ok: true });
});
router.post('/festival', requireAdmin, async (req, res) => {
  const text = textValue(req.body?.text);
  if (!text || text.length < 10) throw httpError(400, 'Write the festival message first.');
  const count = await startFestival(text.slice(0, 600));
  void audit('festival.started', { by: req.user._id, byName: req.user.name, count });
  res.json({ ok: true, count });
});

// Checks the saved Page access token with Meta and returns the Page it belongs to.
router.post('/meta-test', requireAdmin, async (req, res) => {
  const settings = await ensureSettings({ secrets: true });
  try {
    const page = await graph(settings, 'me', { fields: 'id,name' });
    res.json({ ok: true, page });
  } catch (err) {
    throw httpError(400, `Meta did not accept the token: ${err.message}`);
  }
});

export default router;
