// Prices, coupons and delivery for website orders. Every number on a website order is
// worked out here from the menu, never taken from the browser.
import { CAKE_SHAPES } from '../constants.js';
import { ABOVE_KG, MAX_KG, cakeInfo, cakePrice, checkChoices, extraPerKg, kgLabel, sizeAt, weightAllowed } from './cakeOptions.js';
import { httpError } from './http.js';
import { orderMediaUrl } from './orderAttachments.js';

const round = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Weights offered for cakes priced per kg that have no sizes of their own.
export function weightChoices(product) {
  const min = Math.max(0.5, Number(product.minWeightKg) || 0.5);
  const out = [];
  for (const kg of [0.5, 1, 1.5, 2, 2.5, 3, 4, 5]) if (kg >= min) out.push(kg);
  return out.length ? out : [min];
}

// Order lines show the weight on their own, so a size called just "500 g" is not repeated in the name.
export function lineName(productName, label, weightKg) {
  if (!label) return productName;
  if (weightKg && /^\s*[\d.,½]+\s*(g|gm|gms|grams?|kg|kgs?)\s*$/i.test(label)) return productName;
  return `${productName} · ${label}`;
}

// What the website may see of a menu item. `cake` is what to ask for it, and its price at each weight.
export function publicProduct(p, options) {
  return {
    id: String(p._id),
    name: p.name,
    category: p.category,
    description: p.description || '',
    imageUrl: p.imageUrl || '',
    flavours: p.flavours || [],
    price: p.price,
    mrp: p.mrp && p.mrp > p.price ? p.mrp : null,
    unit: p.unit,
    variants: (p.variants || []).map((v) => ({
      id: String(v._id),
      label: v.label,
      weightKg: v.weightKg ?? null,
      price: v.price,
      mrp: v.mrp && v.mrp > v.price ? v.mrp : null,
    })),
    weights: p.unit === 'kg' && !(p.variants || []).length ? weightChoices(p) : [],
    egglessAvailable: Boolean(p.egglessAvailable),
    egglessOnly: Boolean(p.egglessOnly),
    egglessExtra: p.egglessExtra || 0,
    tags: p.tags || [],
    bestseller: Boolean(p.bestseller),
    sortOrder: p.sortOrder || 0,
    cake: cakeInfo(p, options),
  };
}

export function offerIsLive(offer, now = new Date()) {
  if (!offer?.active) return false;
  if (offer.startsAt && new Date(offer.startsAt) > now) return false;
  if (offer.endsAt && new Date(offer.endsAt) < now) return false;
  if (offer.usageLimit && (offer.usedCount || 0) >= offer.usageLimit) return false;
  return true;
}

export function publicOffer(o) {
  return {
    code: o.code,
    title: o.title,
    description: o.description || '',
    kind: o.kind,
    value: o.value,
    maxDiscount: o.maxDiscount || null,
    minOrder: o.minOrder || 0,
    endsAt: o.endsAt || null,
    colour: o.colour || '#e23744',
  };
}

// Price of one unit of a cart line. Throws a readable 400 when the choice is not on the menu.
export function priceLine(product, { variantId, weightKg, eggless } = {}) {
  const extraPerUnit = eggless && !product.egglessOnly ? product.egglessExtra || 0 : 0;
  if (eggless && !product.egglessAvailable) throw httpError(400, `${product.name} is not made eggless.`);

  if (product.variants?.length) {
    const variant = product.variants.find((v) => String(v._id) === String(variantId)) || (variantId ? null : product.variants[0]);
    if (!variant) throw httpError(400, `That size of ${product.name} is no longer on the menu. Please add it again.`);
    const kg = variant.weightKg || 0;
    const extra = product.unit === 'kg' && kg ? extraPerUnit * kg : extraPerUnit;
    return { unitPrice: round(variant.price + extra), label: variant.label, weightKg: kg || undefined, variantId: String(variant._id) };
  }
  if (product.unit === 'kg') {
    const kg = Number(weightKg);
    if (!weightChoices(product).includes(kg)) throw httpError(400, `Pick a size for ${product.name}.`);
    return { unitPrice: round((product.price + extraPerUnit) * kg), label: kgLabel(kg), weightKg: kg };
  }
  return { unitPrice: round(product.price + extraPerUnit), label: '' };
}

// A cart line: what was picked, checked against the bakery's lists, and what one of it costs.
export function readLine(product, item, options, lists) {
  const eggless = Boolean(item.eggless) || product.egglessOnly;
  const cake = cakeInfo(product, options);
  if (!cake) {
    const flavour = String(item.flavour ?? '').trim().slice(0, 60);
    return { eggless, flavour: product.flavours?.includes(flavour) ? flavour : undefined, ...priceLine(product, { variantId: item.variantId, weightKg: item.weightKg, eggless }) };
  }
  const choices = checkChoices(product, cake, lists, item, (message) => {
    throw httpError(400, message);
  });
  if (cake.weights.length && item.weightKg) {
    if (eggless && !product.egglessAvailable) throw httpError(400, `${product.name} is not made eggless.`);
    const kg = Number(item.weightKg);
    if (!weightAllowed(cake, kg)) {
      throw httpError(400, kg > MAX_KG ? `For a ${product.name} above ${MAX_KG} kg, please call us.` : `${product.name} is not made in ${kg > 0 && kg <= ABOVE_KG ? kgLabel(kg) : 'that weight'}. Please pick another weight.`);
    }
    return { eggless, ...choices, unitPrice: cakePrice(cake, lists, { ...choices, weightKg: kg, eggless }), label: sizeAt(cake, kg)?.label || kgLabel(kg), weightKg: kg };
  }
  // Orders that name a size of the menu instead of a weight.
  const priced = priceLine(product, { variantId: item.variantId, weightKg: item.weightKg, eggless });
  return { eggless, ...choices, ...priced, unitPrice: round(priced.unitPrice + extraPerKg(cake, lists, choices) * (priced.weightKg || 1)) };
}

const SHAPE_LABELS = { round: 'Round', square: 'Square', heart: 'Heart', rectangle: 'Rectangle', tiered: 'Tiered', number: 'Number', alphabet: 'Alphabet', custom: 'Custom shape' };

// Every order has a shape, round when nobody said; it is only worth telling when it was picked.
export function shapeText(item) {
  if (!CAKE_SHAPES.includes(item.shape) || (item.shape === 'round' && !item.cakeType && !item.cakeCategory)) return '';
  return `${SHAPE_LABELS[item.shape]}${item.shapeNote ? ` (${item.shapeNote})` : ''}`;
}

// How much a coupon takes off. Returns { discount, freeDelivery } or throws a 400 with the reason.
export function applyOffer(offer, subtotal, currency = '₹') {
  if (!offer || !offerIsLive(offer)) throw httpError(400, 'That coupon is not valid right now.');
  if (subtotal < (offer.minOrder || 0)) {
    throw httpError(400, `Add items worth ${currency}${round(offer.minOrder - subtotal)} more to use ${offer.code}.`);
  }
  if (offer.kind === 'free-delivery') return { discount: 0, freeDelivery: true };
  let discount = offer.kind === 'percent' ? (subtotal * offer.value) / 100 : offer.value;
  if (offer.maxDiscount) discount = Math.min(discount, offer.maxDiscount);
  return { discount: round(Math.min(discount, subtotal)), freeDelivery: false };
}

export function deliveryChargeFor(website, subtotal, fulfilment, freeDelivery) {
  if (fulfilment !== 'delivery' || freeDelivery) return 0;
  const fee = website?.deliveryFee || 0;
  if (website?.freeDeliveryAbove && subtotal >= website.freeDeliveryAbove) return 0;
  return fee;
}

// What a customer may see of an order (tracking page and their account).
export function publicOrder(order) {
  return {
    orderNo: order.orderNo,
    phone: order.phone,
    status: order.status,
    fulfilment: order.fulfilment,
    dueAt: order.dueAt,
    createdAt: order.createdAt,
    customerName: order.customerName,
    remarks: order.remarks || '',
    customerAttachments: (order.customerAttachments || []).map(file => ({ kind: file.kind, fileName: file.fileName, url: orderMediaUrl(order._id, file.file) })),
    address: order.address || '',
    items: order.items.map((i) => ({
      name: i.name,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      flavour: i.flavour || '',
      weightKg: i.weightKg || null,
      eggless: i.eggless,
      cakeType: i.cakeType || '',
      cakeCategory: i.cakeCategory || '',
      shape: shapeText(i),
      designNote: i.designNote || '',
      messageOnCake: i.messageOnCake || '',
    })),
    subtotal: order.subtotal,
    discount: order.discount,
    deliveryCharge: order.deliveryCharge,
    total: order.total,
    amountPaid: order.amountPaid,
    paymentStatus: order.paymentStatus,
    whatsapp: order.whatsapp?.state || '',
    statusHistory: (order.statusHistory || []).map((s) => ({ status: s.status, at: s.at })),
  };
}
