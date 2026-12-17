import { Router } from 'express';
import { PRICE_UNITS, TOPPERS } from '../constants.js';
import { assertId, httpError } from '../lib/http.js';
import { compact, numberValue, oneOf, textValue } from '../lib/input.js';
import { requireAdmin } from '../middleware/auth.js';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';

const router = Router();

const bool = (v) => (v === undefined ? undefined : Boolean(v));

function listValue(value, max) {
  let list;
  if (Array.isArray(value)) list = value;
  else if (typeof value === 'string') list = value.split(',');
  else return undefined;
  return [...new Set(list.map((f) => String(f).trim()).filter(Boolean))].slice(0, max);
}

function variantsInput(value) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw httpError(400, 'Sizes must be a list.');
  if (value.length > 12) throw httpError(400, 'A menu item can have at most 12 sizes.');
  return value
    .filter((v) => v && (textValue(v.label) || v.price !== '' && v.price != null))
    .map((v, i) => {
      const label = textValue(v.label);
      if (!label) throw httpError(400, `Size ${i + 1} needs a name, like 500 g.`);
      const price = numberValue(v.price, `Price of ${label}`, { max: 10000000 });
      if (price === null || price === undefined) throw httpError(400, `Enter a price for ${label}.`);
      return compact({
        _id: v._id || v.id || undefined,
        label,
        weightKg: numberValue(v.weightKg, `Weight of ${label}`, { max: 100 }) ?? undefined,
        price,
        mrp: numberValue(v.mrp, `MRP of ${label}`, { max: 10000000 }) ?? undefined,
      });
    });
}

async function productInput(body = {}) {
  let category;
  if (body.category !== undefined) {
    category = textValue(body.category).toLowerCase();
    if (!(await Category.exists({ key: category }))) throw httpError(400, 'Pick a product type from the list.');
  }
  const flavours = listValue(body.flavours, 30);
  const tags = listValue(body.tags, 12);
  const data = compact({
    name: textValue(body.name),
    category,
    description: textValue(body.description),
    imageUrl: textValue(body.imageUrl),
    flavours,
    price: numberValue(body.price, 'Price', { max: 10000000 }) ?? undefined,
    mrp: numberValue(body.mrp, 'MRP', { max: 10000000 }),
    unit: oneOf(body.unit, PRICE_UNITS, 'Unit'),
    minWeightKg: numberValue(body.minWeightKg, 'Minimum weight', { max: 100 }) ?? undefined,
    priceWeightKg: numberValue(body.priceWeightKg, 'Weight at this price', { max: 100 }),
    askOptions: bool(body.askOptions),
    variants: variantsInput(body.variants),
    egglessAvailable: bool(body.egglessAvailable),
    egglessOnly: bool(body.egglessOnly),
    egglessExtra: numberValue(body.egglessExtra, 'Eggless extra', { max: 100000 }) ?? undefined,
    tags,
    showOnWebsite: bool(body.showOnWebsite),
    bestseller: bool(body.bestseller),
    sortOrder: numberValue(body.sortOrder, 'Sort order', { min: -100000, max: 100000 }) ?? undefined,
    active: bool(body.active),
  });
  // A cleared MRP box removes the struck-through price; a cleared weight goes back to the usual one.
  if (data.mrp === null) data.mrp = undefined;
  if (data.priceWeightKg === null) data.priceWeightKg = undefined;
  if (body.look && typeof body.look === 'object') {
    data.look = compact({
      sponge: textValue(body.look.sponge),
      frosting: textValue(body.look.frosting),
      drip: textValue(body.look.drip),
      topper: oneOf(body.look.topper, TOPPERS, 'Topper'),
      tiers: numberValue(body.look.tiers, 'Tiers', { min: 1, max: 3 }) ?? undefined,
    });
  }
  return data;
}

router.get('/', async (req, res) => {
  const products = await Product.find().sort({ active: -1, category: 1, sortOrder: 1, name: 1 }).lean();
  res.json({ products });
});

router.post('/', requireAdmin, async (req, res) => {
  const data = await productInput(req.body);
  if (!data.variants?.length && data.price === undefined) throw httpError(400, 'Enter a price or add at least one size.');
  if (data.variants?.length) data.price = 0; // set from the sizes before saving
  const product = await Product.create(data);
  res.status(201).json({ product });
});

router.patch('/:id', requireAdmin, async (req, res) => {
  const product = await Product.findById(assertId(req.params.id, 'menu item'));
  if (!product) throw httpError(404, 'That menu item was not found.');
  const data = await productInput(req.body);
  if (data.look) {
    product.look = { ...(product.look?.toObject?.() ?? {}), ...data.look };
    delete data.look;
  }
  product.set(data);
  if (!product.variants.length && (product.price === undefined || product.price === null)) {
    throw httpError(400, 'Enter a price or add at least one size.');
  }
  await product.save();
  res.json({ product });
});

router.delete('/:id', requireAdmin, async (req, res) => {
  const product = await Product.findByIdAndDelete(assertId(req.params.id, 'menu item'));
  if (!product) throw httpError(404, 'That menu item was not found.');
  res.json({ ok: true });
});

export default router;
