import { Order } from '../models/Order.js';
import { ensureSettings } from '../models/Setting.js';
import { kgLabel } from './cakeOptions.js';
import { noteOrderMessage, queueOrderMessage, sendSigned } from './outbox.js';
import { rupees } from './quotes.js';
import { clock, niceDate, niceTime } from './slots.js';
import { shapeText } from './storefront.js';

// A website or staff-created order, sent to the customer's phone on WhatsApp with a link to the order's
// page. The words are put together here from the saved order; the WhatsApp platform sends them.

const short = (value, max) => {
  const said = String(value || '').replace(/\s+/g, ' ').trim();
  return said.length > max ? `${said.slice(0, max - 1).trimEnd()}…` : said;
};

/** Whether order details are sent to customers: connected, switched on, and the website is known. */
export const orderMessagesOn = (settings) => Boolean(settings.bot?.connectedAt && settings.bot.callbackUrl && settings.bot.websiteUrl && settings.bot.orderMessages !== false);

// What the customer chose for one cake, for example "Red Velvet, 500 g, Eggless, Heart shape".
function choices(item) {
  const cake = Boolean(item.cakeType || item.cakeCategory || item.flavour);
  const shape = shapeText(item).replace(/^(\w+)\b(?! shape)/, '$1 shape');
  return [item.flavour, item.weightKg ? kgLabel(item.weightKg) : '', item.eggless ? 'Eggless' : cake ? 'With egg' : '', item.cakeType, item.cakeCategory, shape].filter(Boolean).join(', ');
}
function cakeLines(item, currency) {
  return [
    `*${item.quantity} × ${item.name}* – ${rupees(item.unitPrice * item.quantity, currency)}`,
    choices(item),
    item.designNote ? `Design: ${short(item.designNote, 100)}` : '',
    item.messageOnCake ? `Message on the cake: “${item.messageOnCake}”` : '',
  ].filter(Boolean).join('\n');
}

// All cakes on one line, for the approved message: WhatsApp allows no line breaks in its blanks.
const cakesInOneLine = (order) =>
  order.items
    .map((item) => {
      const details = [choices(item), item.designNote && `design: ${short(item.designNote, 80)}`, item.messageOnCake && `message “${item.messageOnCake}”`].filter(Boolean).join(', ');
      return `${item.quantity} × ${item.name}${details ? ` (${details})` : ''}`;
    })
    .join('; ');

/** Everything the two versions of the message need. WhatsApp allows 1,024 characters in the full one. */
export function orderMessage(order, settings) {
  const currency = settings.currency || '₹';
  const pickup = order.fulfilment === 'pickup';
  const due = new Date(order.dueAt);
  const when = `${niceDate(due)}, ${niceTime(clock(due))}`;
  const owed = Math.max(0, Math.round((order.total - order.amountPaid) * 100) / 100);
  // An order that came through Vera's link is paid in that chat, so the message does not name a moment.
  const payment = owed ? `${rupees(owed, currency)} to pay${order.lead ? '' : pickup ? ' at pickup' : ' on delivery'}` : 'Paid';
  const place = pickup ? `Pickup from our shop${settings.address ? `, ${settings.address}` : ''}` : `Home delivery to ${order.address || 'your address'}`;
  const page = `${order.orderNo}?phone=${encodeURIComponent(String(order.phone || '').replace(/\D/g, '').slice(-10))}`;
  const extras = [
    order.discount > 0 ? `Discount: -${rupees(order.discount, currency)}` : '',
    pickup ? '' : `Delivery charge: ${order.deliveryCharge > 0 ? rupees(order.deliveryCharge, currency) : 'Free'}`,
  ].filter(Boolean);
  const write = (cakes, more) =>
    [
      `Hi ${short(order.customerName, 40) || 'there'}, thank you for your order with ${settings.bakeryName || 'Cake Magic'}! ${order.status === 'accepted' ? 'Your order is confirmed.' : 'We have received it and will confirm it soon.'}`,
      `*Order ID: ${order.orderNo}*`,
      ...cakes,
      more ? `+ ${more} more ${more === 1 ? 'item' : 'items'} on your order page` : '',
      `*${pickup ? 'Pickup' : 'Delivery'}:* ${when}\n${short(place, 160)}`,
      [...extras, `*Total: ${rupees(order.total, currency)}*`, `Payment: ${payment}`].join('\n'),
      'Tap below to see your order on our website.',
    ].filter(Boolean).join('\n\n');
  const cakes = order.items.map((item) => cakeLines(item, currency));
  let shown = cakes.length;
  let text = write(cakes, 0);
  while (text.length > 1000 && shown > 1) text = write(cakes.slice(0, --shown), cakes.length - shown);
  return {
    customer_name: short(order.customerName, 40) || 'there',
    order_id: order.orderNo,
    items: short(cakesInOneLine(order), 320),
    when,
    place: short(place, 160),
    total: rupees(order.total, currency),
    payment,
    text: text.slice(0, 1024),
    link: `${String(settings.bot?.websiteUrl || '').replace(/\/+$/, '')}/order/${page}`,
    link_end: page,
    remarks: order.remarks || '',
    attachments: (order.customerAttachments || []).map(file => ({ file: String(file.file), kind: file.kind, fileName: file.fileName })),
  };
}

/** Sends the order to its customer. Never throws: an order is placed whatever WhatsApp does. */
export async function tellCustomer(order) {
  try {
    const settings = await ensureSettings();
    if (order.isDemo || !order.phone || !orderMessagesOn(settings)) return false;
    await queueOrderMessage(order, orderMessage(order, settings));
    return true;
  } catch (err) {
    console.error(`[whatsapp] order ${order.orderNo} could not be sent to its customer: ${err.message}`);
    return false;
  }
}

/** How the message is doing now: delivered, read, or why it did not arrive. Asked when an order is opened. */
export async function checkOrderMessage(order) {
  const settings = await ensureSettings({ secrets: true });
  const known = order.whatsapp;
  if (!known?.message || !['sent', 'delivered', 'read'].includes(known.state) || !settings.bot?.connectedAt || !settings.bot.callbackUrl) return known;
  const answer = await sendSigned(settings.bot.callbackUrl.replace(/\/events$/, '/order-message'), { key: settings.botKey, body: { message: known.message } });
  const mediaNote = answer.mediaNote || known.mediaNote;
  if (answer.state && (answer.state !== known.state || mediaNote !== known.mediaNote)) await noteOrderMessage(order._id, { ...answer, message: known.message, mediaNote });
  return (await Order.findById(order._id).select('whatsapp').lean())?.whatsapp;
}
