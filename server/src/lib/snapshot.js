import { LEAD_STAGES, OCCASION_LABELS, ORDER_STAGES, ORDER_TYPES } from '../constants.js';
import { Lead } from '../models/Lead.js';
import { Order } from '../models/Order.js';
import { Payment } from '../models/Payment.js';
import { Quotation } from '../models/Quotation.js';
import { ensureSettings } from '../models/Setting.js';
import { Store } from '../models/Store.js';
import { User } from '../models/User.js';
import { stageOf } from './orderFlow.js';
import { quoteText, rupees } from './quotes.js';
import { shapeText } from './storefront.js';
import { activeStores, clock, mapsLink, niceDate, niceTime, storeHours } from './slots.js';

// One picture of a lead, its quotation, payment and order, as plain values the WhatsApp workflow can
// put in a message. Every value is read from the database at that moment.

export const occasionLabel = (lead) => lead.occasionText || OCCASION_LABELS[lead.occasion] || '';

export const cakeLine = (order) =>
  order.items
    .map((i) => {
      const details = [i.flavour, i.weightKg ? `${i.weightKg} kg` : '', i.eggless ? 'eggless' : '', i.cakeType, i.cakeCategory === 'Regular Cakes' ? '' : i.cakeCategory, shapeText(i)].filter(Boolean).join(', ');
      return `${i.quantity > 1 ? `${i.quantity} × ` : ''}${i.name}${details ? ` (${details})` : ''}`;
    })
    .join('; ');

// What the customer should read for where their order is.
export function orderStatusText(order) {
  if (order.status === 'cancelled') return 'Cancelled';
  if (order.status === 'placed') return 'Received, waiting for our confirmation';
  const pickup = order.fulfilment === 'pickup';
  return {
    confirmed: 'Confirmed',
    chef_assigned: 'Confirmed, with our chef',
    in_preparation: 'Being prepared',
    decoration: 'Being decorated',
    quality_check: 'In quality check',
    rework: 'Being finished',
    packing: 'Being packed',
    ready: pickup ? 'Ready for pickup' : 'Ready, going out for delivery soon',
    out_for_delivery: 'Out for delivery',
    arrived: pickup ? 'Being handed over' : 'Out for delivery',
    completed: pickup ? 'Picked up' : 'Delivered',
  }[stageOf(order)] || ORDER_STAGES[stageOf(order)]?.label || order.status;
}

export async function storeVars(id) {
  const store = id ? await Store.findById(id).lean() : (await activeStores())[0];
  if (!store) return {};
  return {
    store_id: String(store._id),
    store_name: store.name,
    store_address: store.address || '',
    store_map: store.mapUrl || mapsLink({ lat: store.lat, lng: store.lng }, store.address) || '',
    store_phone: store.phone || '',
    store_hours: storeHours(store),
  };
}

export function orderVars(order, currency = '₹') {
  const balance = Math.max(0, Math.round((order.total - order.amountPaid) * 100) / 100);
  return {
    order_id: order.orderNo,
    order_ref: String(order._id),
    order_status: orderStatusText(order),
    order_stage: stageOf(order) || order.status,
    cake_details: cakeLine(order),
    fulfilment: order.fulfilment,
    fulfilment_text: order.fulfilment === 'pickup' ? 'Store Pickup' : 'Home Delivery',
    required_date_text: niceDate(new Date(order.dueAt)),
    required_time_text: niceTime(clock(new Date(order.dueAt))),
    due_at: new Date(order.dueAt).toISOString(),
    order_total: rupees(order.total, currency),
    paid_total: rupees(order.amountPaid, currency),
    balance: balance,
    balance_text: balance > 0 ? rupees(balance, currency) : 'Nothing due',
    payment_status: order.paymentStatus,
  };
}

/** { milestones, vars, lead, order } for a lead (and its order) or an order alone. */
export async function snapshot({ lead: leadId, order: orderId } = {}) {
  let order = orderId ? await Order.findById(orderId).lean() : null;
  const lead = leadId || order?.lead ? await Lead.findById(leadId || order.lead).lean() : null;
  if (!order && lead?.order) order = await Order.findById(lead.order).lean();
  if (!lead && !order) return null;
  const settings = await ensureSettings();
  const currency = settings.currency || '₹';
  const [quote, seller, payment, shop, rider] = await Promise.all([
    lead?.quotation ? Quotation.findById(lead.quotation).lean() : null,
    lead?.assignedTo ? User.findById(lead.assignedTo).select('name phone email').lean() : null,
    Payment.findOne(order ? { order: order._id } : { lead: lead._id }).sort({ createdAt: -1 }).lean(),
    storeVars(order?.store || lead?.store),
    order?.deliveryPerson ? User.findById(order.deliveryPerson).select('name phone').lean() : null,
  ]);
  const vars = { ...shop };
  if (lead) {
    Object.assign(vars, {
      lead_id: String(lead._id),
      lead_stage: LEAD_STAGES[lead.stage]?.label || lead.status,
      enquiry_id: lead.enquiryId || '',
      customer_name: lead.name || '',
      occasion: occasionLabel(lead),
      order_type: ORDER_TYPES[lead.orderType] || '',
      images_count: lead.images?.length || 0,
      salesperson_name: seller?.name || '',
      salesperson_phone: seller?.phone || '',
      salesperson_email: seller?.email || '',
      payment_status: lead.paymentStatus || '',
      alternative_design: lead.alternative || '',
      delivery_address: lead.address || '',
      receiver_name: lead.receiverName || '',
      receiver_phone: lead.receiverPhone || '',
    });
    if (lead.fulfilment) Object.assign(vars, { fulfilment: lead.fulfilment, fulfilment_text: lead.fulfilment === 'pickup' ? 'Store Pickup' : 'Home Delivery' });
    if (lead.dueAt) {
      Object.assign(vars, {
        required_date_text: niceDate(lead.dueAt),
        required_time_text: niceTime(clock(lead.dueAt)),
        due_at: lead.dueAt.toISOString(),
      });
    }
  }
  if (quote) {
    Object.assign(vars, {
      quotation_id: quote.quoteNo,
      quotation_text: quoteText(quote, lead, currency),
      quotation_total: rupees(quote.total, currency),
      required_advance: rupees(quote.requiredAdvance, currency),
      quotation_balance: rupees(quote.balance, currency),
      advance_percent: quote.advancePercent,
      quotation_valid_till: quote.validTill ? niceDate(quote.validTill) : '',
    });
  }
  if (payment) Object.assign(vars, { payment_id: payment.payNo, payment_amount: rupees(payment.amount, currency), payment_link: payment.shortUrl || '', payment_problem: payment.failReason || '' });
  if (order) Object.assign(vars, orderVars(order, currency), { delivery_person: rider?.name || '', delivery_person_phone: rider?.phone || '', delivery_address: order.address || vars.delivery_address || '' });
  return { milestones: { ...(lead?.milestones || {}), ...(order?.milestones || {}) }, vars, lead, order, quote, payment, settings };
}

/** The enquiry written out for the customer to check, with "Not shared" only where nothing was given. */
export function enquirySummary(lead, store) {
  const rows = [
    ['Customer Name', lead.name],
    ['Occasion', occasionLabel(lead)],
    ['Order Type', ORDER_TYPES[lead.orderType] || ORDER_TYPES.custom],
    ['Reference Image', lead.images?.length ? `Attached (${lead.images.length})` : 'Not Attached'],
    ['Fulfilment Method', lead.fulfilment === 'pickup' ? `Store Pickup${store?.store_name ? `, ${store.store_name}` : ''}` : 'Home Delivery'],
    ['Required Date', lead.dueAt ? niceDate(lead.dueAt) : ''],
    ['Required Time', lead.dueAt ? niceTime(clock(lead.dueAt)) : ''],
    ...(lead.fulfilment === 'delivery' ? [['Delivery Address', lead.address], ['Receiver', [lead.receiverName, lead.receiverPhone].filter(Boolean).join(', ')]] : []),
    ['Message on Cake', lead.cakeMessage || 'No Message'],
    ['Additional Instructions', lead.instructions || 'None'],
  ];
  return rows.map(([label, value]) => `*${label}:* ${value || 'Not shared'}`).join('\n');
}
