import { Router } from 'express';
import { assertId, httpError } from '../lib/http.js';
import { compact, numberValue, textValue } from '../lib/input.js';
import { requireAdmin } from '../middleware/auth.js';
import { Store } from '../models/Store.js';

const router = Router();

function storeInput(b = {}) {
  const list = (value, test) => (value === undefined ? undefined : [...new Set((Array.isArray(value) ? value : []).filter(test))]);
  const data = compact({
    name: textValue(b.name),
    address: textValue(b.address),
    mapUrl: textValue(b.mapUrl),
    phone: textValue(b.phone),
    lat: numberValue(b.lat, 'Latitude', { min: -90, max: 90 }),
    lng: numberValue(b.lng, 'Longitude', { min: -180, max: 180 }),
    opensAt: textValue(b.opensAt) || undefined,
    closesAt: textValue(b.closesAt) || undefined,
    days: list(b.days?.map?.(Number), (d) => Number.isInteger(d) && d >= 0 && d <= 6),
    closedDates: list(b.closedDates, (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d)))?.sort(),
    active: b.active === undefined ? undefined : Boolean(b.active),
    sortOrder: numberValue(b.sortOrder, 'Position', { max: 1000 }) ?? undefined,
  });
  // Empty boxes clear the value instead of failing the link check.
  for (const key of ['mapUrl', 'lat', 'lng']) if (data[key] === '' || data[key] === null) data[key] = undefined;
  if (data.opensAt && data.closesAt && data.opensAt >= data.closesAt) throw httpError(400, 'The closing time must be after the opening time.');
  if (data.days && !data.days.length) throw httpError(400, 'Pick at least one day the store is open.');
  return data;
}

router.get('/', async (req, res) => {
  res.json({ stores: await Store.find().sort({ sortOrder: 1, createdAt: 1 }).lean() });
});
router.post('/', requireAdmin, async (req, res) => {
  res.status(201).json({ store: await Store.create(storeInput(req.body)) });
});
router.patch('/:id', requireAdmin, async (req, res) => {
  const store = await Store.findById(assertId(req.params.id, 'store'));
  if (!store) throw httpError(404, 'That store was not found.');
  const data = storeInput(req.body);
  if (data.active === false && !(await Store.exists({ active: true, _id: { $ne: store._id } }))) throw httpError(400, 'Keep at least one store open.');
  store.set(data);
  for (const key of ['mapUrl', 'lat', 'lng']) if (key in req.body && data[key] === undefined) store.set(key, undefined);
  if (store.opensAt >= store.closesAt) throw httpError(400, 'The closing time must be after the opening time.');
  await store.save();
  res.json({ store });
});
router.delete('/:id', requireAdmin, async (req, res) => {
  if ((await Store.countDocuments()) < 2) throw httpError(400, 'Keep at least one store.');
  const store = await Store.findByIdAndDelete(assertId(req.params.id, 'store'));
  if (!store) throw httpError(404, 'That store was not found.');
  res.json({ ok: true });
});

export default router;
