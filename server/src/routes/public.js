import { Router } from 'express';
import { serveOrderMedia, validOrderMediaToken } from '../lib/orderAttachments.js';
import { MediaFile } from '../models/MediaFile.js';
import mongoose from 'mongoose';
import { LEAD_SOURCES, OCCASIONS } from '../constants.js';
import { httpError, phoneKey } from '../lib/http.js';
import { textValue } from '../lib/input.js';
import { gatewayReady, requestPayment } from '../lib/payments.js';
import { orderMessagesOn, tellCustomer } from '../lib/orderMessage.js';
import { reachLead } from '../lib/progress.js';
import { ingestLead } from '../lib/leadIntake.js';
import { createLimiter } from '../lib/rateLimit.js';
import { optionalAccount } from '../lib/customerAuth.js';
import { readOptions, shopOptions } from '../lib/cakeOptions.js';
import { applyOffer, deliveryChargeFor, lineName, offerIsLive, publicOffer, publicOrder, publicProduct, readLine } from '../lib/storefront.js';
import { Category } from '../models/Category.js';
import { nextOrderNo } from '../models/Counter.js';
import { Customer } from '../models/Customer.js';
import { Lead } from '../models/Lead.js';
import { Offer } from '../models/Offer.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { ensureSettings } from '../models/Setting.js';

// The public enquiry form. No login: customers reach it from Instagram, Facebook, WhatsApp or the website.
const router = Router();
router.get('/order-media/:order/:file', async (req, res) => {
  const { order, file } = req.params;
  if (!validOrderMediaToken(order, file, req.query.expires, req.query.token)) throw httpError(403, 'This file link has expired. Reopen your order page.');
  if (!(await Order.exists({ _id: order, 'customerAttachments.file': file }))) throw httpError(404, 'This attachment is no longer on the order.');
  const saved = await MediaFile.findById(file).select('+data');
  if (!saved) throw httpError(404, 'Attachment not found.');
  serveOrderMedia(req, res, saved);
});
const limiter = createLimiter({ max: 8, windowMs: 10 * 60 * 1000 });

const CHANNEL_LABEL = {
  instagram: 'Instagram link',
  facebook: 'Facebook link',
  whatsapp: 'WhatsApp link',
  website: 'Enquiry form',
  'walk-in': 'In-store QR',
  phone: 'Enquiry form',
  referral: 'Referral link',
};

router.get('/bakery', async (req, res) => {
  const s = await ensureSettings();
  res.json({
    bakery: {
      name: s.bakeryName,
      phone: s.phone,
      email: s.email,
      address: s.address,
      currency: s.currency,
      countryCode: s.countryCode,
      enquiryEnabled: s.enquiryEnabled !== false,
      enquiryNote: s.enquiryNote,
    },
  });
});

router.post('/enquiry', async (req, res) => {
  const body = req.body || {};
  // Bots fill every field, including this hidden one. Pretend it worked and drop it.
  if (body.company) return res.status(201).json({ ok: true });

  const settings = await ensureSettings();
  if (settings.enquiryEnabled === false) throw httpError(403, 'Online enquiries are closed right now. Please call us.');

  if (limiter.blockedFor(req.ip)) throw httpError(429, 'Too many enquiries from here. Please try again later.');

  const name = String(body.name || '').trim();
  const phone = String(body.phone || '').trim();
  if (name.length < 2) throw httpError(400, 'Please enter your name.');
  if (phone.replace(/\D/g, '').length < 8) throw httpError(400, 'Please enter a phone number we can reach you on.');

  limiter.hit(req.ip);
  const source = LEAD_SOURCES.includes(body.src) ? body.src : 'website';
  await ingestLead({
    source,
    channel: CHANNEL_LABEL[source],
    name,
    phone,
    email: body.email,
    occasion: body.occasion,
    eventDate: body.eventDate,
    flavour: body.flavour,
    weightKg: body.weightKg,
    eggless: body.eggless,
    budget: body.budget,
    theme: body.theme,
    message: body.message,
  });
  res.status(201).json({ ok: true });
});

// ---------------------------------------------------------------------------
// Online store: the website reads the menu here and places orders that land in Orders.
// ---------------------------------------------------------------------------

// Start of each delivery / pickup window (24 h clock), two hours long.
const SLOTS = ['10:00', '12:00', '14:00', '16:00', '18:00', '20:00'];
const orderLimiter = createLimiter({ max: 6, windowMs: 10 * 60 * 1000 });
const trackLimiter = createLimiter({ max: 60, windowMs: 10 * 60 * 1000 });

function storeView(settings) {
  const w = settings.website || {};
  return {
    name: settings.bakeryName,
    phone: settings.phone || '',
    email: settings.email || '',
    address: settings.address || '',
    currency: settings.currency || '₹',
    countryCode: settings.countryCode || '91',
    ordersOpen: w.ordersOpen !== false,
    closedMessage: w.closedMessage || '',
    announcement: w.announcement || '',
    tagline: w.tagline || '',
    bannerImage: w.bannerImage || '',
    deliveryEnabled: w.deliveryEnabled !== false,
    pickupEnabled: w.pickupEnabled !== false,
    deliveryFee: w.deliveryFee || 0,
    freeDeliveryAbove: w.freeDeliveryAbove || 0,
    minOrder: w.minOrder || 0,
    leadTimeHours: w.leadTimeHours ?? 4,
    deliveryNote: w.deliveryNote || '',
    accountsEnabled: w.accountsEnabled !== false,
    hours: w.hours || '',
    mapUrl: w.mapUrl || '',
    whatsappUrl: w.whatsappUrl || '',
    instagramUrl: w.instagramUrl || '',
    facebookUrl: w.facebookUrl || '',
    // Said at the checkout only when it is really going to happen.
    orderOnWhatsapp: orderMessagesOn(settings) && Boolean(settings.bot.orderMessagesReady),
    slots: SLOTS,
  };
}

router.get('/store', async (req, res) => {
  const settings = await ensureSettings();
  const [categories, products, offers] = await Promise.all([
    Category.find({ showOnWebsite: true }).sort({ sortOrder: 1, name: 1 }).lean(),
    Product.find({ active: true, showOnWebsite: true }).sort({ sortOrder: 1, name: 1 }).lean(),
    Offer.find({ active: true, showOnWebsite: true }).sort({ createdAt: -1 }).lean(),
  ]);
  const visible = new Set(categories.map((c) => c.key));
  const options = readOptions(settings.website?.cakeOptions);
  const items = products.filter((p) => visible.has(p.category)).map((p) => publicProduct(p, options));
  const used = new Set(items.map((p) => p.category));
  res.set('Cache-Control', 'no-store');
  res.json({
    store: { ...storeView(settings), cakeOptions: shopOptions(options) },
    categories: categories
      .filter((c) => used.has(c.key))
      .map((c) => ({ key: c.key, name: c.name, description: c.description || '', imageUrl: c.imageUrl || '' })),
    products: items,
    offers: offers.filter((o) => offerIsLive(o)).map(publicOffer),
  });
});

// Prices the cart from the menu. With strict, a bad coupon is an error; otherwise it is reported.
async function buildQuote(body, settings, { strict = false } = {}) {
  const store = storeView(settings);
  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length) throw httpError(400, 'Your cart is empty.');
  if (items.length > 30) throw httpError(400, 'An online order can have at most 30 lines. Please call us for bigger orders.');

  const ids = [...new Set(items.map((i) => String(i?.productId || '')))];
  if (ids.some((id) => !mongoose.isValidObjectId(id))) throw httpError(400, 'Something in your cart is no longer on the menu.');
  const products = await Product.find({ _id: { $in: ids }, active: true, showOnWebsite: true });
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const options = readOptions(settings.website?.cakeOptions);
  const lists = shopOptions(options);

  const lines = items.map((item) => {
    const product = byId.get(String(item.productId));
    if (!product) throw httpError(400, 'Something in your cart is no longer on the menu. Please remove it and try again.');
    const quantity = Math.floor(Number(item.quantity) || 0);
    if (quantity < 1 || quantity > 50) throw httpError(400, `Quantity of ${product.name} must be 1 to 50.`);
    return { product, quantity, message: textValue(item.message)?.slice(0, 60) || undefined, ...readLine(product, item, options, lists) };
  });

  const round = (n) => Math.round(n * 100) / 100;
  const subtotal = round(lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0));
  const fulfilment = body.fulfilment === 'pickup' ? 'pickup' : 'delivery';

  let offer = null;
  let discount = 0;
  let freeDelivery = false;
  let couponError = null;
  const code = textValue(body.couponCode)?.toUpperCase();
  if (code) {
    const found = await Offer.findOne({ code });
    try {
      ({ discount, freeDelivery } = applyOffer(found, subtotal, store.currency));
      offer = found;
    } catch (err) {
      if (strict) throw err;
      couponError = err.message;
    }
  }
  const deliveryCharge = deliveryChargeFor(store, subtotal, fulfilment, freeDelivery);
  return {
    store,
    lines,
    fulfilment,
    offer,
    couponError,
    subtotal,
    discount,
    deliveryCharge,
    total: round(Math.max(0, subtotal - discount) + deliveryCharge),
  };
}

function quoteView(q) {
  return {
    lines: q.lines.map((l) => ({
      productId: String(l.product._id),
      variantId: l.variantId || null,
      name: l.product.name,
      label: l.label,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
    })),
    subtotal: q.subtotal,
    discount: q.discount,
    deliveryCharge: q.deliveryCharge,
    total: q.total,
    coupon: q.offer ? publicOffer(q.offer) : null,
    couponError: q.couponError,
    minOrderShort: Math.max(0, (q.store.minOrder || 0) - q.subtotal),
  };
}

router.post('/quote', async (req, res) => {
  const settings = await ensureSettings();
  res.json({ quote: quoteView(await buildQuote(req.body || {}, settings)) });
});

function dueAtFrom(body, store) {
  const date = String(body.date || '');
  const slot = String(body.slot || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw httpError(400, 'Pick a date for your order.');
  if (!SLOTS.includes(slot)) throw httpError(400, 'Pick a time slot.');
  const dueAt = new Date(`${date}T${slot}:00`);
  if (Number.isNaN(dueAt.getTime())) throw httpError(400, 'Pick a date for your order.');
  const earliest = Date.now() + (store.leadTimeHours || 0) * 60 * 60 * 1000;
  if (dueAt.getTime() < earliest) {
    throw httpError(400, `We need at least ${store.leadTimeHours} hours to bake your order. Please pick a later slot.`);
  }
  if (dueAt.getTime() > Date.now() + 60 * 24 * 60 * 60 * 1000) throw httpError(400, 'Orders can be placed up to 60 days ahead.');
  return dueAt;
}

// --- Links Vera sends on WhatsApp ---
// The link is the customer's own. Opening it, filling the cart and checking out are noted on their
// lead as interest; only a verified payment (or our team) confirms an order.
const tokenOf = (value) => (/^[A-Za-z0-9_-]{10,40}$/.test(String(value || '')) ? String(value) : '');

router.get('/w/:token', async (req, res) => {
  const settings = await ensureSettings();
  const site = String(settings.bot?.websiteUrl || '').replace(/\/+$/, '');
  if (!site) throw httpError(404, 'Our website is not open yet. Please call us.');
  const token = tokenOf(req.params.token);
  const lead = token ? await Lead.findOne({ websiteToken: token }).select('_id milestones').lean() : null;
  // WhatsApp and phones open links by themselves to show a preview; those visits do not count.
  const robot = /bot|crawl|spider|preview|facebookexternalhit|whatsapp/i.test(req.get('User-Agent') || '');
  if (lead && !robot && !lead.milestones?.website_opened) await reachLead(lead._id, ['website_opened'], { alone: true, activity: [{ text: 'Opened the website from WhatsApp', byName: 'Website' }] });
  const query = new URLSearchParams();
  if (lead) query.set('wa', token);
  if (/^[a-z0-9-]{1,60}$/.test(String(req.query.c || ''))) query.set('c', String(req.query.c));
  res.set('Cache-Control', 'no-store');
  res.redirect(302, `${site}/${query.size ? `?${query}` : ''}`);
});

const SITE_STEPS = { open: ['website_opened', 'Opened the website from WhatsApp'], cart: ['website_cart', 'Chose a cake on the website'], checkout: ['website_checkout_started', 'Started the checkout on the website'] };
router.post('/w/:token', async (req, res) => {
  const step = SITE_STEPS[String(req.body?.step || '')];
  const token = tokenOf(req.params.token);
  if (step && token) {
    const lead = await Lead.findOne({ websiteToken: token }).select('_id milestones').lean();
    if (lead && !lead.milestones?.[step[0]]) await reachLead(lead._id, [step[0]], { alone: true, activity: [{ text: step[1], byName: 'Website' }] });
  }
  res.json({ ok: true });
});

// The lead an online order belongs to: the WhatsApp link's, when the phone number is the same.
async function leadForOrder(token, key) {
  const open = { status: { $nin: ['won', 'lost'] }, order: { $exists: false }, isDemo: { $ne: true } };
  const linked = tokenOf(token) ? await Lead.findOne({ websiteToken: tokenOf(token), phoneKey: key, ...open }) : null;
  return linked || Lead.findOne({ openKey: key, orderType: 'catalogue', ...open });
}

router.post('/orders', async (req, res) => {
  const body = req.body || {};
  if (body.company) throw httpError(400, 'Your order could not be placed.');
  const settings = await ensureSettings();
  const store = storeView(settings);
  if (!store.ordersOpen) throw httpError(403, store.closedMessage || 'Online orders are closed right now.');

  const wait = orderLimiter.blockedFor(req.ip);
  if (wait) throw httpError(429, `Too many orders from here. Please try again in ${Math.ceil(wait / 60)} minutes or call us.`);

  // With logins on, every order comes from a mobile number verified by OTP.
  const account = await optionalAccount(req);
  if (store.accountsEnabled && !account) throw httpError(401, 'Please log in with your mobile number to place the order.');
  const name = textValue(body.name) || account?.name || '';
  const phone = account ? account.phone : textValue(body.phone) || '';
  const email = textValue(body.email)?.slice(0, 160) || undefined;
  const address = textValue(body.address)?.slice(0, 400) || '';
  const note = textValue(body.note)?.slice(0, 500) || '';
  if (name.length < 2) throw httpError(400, 'Please enter your name.');
  if (phone.replace(/\D/g, '').length < 10) throw httpError(400, 'Please enter a 10-digit mobile number.');
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw httpError(400, 'That email address does not look right.');

  const quote = await buildQuote(body, settings, { strict: true });
  if (quote.fulfilment === 'delivery' && !store.deliveryEnabled) throw httpError(400, 'Delivery is not available right now. Please choose pickup.');
  if (quote.fulfilment === 'pickup' && !store.pickupEnabled) throw httpError(400, 'Pickup is not available right now. Please choose delivery.');
  if (quote.fulfilment === 'delivery' && address.length < 10) throw httpError(400, 'Please enter the full delivery address.');
  if (store.minOrder && quote.subtotal < store.minOrder) {
    throw httpError(400, `The minimum online order is ${store.currency}${store.minOrder}.`);
  }
  const dueAt = dueAtFrom(body, store);
  orderLimiter.hit(req.ip);

  // Take one use of the coupon, unless someone else has just used the last one.
  if (quote.offer) {
    const taken = await Offer.updateOne(
      {
        _id: quote.offer._id,
        $or: [{ usageLimit: null }, { usageLimit: 0 }, { $expr: { $lt: ['$usedCount', '$usageLimit'] } }],
      },
      { $inc: { usedCount: 1 } }
    );
    if (!taken.modifiedCount) throw httpError(400, `Coupon ${quote.offer.code} has just run out. Please remove it and try again.`);
  }

  try {
    const key = phoneKey(phone);
    let customer = key ? await Customer.findOne({ phoneKey: key }) : null;
    if (!customer) {
      customer = await Customer.create({ name, phone, email, address: quote.fulfilment === 'delivery' ? address : undefined, source: 'website' });
    } else {
      let changed = false;
      if (!customer.email && email) (customer.email = email), (changed = true);
      if (!customer.address && quote.fulfilment === 'delivery' && address) (customer.address = address), (changed = true);
      if (changed) await customer.save();
    }

    const notes = ['Placed on the website. Pay on delivery or pickup.'];
    if (quote.offer) notes.push(`Coupon ${quote.offer.code}: ${quote.offer.title}`);
    if (note) notes.push(`Customer note: ${note}`);

    const lead = key ? await leadForOrder(body.wa, key) : null;
    const order = await Order.create({
      orderNo: await nextOrderNo(),
      lead: lead?._id,
      salesperson: lead?.assignedTo,
      customer: customer._id,
      customerName: name,
      phone,
      items: quote.lines.map((l) => ({
        product: l.product._id,
        name: lineName(l.product.name, l.label, l.weightKg),
        flavour: l.flavour,
        weightKg: l.weightKg,
        eggless: l.eggless,
        cakeType: l.cakeType,
        cakeCategory: l.cakeCategory,
        shape: l.shape,
        shapeNote: l.shapeNote,
        designNote: l.designNote,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        messageOnCake: l.message,
      })),
      occasion: OCCASIONS.includes(body.occasion) ? body.occasion : 'other',
      fulfilment: quote.fulfilment,
      dueAt,
      address: quote.fulfilment === 'delivery' ? address : undefined,
      deliveryCharge: quote.deliveryCharge,
      discount: quote.discount,
      designNotes: notes.join('\n'),
      source: 'website',
      account: account?._id,
      // New website orders wait in the CRM until the bakery accepts them.
      status: 'placed',
      statusHistory: [{ status: 'placed', byName: 'Website' }],
    });

    // First the order details, then Vera's payment step when the order came through her link.
    if (await tellCustomer(order)) order.whatsapp = { state: 'waiting' };

    if (lead) {
      await reachLead(lead._id, ['website_opened', 'website_cart', 'website_checkout'], {
        alone: true,
        set: { order: order._id, customer: customer._id, orderType: 'catalogue', lastInteractionAt: new Date() },
        activity: [{ kind: 'message', text: `Placed website order ${order.orderNo}`, byName: 'Website' }],
      });
    }

    // Remember a new delivery address on the customer's account.
    if (account && quote.fulfilment === 'delivery' && body.saveAddress) {
      const known = account.addresses.some((a) => a.line.trim().toLowerCase() === address.toLowerCase());
      if (!known && account.addresses.length < 5) {
        account.addresses.push({ label: textValue(body.addressLabel)?.slice(0, 30) || 'Home', line: address });
        await account.save().catch(() => {});
      }
    }
    res.status(201).json({ order: { ...publicOrder(order), canPayOnline: await canPay(order) } });
  } catch (err) {
    if (quote.offer) await Offer.updateOne({ _id: quote.offer._id, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } });
    throw err;
  }
});

// Order status for the customer. The phone number on the order is the password.
router.get('/orders/:orderNo', async (req, res) => {
  if (trackLimiter.blockedFor(req.ip)) throw httpError(429, 'Too many lookups. Please try again later.');
  trackLimiter.hit(req.ip);
  const key = phoneKey(req.query.phone);
  const orderNo = String(req.params.orderNo || '').toUpperCase().slice(0, 20);
  const order = key ? await Order.findOne({ orderNo }) : null;
  if (!order || phoneKey(order.phone) !== key) throw httpError(404, 'We could not find that order for this phone number.');
  res.set('Cache-Control', 'no-store');
  res.json({ order: { ...publicOrder(order), canPayOnline: await canPay(order) } });
});

const canPay = async (order) => order.status !== 'cancelled' && order.total - order.amountPaid > 0.99 && !order.isDemo && (await gatewayReady());

// "Pay now" on the website: the gateway's own secure page, for exactly what is still due.
router.post('/orders/:orderNo/pay', async (req, res) => {
  if (trackLimiter.blockedFor(req.ip)) throw httpError(429, 'Too many tries. Please try again later.');
  trackLimiter.hit(req.ip);
  const key = phoneKey(req.body?.phone);
  const order = key ? await Order.findOne({ orderNo: String(req.params.orderNo || '').toUpperCase().slice(0, 20) }) : null;
  if (!order || phoneKey(order.phone) !== key) throw httpError(404, 'We could not find that order for this phone number.');
  if (!(await canPay(order))) throw httpError(409, 'Online payment is not available for this order. You can pay at delivery or pickup.');
  const payment = await requestPayment({ orderId: order._id, purpose: order.status === 'placed' ? 'website' : 'balance', byName: 'Website' });
  res.json({ url: payment.shortUrl, amount: payment.amount });
});

export default router;
