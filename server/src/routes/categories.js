import { Router } from 'express';
import { assertId, httpError } from '../lib/http.js';
import { compact, numberValue, textValue } from '../lib/input.js';
import { requireAdmin } from '../middleware/auth.js';
import { Category, slugify } from '../models/Category.js';
import { Product } from '../models/Product.js';

// Product types: Birthday cakes, Cupcakes, Designer cakes…
const router = Router();

function categoryInput(body = {}) {
  const data = compact({
    name: textValue(body.name),
    description: textValue(body.description),
    imageUrl: textValue(body.imageUrl),
    sortOrder: numberValue(body.sortOrder, 'Sort order', { min: -100000, max: 100000 }) ?? undefined,
    showOnWebsite: body.showOnWebsite === undefined ? undefined : Boolean(body.showOnWebsite),
  });
  return data;
}

async function withCounts(categories) {
  const counts = await Product.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]);
  const byKey = Object.fromEntries(counts.map((c) => [c._id, c.count]));
  return categories.map((c) => ({ ...c, productCount: byKey[c.key] || 0 }));
}

router.get('/', async (req, res) => {
  const categories = await Category.find().sort({ sortOrder: 1, name: 1 }).lean();
  res.json({ categories: await withCounts(categories) });
});

router.post('/', requireAdmin, async (req, res) => {
  const data = categoryInput(req.body);
  if (!data.name) throw httpError(400, 'Name is required.');
  const base = slugify(req.body.key || data.name) || 'type';
  let key = base;
  for (let n = 2; await Category.exists({ key }); n += 1) key = `${base}-${n}`;
  if (data.sortOrder === undefined) {
    const last = await Category.findOne().sort({ sortOrder: -1 }).lean();
    data.sortOrder = (last?.sortOrder || 0) + 10;
  }
  const category = await Category.create({ ...data, key });
  res.status(201).json({ category: { ...category.toObject(), productCount: 0 } });
});

router.patch('/:id', requireAdmin, async (req, res) => {
  const category = await Category.findById(assertId(req.params.id, 'product type'));
  if (!category) throw httpError(404, 'That product type was not found.');
  const data = categoryInput(req.body);
  if (data.imageUrl === '') {
    delete data.imageUrl;
    category.imageUrl = undefined;
  }
  category.set(data);
  await category.save();
  const [out] = await withCounts([category.toObject()]);
  res.json({ category: out });
});

router.delete('/:id', requireAdmin, async (req, res) => {
  const category = await Category.findById(assertId(req.params.id, 'product type'));
  if (!category) throw httpError(404, 'That product type was not found.');
  const moveTo = req.body?.moveTo ? String(req.body.moveTo) : '';
  const inUse = await Product.countDocuments({ category: category.key });
  if (inUse) {
    if (!moveTo || moveTo === category.key || !(await Category.exists({ key: moveTo }))) {
      throw httpError(409, `${inUse} menu item${inUse === 1 ? ' uses' : 's use'} this type. Pick another type to move them to.`);
    }
    await Product.updateMany({ category: category.key }, { $set: { category: moveTo } });
  }
  await category.deleteOne();
  res.json({ ok: true, moved: inUse });
});

export default router;
