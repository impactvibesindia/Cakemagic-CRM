import { Customer } from '../models/Customer.js';
import { Lead } from '../models/Lead.js';
import { Order } from '../models/Order.js';
import { Payment } from '../models/Payment.js';
import { Quotation } from '../models/Quotation.js';
import { Store } from '../models/Store.js';
import { SupportTask } from '../models/Work.js';
import { User } from '../models/User.js';
import { assignLead } from './assign.js';
import { httpError, phoneKey } from './http.js';
import { ORDER_ACTIONS, orderAction } from './orderFlow.js';
import { failPayment, requestPayment, settlePayment } from './payments.js';
import { reachLead } from './progress.js';
import { acceptQuote, generateQuote, loseLead, saveQuote } from './quotes.js';

// "Test chat" in the Chatbot Builder uses the real CRM with records marked as test. They never reach
// the payment gateway, nobody is notified, reports leave them out, and they are removed afterwards.

const TESTER = { _id: undefined, name: 'Test', role: 'admin' };
const ACTOR = { byName: 'Test' };

const SAMPLE = { weightKg: 1.5, flavour: 'Chocolate Truffle', cakePrice: 1500, customisation: 300, extrasDone: true };

async function anyone() {
  const user = await User.findOne({ active: true }).sort({ createdAt: 1 }).select('_id').lean();
  if (!user) throw httpError(409, 'Add a team member first.');
  return String(user._id);
}

/** Does what a staff member (or the gateway) would do at this point, for a test lead only. */
export async function testReach({ leadId, orderId, event }) {
  const lead = leadId ? await Lead.findById(leadId) : null;
  const order = orderId ? await Order.findById(orderId) : lead?.order ? await Order.findById(lead.order) : null;
  if (!lead?.isDemo && !order?.isDemo) throw httpError(403, 'Only test records can be moved this way.');

  if (event === 'lead_assigned') return assignLead(lead._id, await anyone(), { how: 'test', byName: 'Test' });
  if (event.startsWith('quotation_') && ['weight', 'flavour', 'price', 'extras', 'generated'].includes(event.slice(10))) {
    const keys = { weight: ['weightKg'], flavour: ['weightKg', 'flavour'], price: ['weightKg', 'flavour', 'cakePrice'] }[event.slice(10)] || Object.keys(SAMPLE);
    await saveQuote(lead._id, Object.fromEntries(keys.map((key) => [key, SAMPLE[key]])), ACTOR);
    if (event === 'quotation_generated') await generateQuote(lead._id, ACTOR);
    return null;
  }
  if (event === 'quotation_accepted') return acceptQuote(lead._id, { by: undefined, byName: 'Test' });
  if (event === 'lead_lost') return loseLead(lead._id, { byName: 'Test', reason: 'Closed in the test' });
  if (event === 'payment_verified' || event === 'payment_balance_cleared') {
    const payment = order && order.total > order.amountPaid ? await requestPayment({ orderId: order._id, purpose: 'balance', byName: 'Test' }) : await requestPayment({ leadId: lead._id, purpose: 'advance', byName: 'Test' });
    return settlePayment(payment._id, { how: 'test', byName: 'Test', method: 'upi' });
  }
  if (event === 'payment_failed') {
    const payment = await Payment.findOne({ lead: lead._id, status: 'pending' }).sort({ createdAt: -1 });
    return payment ? failPayment(payment._id, 'Declined in the test') : reachLead(lead._id, ['payment_failed']);
  }
  if (order) {
    const pickup = order.fulfilment === 'pickup';
    const action =
      { pickup_arrived: 'arrived', delivery_arrived: 'arrived', pickup_verified: 'verify', pickup_handed_over: 'hand_over', delivery_confirmed: 'hand_over', order_completed: 'hand_over', production_rework_done: 'send_quality' }[event] ||
      Object.keys(ORDER_ACTIONS).find((key) => ORDER_ACTIONS[key].reach?.includes(event));
    if (action) return orderAction(order._id, action, { user: TESTER, body: { user: await anyone(), note: 'Test', code: pickup ? order.orderNo : undefined } });
    if (event === 'production_due') {
      const { reachOrder } = await import('./progress.js');
      return reachOrder(order._id, ['production_due'], { alone: true });
    }
  }
  if (!lead) throw httpError(400, 'That step cannot be tested here.');
  return reachLead(lead._id, [event], { alone: !['lead_reviewed', 'lead_consulted', 'lead_feasible'].includes(event), clear: event === 'lead_feasible' ? ['lead_not_feasible'] : event === 'lead_not_feasible' ? ['lead_feasible'] : [] });
}

/** A website order for the test lead, made from a small sample cart. */
export async function testWebsiteOrder({ leadId }) {
  const lead = await Lead.findById(leadId);
  if (!lead?.isDemo) throw httpError(403, 'Only test records can be moved this way.');
  const { nextOrderNo } = await import('../models/Counter.js');
  const customer = (await Customer.findOne({ phoneKey: lead.phoneKey })) || (await Customer.create({ name: lead.name, phone: lead.phone, isDemo: true, source: 'website' }));
  const store = await Store.findOne({ active: true }).select('_id').lean();
  const order = await Order.create({
    orderNo: await nextOrderNo(),
    customer: customer._id,
    customerName: lead.name,
    phone: lead.phone,
    items: [{ name: 'Test cake (1 kg)', quantity: 1, unitPrice: 900, weightKg: 1 }],
    occasion: 'other',
    fulfilment: 'pickup',
    store: store?._id,
    dueAt: new Date(Date.now() + 86400000),
    source: 'website',
    status: 'placed',
    statusHistory: [{ status: 'placed', byName: 'Test' }],
    lead: lead._id,
    isDemo: true,
  });
  await reachLead(lead._id, ['website_opened', 'website_cart', 'website_checkout'], { set: { order: order._id } });
  return order;
}

/** Removes the records of one test chat. */
export async function clearTest(phone) {
  const key = phoneKey(phone);
  const leads = await Lead.find({ phoneKey: key, isDemo: true, 'bot.linked': false }).select('_id').lean();
  const ids = leads.map((l) => l._id);
  const orders = await Order.find({ lead: { $in: ids }, isDemo: true }).select('_id').lean();
  const orderIds = orders.map((o) => o._id);
  await Promise.all([
    Payment.deleteMany({ isDemo: true, $or: [{ lead: { $in: ids } }, { order: { $in: orderIds } }] }),
    Quotation.deleteMany({ isDemo: true, lead: { $in: ids } }),
    SupportTask.deleteMany({ order: { $in: orderIds } }),
    Order.deleteMany({ _id: { $in: orderIds } }),
    Lead.deleteMany({ _id: { $in: ids } }),
    Customer.deleteMany({ phoneKey: key, isDemo: true }),
  ]);
  return ids.length;
}
