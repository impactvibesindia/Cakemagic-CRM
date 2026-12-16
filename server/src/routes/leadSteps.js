import { Router } from 'express';
import { LEAD_STAGES, PAYMENT_METHODS } from '../constants.js';
import { assignLead } from '../lib/assign.js';
import { assertId, httpError } from '../lib/http.js';
import { compact, dateValue, idValue, numberValue, oneOf, textValue } from '../lib/input.js';
import { mayDo } from '../lib/orderFlow.js';
import { sendSigned } from '../lib/outbox.js';
import { ensureOrder, failPayment, gatewayReady, requestPayment, settlePayment } from '../lib/payments.js';
import { reachLead, setLeadStage } from '../lib/progress.js';
import { acceptQuote, changeQuote, declineQuote, generateQuote, loseLead, quoteText, saveQuote } from '../lib/quotes.js';
import { CAKE_SHAPES } from '../constants.js';
import { Lead } from '../models/Lead.js';
import { MediaFile } from '../models/MediaFile.js';
import { Order } from '../models/Order.js';
import { Payment } from '../models/Payment.js';
import { Quotation } from '../models/Quotation.js';
import { ensureSettings } from '../models/Setting.js';
import { SupportTask, audit } from '../models/Work.js';

// What a salesperson does on a lead: look it over, talk, quote, take payment, close.
const router = Router();
const SALES = ['sales', 'sales-manager'];
const MONEY = ['sales-manager', 'orders', 'store-manager'];
const actor = (req) => ({ by: req.user._id, byName: req.user.name });

function allow(req, jobs, what) {
  if (!mayDo(req.user, jobs)) throw httpError(403, `Your job does not include ${what}. Ask an admin to change it under Team.`);
}
async function leadOf(req) {
  const lead = await Lead.findById(assertId(req.params.id, 'lead'));
  if (!lead) throw httpError(404, 'That lead was not found.');
  return lead;
}

// Everything the lead screen shows besides the lead itself.
router.get('/:id/work', async (req, res) => {
  const lead = await leadOf(req);
  const settings = await ensureSettings({ secrets: true });
  const [quotations, payments, orders, others, tasks, online] = await Promise.all([
    Quotation.find({ lead: lead._id }).sort({ createdAt: -1 }).lean(),
    Payment.find(lead.order ? { $or: [{ lead: lead._id }, { order: lead.order }] } : { lead: lead._id }).sort({ createdAt: -1 }).lean(),
    lead.phoneKey ? Order.find({ $or: [{ lead: lead._id }, ...(lead.customer ? [{ customer: lead.customer }] : [])] }).sort({ createdAt: -1 }).limit(20).select('orderNo status stage dueAt total amountPaid paymentStatus items feedback').lean() : [],
    lead.phoneKey ? Lead.find({ phoneKey: lead.phoneKey, _id: { $ne: lead._id } }).sort({ createdAt: -1 }).limit(10).select('name status stage enquiryId occasion occasionText createdAt').lean() : [],
    SupportTask.find({ lead: lead._id }).sort({ createdAt: -1 }).lean(),
    gatewayReady(settings),
  ]);
  const current = quotations.find((q) => String(q._id) === String(lead.quotation)) || null;
  res.json({
    quotation: current,
    quotationText: current ? quoteText(current, lead, settings.currency) : '',
    quotations,
    payments,
    orders,
    otherLeads: others,
    tasks,
    onlinePayments: online,
    advancePercent: settings.bot?.advancePercent || 50,
    inboxUrl: settings.bot?.connectedAt ? settings.bot.inboxUrl : '',
    connected: Boolean(settings.bot?.connectedAt),
  });
});

// The WhatsApp chat, read live from the WhatsApp platform (no second copy is kept here).
router.get('/:id/chat', async (req, res) => {
  const lead = await leadOf(req);
  const settings = await ensureSettings({ secrets: true });
  if (!settings.bot?.connectedAt || !settings.bot.callbackUrl) return res.json({ connected: false, messages: [] });
  if (!lead.phone) return res.json({ connected: true, messages: [] });
  try {
    const answer = await sendSigned(settings.bot.callbackUrl.replace(/\/events$/, '/messages'), { key: settings.botKey, body: { phone: lead.phone, before: textValue(req.query.before) || undefined } });
    res.json({ connected: true, messages: answer.messages || [], more: Boolean(answer.more), link: answer.link || '', paused: answer.paused });
  } catch (err) {
    throw httpError(502, `The chat could not be loaded: ${String(err.message).slice(0, 160)}`);
  }
});

router.post('/:id/assign', async (req, res) => {
  allow(req, ['sales-manager', 'sales', 'store-manager'], 'assigning leads');
  const lead = await leadOf(req);
  const done = await assignLead(lead._id, idValue(req.body?.user, 'Team member'), { how: 'manual', ...actor(req) });
  if (!done) throw httpError(400, 'Pick an active team member.');
  res.json({ ok: true });
});

router.post('/:id/step', async (req, res) => {
  const lead = await leadOf(req);
  const who = actor(req);
  const note = textValue(req.body?.note)?.slice(0, 1000) || '';
  const action = String(req.body?.action || '');
  if (action !== 'chat_resolved') allow(req, SALES, 'sales steps');
  const open = !['won', 'lost'].includes(lead.status);
  const needOpen = () => {
    if (!open) throw httpError(409, 'This lead is closed.');
  };
  if (action === 'review') {
    needOpen();
    if (!lead.milestones?.lead_reviewed) await reachLead(lead._id, ['lead_reviewed'], { activity: [{ text: 'Requirements and images reviewed', ...who }] });
  } else if (action === 'consulted') {
    needOpen();
    await setLeadStage(lead._id, 'consulting', { ...who, note: note || 'Talked to the customer', reach: ['lead_consulted'] });
  } else if (action === 'feasible') {
    needOpen();
    await reachLead(lead._id, ['lead_feasible'], { clear: ['lead_not_feasible'], set: { stage: 'consulting', status: LEAD_STAGES.consulting.status }, activity: [{ text: 'Design can be made', ...who }] });
  } else if (action === 'not_feasible') {
    needOpen();
    if (!note) throw httpError(400, 'Write the design you suggest instead.');
    await reachLead(lead._id, ['lead_not_feasible'], { clear: ['lead_feasible', 'lead_consulted'], set: { alternative: note }, activity: [{ text: `Suggested another design: ${note}`, ...who }] });
  } else if (action === 'continue') {
    needOpen();
    await reachLead(lead._id, ['lead_continue', 'lead_consulted'], { alone: true, clear: ['automation_stopped'], set: lead.stage === 'awaiting_payment' ? {} : { stage: 'consulting', status: LEAD_STAGES.consulting.status }, activity: [{ text: 'Continuing with this customer', ...who }] });
  } else if (action === 'lost') {
    needOpen();
    if (!note) throw httpError(400, 'Write why it was lost.');
    await loseLead(lead._id, { ...who, reason: note });
    void audit('lead.lost', { ...who, lead: lead._id, reason: note });
  } else if (action === 'chat_resolved') {
    await reachLead(lead._id, ['chat_resolved'], { alone: true, clear: ['chat_not_resolved'], set: { 'bot.paused': false }, activity: [{ text: 'Handed the chat back to Vera', ...who }] });
  } else throw httpError(400, 'That step is not known.');
  res.json({ ok: true });
});

function quoteInput(b = {}) {
  return compact({
    design: textValue(b.design),
    weightKg: numberValue(b.weightKg, 'Weight', { max: 100 }),
    flavour: textValue(b.flavour),
    eggless: b.eggless === undefined ? undefined : Boolean(b.eggless),
    tiers: numberValue(b.tiers, 'Tiers', { min: 1, max: 6 }) ?? undefined,
    shape: b.shape ? oneOf(b.shape, CAKE_SHAPES, 'Shape') : undefined,
    cakePrice: numberValue(b.cakePrice, 'Cake price', { max: 10000000 }),
    customisation: numberValue(b.customisation, 'Customisation', { max: 10000000 }) ?? (b.customisation === undefined ? undefined : 0),
    deliveryCharge: numberValue(b.deliveryCharge, 'Delivery charge', { max: 100000 }) ?? (b.deliveryCharge === undefined ? undefined : 0),
    discount: numberValue(b.discount, 'Discount', { max: 10000000 }) ?? (b.discount === undefined ? undefined : 0),
    taxPercent: numberValue(b.taxPercent, 'Tax', { max: 100 }) ?? (b.taxPercent === undefined ? undefined : 0),
    advancePercent: numberValue(b.advancePercent, 'Advance', { min: 1, max: 100 }) ?? undefined,
    extrasDone: b.extrasDone === undefined ? undefined : Boolean(b.extrasDone),
    note: textValue(b.note),
    validTill: dateValue(b.validTill, 'Valid till') ?? undefined,
  });
}

router.put('/:id/quotation', async (req, res) => {
  allow(req, SALES, 'quotations');
  await leadOf(req);
  res.json({ quotation: await saveQuote(req.params.id, quoteInput(req.body), actor(req)) });
});
router.post('/:id/quotation/:step', async (req, res) => {
  allow(req, SALES, 'quotations');
  const lead = await leadOf(req);
  const who = actor(req);
  const note = textValue(req.body?.note)?.slice(0, 300);
  if (req.params.step === 'generate') await generateQuote(lead._id, who);
  else if (req.params.step === 'accept') await acceptQuote(lead._id, who);
  else if (req.params.step === 'changes') await changeQuote(lead._id, { ...who, note });
  else if (req.params.step === 'decline') {
    await declineQuote(lead._id, { ...who, reason: note });
    await loseLead(lead._id, { ...who, reason: note || 'Declined the quotation' });
  } else throw httpError(404, 'Not found.');
  res.json({ ok: true });
});

router.post('/:id/payment-request', async (req, res) => {
  allow(req, [...SALES, 'orders', 'store-manager'], 'payments');
  const lead = await leadOf(req);
  const purpose = req.body?.purpose === 'full' ? 'full' : 'advance';
  res.status(201).json({ payment: lead.order ? await requestPayment({ orderId: lead.order, purpose: 'balance', ...actor(req) }) : await requestPayment({ leadId: lead._id, purpose, ...actor(req) }) });
});

// "The money is in our account": only people trusted with money, and it is written down who said so.
router.post('/:id/payments/:paymentId/verify', async (req, res) => {
  allow(req, MONEY, 'confirming payments');
  const lead = await leadOf(req);
  const payment = await Payment.findById(assertId(req.params.paymentId, 'payment'));
  if (!payment || (String(payment.lead || '') !== String(lead._id) && String(payment.order || '') !== String(lead.order || '-'))) throw httpError(404, 'That payment was not found.');
  if (payment.status === 'paid') throw httpError(409, 'This payment is already confirmed.');
  const out = await settlePayment(payment._id, { how: 'staff', method: oneOf(req.body?.method || 'upi', PAYMENT_METHODS, 'Payment method'), note: textValue(req.body?.note)?.slice(0, 300), ...actor(req) });
  res.json({ payment: out.payment });
});
router.post('/:id/payments/:paymentId/fail', async (req, res) => {
  allow(req, MONEY, 'confirming payments');
  const lead = await leadOf(req);
  const payment = await Payment.findOne({ _id: assertId(req.params.paymentId, 'payment'), lead: lead._id });
  if (!payment) throw httpError(404, 'That payment was not found.');
  await failPayment(payment._id, textValue(req.body?.note) || 'The money did not arrive.');
  res.json({ ok: true });
});

// After the money is confirmed the order is made by itself; this only helps if that was interrupted.
router.post('/:id/order', async (req, res) => {
  allow(req, [...SALES, 'orders', 'store-manager'], 'orders');
  const lead = await leadOf(req);
  res.status(201).json({ order: await ensureOrder(lead._id) });
});

router.post('/:id/files', async (req, res) => {
  allow(req, SALES, 'lead files');
  const lead = await leadOf(req);
  const file = await MediaFile.findById(assertId(req.body?.file, 'file')).select('kind');
  if (!file) throw httpError(404, 'That file was not found.');
  const at = new Date();
  const voice = file.kind === 'audio';
  const key = voice ? 'voiceNotes' : 'images';
  if ((lead[key] || []).length >= 20) throw httpError(400, 'A lead can hold 20 files of each kind.');
  await Lead.updateOne({ _id: lead._id }, { $push: { [key]: voice ? { file: file._id, at, byName: req.user.name } : { file: file._id, at }, activity: { kind: 'note', text: voice ? 'Added voice instructions for the kitchen' : 'Added a reference image', ...actor(req) } } });
  // An order that exists already gets the new instructions too, and the chef has to hear them.
  if (lead.order && voice) await Order.updateOne({ _id: lead.order }, { $push: { voiceNotes: { file: file._id, at, byName: req.user.name } }, $unset: { 'milestones.production_voice_reviewed': 1 } });
  if (lead.order && !voice) await Order.updateOne({ _id: lead.order }, { $push: { images: { file: file._id, at } } });
  res.status(201).json({ ok: true });
});
router.delete('/:id/files/:file', async (req, res) => {
  allow(req, SALES, 'lead files');
  const lead = await leadOf(req);
  const file = assertId(req.params.file, 'file');
  await Lead.updateOne({ _id: lead._id }, { $pull: { images: { file }, voiceNotes: { file } }, $push: { activity: { kind: 'note', text: 'Removed a file', ...actor(req) } } });
  res.json({ ok: true });
});

export default router;
