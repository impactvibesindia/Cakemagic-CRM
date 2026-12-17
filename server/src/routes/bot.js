import { Router } from 'express';
import { DEPARTMENTS, JOBS, LEAD_STAGES, OCCASIONS, ORDER_STAGES, PRIORITIES } from '../constants.js';
import { keepFile, runAction, stateOf } from '../lib/botActions.js';
import { httpError } from '../lib/http.js';
import { assertAddress, signature } from '../lib/outbox.js';
import { safeEqual } from '../lib/security.js';
import { clearTest, testReach, testWebsiteOrder } from '../lib/testRun.js';
import { BotRequest } from '../models/BotLink.js';
import { MediaFile } from '../models/MediaFile.js';
import { ensureSettings, Setting } from '../models/Setting.js';
import { Store } from '../models/Store.js';
import { User } from '../models/User.js';
import { audit } from '../models/Work.js';

// The door for the WhatsApp platform. Every request must carry a fresh signature made with the
// connection key from Settings > WhatsApp bot; nothing here is reachable with a staff login.
const router = Router();
const FRESH = 5 * 60 * 1000;

// Runs before the body is read, so an unsigned upload is turned away at once.
export function needsSignature(req, res, next) {
  const time = Number(req.get('X-CakeMagic-Time'));
  if (!/^sha256=[a-f0-9]{64}$/.test(req.get('X-CakeMagic-Signature') || '') || !Number.isFinite(time)) throw httpError(401, 'This request is not signed.');
  if (Math.abs(Date.now() - time) > FRESH) throw httpError(401, 'This request is too old. Check the clock of both servers.');
  next();
}

router.use(async (req, res, next) => {
  const settings = await ensureSettings({ secrets: true });
  const expected = signature(settings.botKey, req.get('X-CakeMagic-Time'), req.method, req.originalUrl, req.rawBody ? req.rawBody.toString('utf8') : '');
  if (!safeEqual(expected, req.get('X-CakeMagic-Signature'))) throw httpError(401, 'The connection key does not match.');
  req.settings = settings;
  if (!settings.bot?.lastSeenAt || Date.now() - settings.bot.lastSeenAt > 60000) void Setting.updateOne({ _id: 'bakery' }, { $set: { 'bot.lastSeenAt': new Date() } }).exec();
  next();
});

const digits = (value) => String(value || '').replace(/[^\d+]/g, '').slice(0, 20);

// What the workflow's settings can offer: the CRM's own stages, columns, teams and stores.
async function info(settings) {
  const [stores, team] = await Promise.all([Store.find({ active: true }).select('name').lean(), User.find({ active: true }).select('name jobs available').lean()]);
  return {
    name: settings.bakeryName,
    stages: Object.entries(LEAD_STAGES).map(([id, s]) => ({ id, label: s.label, column: settings.bot?.stageStatus?.[id] || s.status })),
    orderStages: Object.entries(ORDER_STAGES).map(([id, s]) => ({ id, label: s.label })),
    departments: Object.entries(DEPARTMENTS).map(([id, d]) => ({ id, label: d.label, people: team.filter((u) => u.jobs?.some((job) => d.jobs.includes(job))).length })),
    occasions: OCCASIONS,
    priorities: PRIORITIES,
    jobs: JOBS,
    assignment: settings.bot?.assignment || 'round_robin',
    stores: stores.map((s) => s.name),
    website: settings.bot?.websiteUrl || '',
    // What still has to be filled in before customers get complete answers.
    missing: [
      !settings.bot?.websiteUrl && 'Website link',
      !settings.bot?.publicUrl && 'Public address of the CRM',
      !settings.bot?.reviewUrl && 'Google review link',
      !(settings.pay?.provider === 'razorpay' ? settings.pay.keyId && settings.payKeySecret && settings.payWebhookSecret : settings.pay?.upiId || settings.pay?.note) && 'Payment details',
      !team.some((u) => u.jobs?.includes('sales')) && 'A team member with the Sales job',
      !stores.length && 'A store',
    ].filter(Boolean),
  };
}

router.post('/connect', async (req, res) => {
  const { callbackUrl, inboxUrl, businessName } = req.body || {};
  try {
    assertAddress(callbackUrl);
    if (inboxUrl) assertAddress(inboxUrl);
  } catch (err) {
    throw httpError(400, err.message);
  }
  await Setting.updateOne(
    { _id: 'bakery' },
    { $set: { 'bot.callbackUrl': callbackUrl, 'bot.inboxUrl': String(inboxUrl || '').slice(0, 500), 'bot.businessName': String(businessName || '').slice(0, 120), 'bot.connectedAt': new Date(), 'bot.lastSeenAt': new Date() }, $unset: { 'bot.lastError': 1 } }
  );
  void audit('bot.connected', { byName: String(businessName || 'WhatsApp platform').slice(0, 80) });
  res.json({ ok: true, crm: await info(await ensureSettings({ secrets: true })) });
});

router.post('/disconnect', async (req, res) => {
  await Setting.updateOne({ _id: 'bakery' }, { $unset: { 'bot.callbackUrl': 1, 'bot.connectedAt': 1, 'bot.lastError': 1 } });
  void audit('bot.disconnected', {});
  res.json({ ok: true });
});

router.post('/info', async (req, res) => res.json({ ok: true, crm: await info(req.settings) }));

/** Runs a step once. The same request key gets the first answer again, also when it arrives twice at once. */
async function once(key, work) {
  if (!key) return work();
  const id = String(key).slice(0, 200);
  try {
    await BotRequest.create({ _id: id });
  } catch (err) {
    if (err?.code !== 11000) throw err;
    const known = await BotRequest.findById(id).lean();
    if (known?.status === 'done') return known.answer;
    // Still running, or the server stopped in the middle: after a minute the step may run again.
    const mine = await BotRequest.updateOne({ _id: id, status: 'working', at: { $lt: new Date(Date.now() - 60000) } }, { $set: { at: new Date() } });
    if (!mine.modifiedCount) throw httpError(409, 'This step is still running. Try again in a moment.');
  }
  try {
    const answer = await work();
    await BotRequest.updateOne({ _id: id }, { $set: { status: 'done', answer } });
    return answer;
  } catch (err) {
    await BotRequest.deleteOne({ _id: id });
    throw err;
  }
}

router.post('/action', async (req, res) => {
  const b = req.body || {};
  const ctx = {
    phone: digits(b.phone),
    name: String(b.name || '').slice(0, 120),
    chat: String(b.chat || '').slice(0, 80),
    step: String(b.step || '').slice(0, 120),
    leadId: /^[a-f0-9]{24}$/i.test(b.lead || '') ? b.lead : null,
    orderId: /^[a-f0-9]{24}$/i.test(b.order || '') ? b.order : null,
    data: b.data && typeof b.data === 'object' && !Array.isArray(b.data) ? b.data : {},
    test: b.test === true,
  };
  res.json({ ok: true, ...(await once(b.key, () => runAction(String(b.action || ''), ctx))) });
});

router.post('/state', async (req, res) => {
  const { lead, order, phone } = req.body || {};
  res.json({ ok: true, ...(await stateOf({ leadId: lead || undefined, orderId: order || undefined, phone: digits(phone) })) });
});

router.post('/file', async (req, res) => {
  const { base64, mimeType, fileName, externalId } = req.body || {};
  res.json({ ok: true, file: await keepFile({ base64, mimeType, fileName, externalId }) });
});

router.get('/file/:id', async (req, res) => {
  const file = /^[a-f0-9]{24}$/i.test(req.params.id) ? await MediaFile.findById(req.params.id).select('+data') : null;
  if (!file) throw httpError(404, 'That file was not found.');
  res.set('Content-Type', file.mimeType);
  res.set('Cache-Control', 'private, no-store');
  res.send(file.data);
});

// Steps of a test chat in the Chatbot Builder. Only records marked as test can be touched.
router.post('/test', async (req, res) => {
  const { op, lead, order, event, phone } = req.body || {};
  if (op === 'reach') await testReach({ leadId: lead, orderId: order, event: String(event || '') });
  else if (op === 'website') await testWebsiteOrder({ leadId: lead });
  else if (op === 'clear') await clearTest(digits(phone));
  else throw httpError(400, 'That test step is not known.');
  res.json({ ok: true, ...(op === 'clear' ? {} : await stateOf({ leadId: lead, orderId: order || undefined, phone: digits(phone) })) });
});

export default router;
