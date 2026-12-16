import { config } from '../config.js';
import { nextNumber, nextOrderNo } from '../models/Counter.js';
import { Customer } from '../models/Customer.js';
import { Lead } from '../models/Lead.js';
import { Order } from '../models/Order.js';
import { Payment } from '../models/Payment.js';
import { Quotation } from '../models/Quotation.js';
import { ensureSettings, Setting } from '../models/Setting.js';
import { audit } from '../models/Work.js';
import { httpError, noonOf, phoneKey } from './http.js';
import { notify, peopleFor } from './live.js';
import { reachLead, reachOrder, setLeadStage } from './progress.js';
import { cakeName, rupees } from './quotes.js';

// Money. A payment counts only when the gateway says so (its signed message, or our own check of the
// link) or when a staff member confirms the money arrived. An order is made from an accepted
// quotation once the agreed advance is in, and only one order can ever come from one quotation.

const round = (n) => Math.round((Number(n) || 0) * 100) / 100;
// Tests point this at a local stand-in; the live server always talks to Razorpay itself.
const GATEWAY = (!config.isProd && process.env.RAZORPAY_API_BASE) || 'https://api.razorpay.com/v1/';

export async function gatewayReady(settings) {
  const s = settings || (await ensureSettings({ secrets: true }));
  return s.pay?.provider === 'razorpay' && Boolean(s.pay.keyId && s.payKeySecret);
}

export async function razorpay(settings, path, { method = 'GET', body } = {}) {
  let res;
  let data;
  try {
    res = await fetch(new URL(path, GATEWAY), {
      method,
      redirect: 'error',
      headers: {
        Authorization: `Basic ${Buffer.from(`${settings.pay.keyId}:${settings.payKeySecret}`).toString('base64')}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    data = await res.json().catch(() => null);
  } catch {
    throw httpError(502, 'The payment gateway did not respond. Try again.');
  }
  if (!res.ok) throw httpError(502, `The payment gateway refused: ${String(data?.error?.description || res.status).slice(0, 200)}`);
  return data;
}

const orderDue = (order) => round(Math.max(0, order.total - order.amountPaid));

async function amountFor({ lead, quotation, order, purpose }) {
  if (order) {
    const due = orderDue(order);
    if (due <= 0) throw httpError(409, 'Nothing is due on this order.');
    return due;
  }
  if (!quotation || quotation.status !== 'accepted') throw httpError(409, 'The quotation has to be accepted before payment.');
  const paid = (await Payment.find({ quotation: quotation._id, status: 'paid' }).select('amount').lean()).reduce((sum, p) => sum + p.amount, 0);
  const left = round(quotation.total - paid);
  if (left <= 0) throw httpError(409, 'This quotation is already paid.');
  const advance = round(quotation.requiredAdvance - paid);
  return purpose === 'full' || advance <= 0 ? left : Math.min(left, advance);
}

/** Makes (or returns the still open) payment request for a lead or an order, with a link when a gateway is connected. */
export async function requestPayment({ leadId, orderId, purpose = 'advance', by, byName = 'Vera' }) {
  const settings = await ensureSettings({ secrets: true });
  const order = orderId ? await Order.findById(orderId) : null;
  const lead = await Lead.findById(leadId || order?.lead).lean();
  const quotation = !order && lead?.quotation ? await Quotation.findById(lead.quotation) : null;
  const amount = await amountFor({ lead, quotation, order, purpose });
  if (amount < 1) throw httpError(400, 'The amount must be at least 1.');
  // A test run never asks the real gateway for money.
  const test = Boolean(lead?.isDemo || order?.isDemo);
  const online = !test && (await gatewayReady(settings));
  const gateway = online ? 'razorpay' : 'manual';
  const scope = order ? { order: order._id } : { quotation: quotation._id };

  const open = await Payment.find({ ...scope, status: 'pending' }).sort({ createdAt: -1 });
  const same = open.find((p) => p.amount === amount && p.purpose === purpose && p.gateway === gateway && (!online || (p.shortUrl && (!p.expiresAt || p.expiresAt > new Date(Date.now() + 3600000)))));
  if (same) return same;

  const payment = new Payment({ payNo: await nextNumber('payment'), lead: lead?._id, ...scope, purpose, amount, gateway, isDemo: test });
  if (online) {
    const expiresAt = new Date(Date.now() + 7 * 86400000);
    const link = await razorpay(settings, 'payment_links', {
      method: 'POST',
      body: {
        amount: Math.round(amount * 100),
        currency: 'INR',
        accept_partial: false,
        description: `${settings.bakeryName} ${order ? order.orderNo : quotation.quoteNo} (${purpose === 'full' ? 'full payment' : purpose})`.slice(0, 200),
        reference_id: payment.payNo,
        expire_by: Math.floor(expiresAt.getTime() / 1000),
        customer: { name: (lead?.name || order?.customerName || '').slice(0, 100) || undefined, contact: lead?.phone || order?.phone || undefined },
        notify: { sms: false, email: false },
        reminder_enable: false,
        notes: { payNo: payment.payNo },
      },
    });
    if (!link?.id || !link.short_url) throw httpError(502, 'The payment gateway did not return a link.');
    Object.assign(payment, { linkId: link.id, shortUrl: link.short_url, expiresAt });
  }
  await payment.save();
  // One open request at a time: an older link for another amount is closed.
  for (const old of open) {
    old.status = 'cancelled';
    await old.save();
    if (old.linkId && online) await razorpay(settings, `payment_links/${encodeURIComponent(old.linkId)}/cancel`, { method: 'POST' }).catch(() => {});
  }
  if (lead) {
    await reachLead(lead._id, ['payment_requested'], {
      clear: ['payment_failed'],
      set: { paymentStatus: order ? lead.paymentStatus : 'awaiting' },
      activity: [{ text: `Payment ${payment.payNo} requested: ${rupees(amount, settings.currency)}`, byName, by }],
    });
  }
  return payment;
}

async function customerFor(lead) {
  let customer = lead.customer ? await Customer.findById(lead.customer) : null;
  if (!customer && lead.phoneKey) customer = await Customer.findOne({ phoneKey: lead.phoneKey });
  if (!customer) customer = await Customer.create({ name: lead.name, phone: lead.phone, email: lead.email, source: lead.source, isDemo: Boolean(lead.isDemo) });
  // The bot first saves people under their WhatsApp name; the name they typed is better.
  else if (lead.name && customer.name !== lead.name && customer.tags?.includes('WhatsApp contact')) {
    customer.name = lead.name;
    await customer.save();
  }
  return customer;
}

/** The order of a lead whose advance is in. Asked twice, it gives the same order. */
export async function ensureOrder(leadId) {
  const lead = await Lead.findById(leadId);
  if (!lead) throw httpError(404, 'That lead was not found.');
  if (lead.order) {
    const known = await Order.findById(lead.order);
    if (known) return known;
  }
  const quote = lead.quotation && (await Quotation.findById(lead.quotation));
  if (!quote || quote.status !== 'accepted') throw httpError(409, 'The quotation is not accepted yet.');
  const paid = await Payment.find({ quotation: quote._id, status: 'paid' }).lean();
  const sum = round(paid.reduce((total, p) => total + p.amount, 0));
  if (sum + 0.009 < quote.requiredAdvance) throw httpError(409, 'The advance has not been verified yet, so there is no order.');
  const customer = await customerFor(lead);
  let order = await Order.findOne({ quotation: quote._id });
  if (!order) {
    const note = [
      lead.instructions,
      quote.customisation ? `Customisation included: ${rupees(quote.customisation)}` : '',
      quote.note,
    ].filter(Boolean);
    try {
      order = await Order.create({
        orderNo: await nextOrderNo(),
        quotation: quote._id,
        enquiryId: lead.enquiryId,
        customer: customer._id,
        customerName: lead.name,
        phone: lead.phone,
        items: [
          {
            name: (quote.design || cakeName(lead)).slice(0, 120),
            flavour: quote.flavour,
            weightKg: quote.weightKg,
            eggless: quote.eggless,
            tiers: quote.tiers,
            shape: quote.shape,
            quantity: 1,
            unitPrice: round((quote.cakePrice || 0) + (quote.customisation || 0)),
            messageOnCake: lead.cakeMessage?.slice(0, 120),
          },
        ],
        occasion: lead.occasion,
        fulfilment: lead.fulfilment || 'pickup',
        store: lead.store,
        dueAt: lead.dueAt || noonOf(lead.eventDate) || new Date(Date.now() + 86400000),
        address: lead.fulfilment === 'delivery' ? lead.address : undefined,
        location: lead.location,
        receiverName: lead.receiverName,
        receiverPhone: lead.receiverPhone,
        deliveryCharge: quote.deliveryCharge,
        discount: quote.discount,
        taxAmount: quote.taxAmount,
        designNotes: note.join('\n').slice(0, 2000),
        images: lead.images,
        voiceNotes: lead.voiceNotes,
        source: lead.source,
        lead: lead._id,
        isDemo: Boolean(lead.isDemo),
        salesperson: lead.assignedTo,
        status: 'accepted',
        stage: 'confirmed',
        statusHistory: [{ status: 'accepted', byName: 'Payment verified' }],
        stageHistory: [{ stage: 'confirmed', label: 'Order confirmed', byName: 'Payment verified' }],
        payments: paid.map((p) => ({ amount: p.amount, method: methodOf(p), note: p.purpose === 'full' ? 'Full payment' : 'Advance', at: p.paidAt, by: p.verifiedBy, byName: p.verifiedByName || 'Payment gateway', ref: p.payNo })),
        milestones: { order_created: new Date(), ...(lead.voiceNotes?.length ? {} : { production_voice_reviewed: new Date() }) },
      });
    } catch (err) {
      if (err?.code !== 11000) throw err;
      order = await Order.findOne({ quotation: quote._id });
    }
    void audit('order.created', { lead: lead._id, order: order._id, orderNo: order.orderNo, total: order.total });
  }
  await Payment.updateMany({ quotation: quote._id, status: 'paid' }, { $set: { order: order._id } });
  if (String(lead.order || '') !== String(order._id)) {
    await setLeadStage(lead._id, 'converted', {
      note: `Order ${order.orderNo} confirmed`,
      byName: 'Payment verified',
      reach: ['payment_verified', 'order_created'],
      set: { order: order._id, customer: customer._id, paymentStatus: order.paymentStatus === 'paid' ? 'paid' : 'partial' },
      unset: { openKey: 1 },
      clear: ['payment_failed'],
    });
    if (order.paymentStatus === 'paid') await reachOrder(order._id, ['payment_balance_cleared'], { alone: true, quiet: true });
    const people = lead.isDemo ? [] : await peopleFor(['orders', 'store-manager']);
    if (!lead.isDemo) await notify([...people.map((p) => p._id), lead.assignedTo], { title: `New order ${order.orderNo}`, body: `${order.customerName}: payment verified.`, ref: { type: 'order', id: order._id } });
  }
  return order;
}

const methodOf = (payment) => (['cash', 'upi', 'card', 'bank', 'other'].includes(payment.method) ? payment.method : /card/.test(payment.method || '') ? 'card' : /bank|netbank/.test(payment.method || '') ? 'bank' : 'upi');

// Puts verified money where it belongs. Safe to run again after a crash.
async function applyPaid(payment) {
  if (payment.order) {
    const order = await Order.findById(payment.order);
    if (order) {
      // The money goes on the order once; what follows is done again if a restart came in between.
      if (!order.payments.some((p) => p.ref === payment.payNo)) {
        order.payments.push({ amount: payment.amount, method: methodOf(payment), note: payment.purpose === 'website' ? 'Paid online' : payment.purpose === 'balance' ? 'Balance' : 'Payment', by: payment.verifiedBy, byName: payment.verifiedByName || 'Payment gateway', ref: payment.payNo, at: payment.paidAt });
        if (order.status === 'placed') {
          order.status = 'accepted';
          order.stage = 'confirmed';
          order.statusHistory.push({ status: 'accepted', byName: 'Payment verified' });
          order.stageHistory.push({ stage: 'confirmed', label: 'Order confirmed', byName: 'Payment verified' });
        }
        await order.save();
      }
      const cleared = order.paymentStatus === 'paid';
      // The lead first: nobody may see a confirmed order whose lead is still open.
      if (order.lead) {
        const lead = await Lead.findById(order.lead).select('status').lean();
        const set = { paymentStatus: cleared ? 'paid' : 'partial', order: order._id, customer: order.customer };
        if (lead?.status === 'won') await reachLead(order.lead, ['payment_verified'], { set });
        else await setLeadStage(order.lead, 'converted', { note: `Order ${order.orderNo} paid`, byName: 'Payment verified', reach: ['payment_verified', 'order_created'], set, unset: { openKey: 1 }, clear: ['payment_failed'] });
      }
      await reachOrder(order._id, ['order_created', ...(cleared ? ['payment_balance_cleared'] : [])], { alone: true });
    }
  } else if (payment.quotation && payment.lead) {
    const quote = await Quotation.findById(payment.quotation).lean();
    const sum = (await Payment.find({ quotation: payment.quotation, status: 'paid' }).select('amount').lean()).reduce((total, p) => total + p.amount, 0);
    if (quote && sum + 0.009 >= quote.requiredAdvance) await ensureOrder(payment.lead);
    else await reachLead(payment.lead, ['payment_partial'], { set: { paymentStatus: 'partial' } });
  }
  await Payment.updateOne({ _id: payment._id }, { $set: { appliedAt: new Date() } });
}

/** Marks a payment as received, once. A second message about the same payment changes nothing. */
export async function settlePayment(id, { how, gatewayPaymentId, method, by, byName, note, at } = {}) {
  let payment;
  try {
    payment = await Payment.findOneAndUpdate(
      { _id: id, status: { $ne: 'paid' } },
      { $set: { status: 'paid', verifiedHow: how, paidAt: at || new Date(), ...(gatewayPaymentId ? { gatewayPaymentId } : {}), ...(method ? { method } : {}), ...(by ? { verifiedBy: by } : {}), ...(byName ? { verifiedByName: byName } : {}), ...(note ? { note } : {}) }, $unset: { failReason: 1 } },
      { returnDocument: 'after' }
    );
  } catch (err) {
    if (err?.code === 11000) return { payment: await Payment.findOne({ gatewayPaymentId }), duplicate: true };
    throw err;
  }
  if (!payment) return { payment: await Payment.findById(id), duplicate: true };
  void audit('payment.verified', { by, byName: byName || 'Payment gateway', lead: payment.lead, order: payment.order, payNo: payment.payNo, amount: payment.amount, how });
  const settings = await ensureSettings();
  if (payment.lead) {
    await reachLead(payment.lead, [], {
      quiet: true,
      activity: [{ text: `Payment ${payment.payNo} received: ${rupees(payment.amount, settings.currency)} (${how === 'staff' ? `checked by ${byName}` : 'payment gateway'})`, byName: byName || 'Payment gateway', by }],
    });
  }
  await applyPaid(payment);
  return { payment: await Payment.findById(payment._id), duplicate: false };
}

/** An attempt that did not go through. The link stays open, so the customer can try again. */
export async function failPayment(id, reason) {
  const payment = await Payment.findOneAndUpdate({ _id: id, status: 'pending' }, { $set: { failReason: String(reason || 'The payment did not go through.').slice(0, 300) } }, { returnDocument: 'after' });
  if (!payment) return null;
  if (payment.lead) await reachLead(payment.lead, ['payment_failed'], { set: { paymentStatus: 'failed' }, activity: [{ text: `Payment ${payment.payNo} failed: ${payment.failReason}`, byName: 'Payment gateway' }] });
  return payment;
}

/** Asks the gateway about links still open, in case its own message did not reach us. */
export async function checkPayments() {
  const settings = await ensureSettings({ secrets: true });
  if (await gatewayReady(settings)) {
    const open = await Payment.find({ gateway: 'razorpay', status: 'pending', linkId: { $ne: null }, $or: [{ checkedAt: null }, { checkedAt: { $lt: new Date(Date.now() - 110000) } }] })
      .sort({ checkedAt: 1 })
      .limit(20);
    for (const payment of open) {
      try {
        const link = await razorpay(settings, `payment_links/${encodeURIComponent(payment.linkId)}`);
        await Payment.updateOne({ _id: payment._id }, { $set: { checkedAt: new Date() } });
        if (link?.status === 'paid') {
          const done = (link.payments || []).find((p) => p.status === 'captured') || link.payments?.[0];
          await settlePayment(payment._id, { how: 'gateway-check', gatewayPaymentId: done?.payment_id, method: done?.method });
        } else if (['expired', 'cancelled'].includes(link?.status)) await Payment.updateOne({ _id: payment._id, status: 'pending' }, { $set: { status: link.status } });
      } catch (err) {
        console.error(`[payments] ${payment.payNo} could not be checked: ${err.message}`);
      }
    }
  }
  // Money verified just before a restart still reaches its order.
  const half = await Payment.find({ status: 'paid', appliedAt: null, paidAt: { $lt: new Date(Date.now() - 20000) } }).limit(20);
  for (const payment of half) await applyPaid(payment).catch((err) => console.error(`[payments] ${payment.payNo} could not be applied: ${err.message}`));
}

/** Razorpay's signed message (routes/payments.js checked the signature). */
export async function gatewayEvent(body) {
  await Setting.updateOne({ _id: 'bakery' }, { $set: { 'pay.lastEventAt': new Date() } });
  const link = body?.payload?.payment_link?.entity;
  const paid = body?.payload?.payment?.entity;
  const payNo = link?.reference_id || paid?.notes?.payNo;
  const payment = link?.id ? await Payment.findOne({ linkId: link.id }) : payNo ? await Payment.findOne({ payNo: String(payNo) }) : null;
  if (!payment) return 'not ours';
  if (body.event === 'payment_link.paid') {
    if (Math.round(payment.amount * 100) !== Number(link.amount_paid ?? link.amount)) return 'amount differs';
    await settlePayment(payment._id, { how: 'webhook', gatewayPaymentId: paid?.id, method: paid?.method });
    return 'paid';
  }
  if (body.event === 'payment.failed') {
    await failPayment(payment._id, paid?.error_description);
    return 'failed';
  }
  if (['payment_link.expired', 'payment_link.cancelled'].includes(body.event)) {
    await Payment.updateOne({ _id: payment._id, status: 'pending' }, { $set: { status: body.event.endsWith('expired') ? 'expired' : 'cancelled' } });
    return 'closed';
  }
  return 'ignored';
}
