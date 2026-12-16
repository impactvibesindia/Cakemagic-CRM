import { OCCASION_LABELS } from '../constants.js';
import { nextNumber } from '../models/Counter.js';
import { Lead } from '../models/Lead.js';
import { Quotation } from '../models/Quotation.js';
import { ensureSettings } from '../models/Setting.js';
import { audit } from '../models/Work.js';
import { addDays, httpError } from './http.js';
import { changed, reachLead, setLeadStage } from './progress.js';

/** What to call a cake that has no design name yet: "Birthday cake". */
export const cakeName = (lead) => `${lead.occasionText || (lead.occasion !== 'other' && OCCASION_LABELS[lead.occasion]) || 'Custom'} cake`;

// Quotations for customised cakes. A salesperson fills in weight, flavour and every price; the
// WhatsApp workflow only delivers the finished quotation and brings the customer's answer back.

const QUOTE_STEPS = ['quotation_weight', 'quotation_flavour', 'quotation_price', 'quotation_extras', 'quotation_generated', 'quotation_sent'];
const AFTER_SENT = ['quotation_accepted', 'quotation_changes', 'quotation_declined', 'payment_requested', 'payment_failed'];

export const rupees = (n, currency = '₹') => `${currency}${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(Number(n) || 0)}`;
export const kg = (n) => (n ? `${n} kg` : '');

/** The quotation as the customer reads it on WhatsApp. */
export function quoteText(q, lead, currency = '₹') {
  const line = (label, value) => (value ? `${label}: ${value}` : '');
  const price = (label, value) => (value ? `${label}: ${rupees(value, currency)}` : '');
  return [
    `*Quotation ${q.quoteNo}*`,
    lead?.enquiryId ? `Enquiry ID: ${lead.enquiryId}` : '',
    '',
    line('Cake design', q.design || 'As discussed'),
    line('Weight', kg(q.weightKg)),
    line('Flavour', [q.flavour, q.eggless ? 'eggless' : ''].filter(Boolean).join(', ')),
    '',
    price('Cake price', q.cakePrice),
    price('Customisation', q.customisation),
    price('Delivery', q.deliveryCharge),
    q.discount ? `Discount: - ${rupees(q.discount, currency)}` : '',
    q.taxAmount ? `Taxes (${q.taxPercent}%): ${rupees(q.taxAmount, currency)}` : '',
    `*Total: ${rupees(q.total, currency)}*`,
    '',
    `Advance to confirm: ${rupees(q.requiredAdvance, currency)}`,
    `Balance: ${rupees(q.balance, currency)}`,
    q.note ? `\n${q.note}` : '',
  ]
    .filter((text, i, all) => text !== '' || (all[i - 1] !== '' && i > 0))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const FIELDS = ['design', 'weightKg', 'flavour', 'eggless', 'tiers', 'shape', 'cakePrice', 'customisation', 'deliveryCharge', 'discount', 'taxPercent', 'extrasDone', 'advancePercent', 'note', 'validTill'];

/** Saves the salesperson's working. Each part they finish moves the workflow on one step. */
export async function saveQuote(leadId, input, actor) {
  const lead = await Lead.findById(leadId);
  if (!lead) throw httpError(404, 'That lead was not found.');
  if (['won', 'lost'].includes(lead.status)) throw httpError(409, 'This lead is closed, so it cannot get a new quotation.');
  const settings = await ensureSettings();
  let quote = lead.quotation ? await Quotation.findById(lead.quotation) : null;
  if (quote?.status === 'accepted') throw httpError(409, 'The customer accepted this quotation already.');
  // A quotation the customer has seen stays as it was sent; changes make a new one.
  if (!quote || !['draft', 'generated'].includes(quote.status)) {
    const last = quote;
    quote = new Quotation({
      quoteNo: await nextNumber('quotation'),
      lead: lead._id,
      createdBy: actor.by,
      isDemo: Boolean(lead.isDemo),
      advancePercent: settings.bot?.advancePercent || 50,
      taxPercent: settings.bot?.taxPercent || 0,
      ...(last
        ? Object.fromEntries(FIELDS.filter((key) => !['extrasDone', 'validTill'].includes(key)).map((key) => [key, last[key]]))
        : {
            design: lead.cake?.theme || cakeName(lead),
            deliveryCharge: lead.fulfilment === 'delivery' ? settings.website?.deliveryFee || 0 : 0,
          }),
      history: [{ status: 'draft', byName: actor.byName }],
    });
  }
  for (const key of FIELDS) if (input[key] !== undefined) quote.set(key, input[key] === null ? undefined : input[key]);
  if (quote.status === 'generated') quote.status = 'draft';
  await quote.validate();
  if (quote.advancePercent < (settings.bot?.advancePercent || 50)) throw httpError(400, `The advance must be at least ${settings.bot?.advancePercent || 50}%.`);
  await quote.save();

  const reached = [];
  if (quote.weightKg) reached.push('quotation_weight');
  if (quote.weightKg && quote.flavour) reached.push('quotation_flavour');
  if (quote.weightKg && quote.flavour && quote.cakePrice) reached.push('quotation_price');
  if (reached.length === 3 && quote.extrasDone) reached.push('quotation_extras');
  await reachLead(lead._id, reached, {
    set: {
      quotation: quote._id,
      'cake.weightKg': quote.weightKg,
      'cake.flavour': quote.flavour,
      'cake.eggless': quote.eggless,
      'cake.tiers': quote.tiers,
      ...(lead.stage && !['consulting'].includes(lead.stage) ? { stage: 'consulting', status: 'tasting' } : {}),
    },
    clear: [...QUOTE_STEPS.filter((name) => !reached.includes(name)), ...AFTER_SENT, 'lead_not_feasible'],
  });
  return quote;
}

/** "Generate and send": the quotation is final, and the workflow sends it on WhatsApp. */
export async function generateQuote(leadId, actor) {
  const lead = await Lead.findById(leadId);
  const quote = lead?.quotation && (await Quotation.findById(lead.quotation));
  if (!quote) throw httpError(404, 'Fill in the quotation first.');
  if (!['draft', 'generated'].includes(quote.status)) throw httpError(409, 'This quotation was already sent. Change it to make a new one.');
  if (!quote.weightKg) throw httpError(400, 'Enter the cake weight.');
  if (!quote.flavour) throw httpError(400, 'Choose the flavour.');
  if (!(quote.cakePrice > 0)) throw httpError(400, 'Enter the cake price.');
  if (!(quote.total > 0)) throw httpError(400, 'The total must be more than zero.');
  const settings = await ensureSettings();
  quote.set({ status: 'generated', extrasDone: true, validTill: quote.validTill && quote.validTill > new Date() ? quote.validTill : addDays(new Date(), settings.bot?.quoteValidDays || 3) });
  quote.history.push({ status: 'generated', byName: actor.byName });
  await quote.save();
  void audit('quotation.generated', { ...actor, lead: lead._id, quoteNo: quote.quoteNo, total: quote.total });
  await reachLead(lead._id, ['quotation_generated'], {
    activity: [{ text: `Quotation ${quote.quoteNo} ready: ${rupees(quote.total, settings.currency)}`, byName: actor.byName, by: actor.by }],
    // The chat may have no waiting workflow (a lead typed in by hand): the platform then starts one here.
  });
  if (!lead.bot?.linked && lead.phone) await changed({ lead, reached: ['quotation_generated'], data: { start: 'quotation' } });
  return quote;
}

async function currentQuote(leadId, allowed) {
  const lead = await Lead.findById(leadId).lean();
  const quote = lead?.quotation && (await Quotation.findById(lead.quotation));
  if (!quote) throw httpError(409, 'This lead has no quotation.');
  if (!allowed.includes(quote.status)) return { lead, quote, skip: true };
  return { lead, quote, skip: false };
}

export async function markQuoteSent(leadId, byName = 'Vera') {
  const { quote, skip } = await currentQuote(leadId, ['generated']);
  if (!skip) {
    quote.status = 'sent';
    quote.history.push({ status: 'sent', byName });
    await quote.save();
    await setLeadStage(leadId, 'quotation_sent', { byName, note: `Quotation ${quote.quoteNo} sent on WhatsApp`, reach: ['quotation_sent'] });
  }
  return quote;
}

export async function acceptQuote(leadId, { by, byName = 'Customer' } = {}) {
  const { lead, quote, skip } = await currentQuote(leadId, ['generated', 'sent', 'changes', 'declined']);
  if (skip) {
    if (quote.status === 'accepted') return quote;
    throw httpError(409, 'This quotation is not ready to accept.');
  }
  if (quote.validTill && quote.validTill < new Date() && !by) {
    quote.status = 'expired';
    quote.history.push({ status: 'expired', byName });
    await quote.save();
    throw httpError(409, `Quotation ${quote.quoteNo} has expired. Our team will share a new one.`);
  }
  quote.status = 'accepted';
  quote.history.push({ status: 'accepted', byName });
  await quote.save();
  void audit('quotation.accepted', { by, byName, lead: lead._id, quoteNo: quote.quoteNo, total: quote.total });
  await setLeadStage(leadId, 'awaiting_payment', {
    by,
    byName,
    note: `Quotation ${quote.quoteNo} accepted`,
    reach: ['quotation_accepted'],
    set: { paymentStatus: 'awaiting' },
    clear: ['quotation_declined', 'quotation_changes'],
  });
  return quote;
}

/** The customer wants something different: the salesperson talks to them again and makes a new one. */
export async function changeQuote(leadId, { by, byName = 'Customer', note } = {}) {
  const { quote, skip } = await currentQuote(leadId, ['generated', 'sent']);
  if (!skip) {
    quote.status = 'changes';
    quote.history.push({ status: 'changes', byName, note });
    await quote.save();
  }
  await setLeadStage(leadId, 'consulting', {
    by,
    byName,
    note: `Asked for changes to quotation ${quote.quoteNo}${note ? `: ${note}` : ''}`,
    reach: ['quotation_changes'],
    clear: [...QUOTE_STEPS, 'lead_consulted', 'lead_feasible', 'quotation_accepted', 'quotation_declined'],
  });
  return quote;
}

export async function declineQuote(leadId, { by, byName = 'Customer', reason } = {}) {
  const { quote, skip } = await currentQuote(leadId, ['generated', 'sent', 'changes']);
  if (!skip) {
    quote.status = 'declined';
    quote.declineReason = reason;
    quote.history.push({ status: 'declined', byName, note: reason });
    await quote.save();
  }
  await reachLead(leadId, ['quotation_declined'], {
    set: { lostReason: reason || 'Declined the quotation' },
    activity: [{ text: `Declined quotation ${quote.quoteNo}${reason ? `: ${reason}` : ''}`, byName, by }],
  });
  return quote;
}

/** Closes a lead as lost, with the reason. */
export async function loseLead(leadId, { by, byName = 'Vera', reason } = {}) {
  const text = String(reason || 'Enquiry closed').slice(0, 200);
  return setLeadStage(leadId, 'lost', {
    by,
    byName,
    note: `Lost (${text})`,
    reach: ['lead_lost'],
    set: { lostReason: text, paymentStatus: '' },
    unset: { openKey: 1 },
  });
}
