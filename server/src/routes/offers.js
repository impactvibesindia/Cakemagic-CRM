import { Router } from 'express';
import { OFFER_KINDS } from '../constants.js';
import { assertId, httpError } from '../lib/http.js';
import { compact, dateValue, numberValue, oneOf, textValue } from '../lib/input.js';
import { requireAdmin } from '../middleware/auth.js';
import { Offer } from '../models/Offer.js';

// Coupons for the website checkout.
const router = Router();

function offerInput(body = {}) {
  const data = compact({
    code: textValue(body.code)?.toUpperCase().replace(/\s+/g, ''),
    title: textValue(body.title),
    description: textValue(body.description),
    kind: oneOf(body.kind, OFFER_KINDS, 'Offer type'),
    value: numberValue(body.value, 'Offer value', { max: 10000000 }),
    maxDiscount: numberValue(body.maxDiscount, 'Maximum discount', { max: 10000000 }),
    minOrder: numberValue(body.minOrder, 'Minimum order', { max: 10000000 }),
    startsAt: dateValue(body.startsAt, 'Start date'),
    endsAt: dateValue(body.endsAt, 'End date'),
    usageLimit: numberValue(body.usageLimit, 'Usage limit', { max: 10000000 }),
    active: body.active === undefined ? undefined : Boolean(body.active),
    showOnWebsite: body.showOnWebsite === undefined ? undefined : Boolean(body.showOnWebsite),
    colour: textValue(body.colour),
  });
  // Cleared boxes: no cap, no minimum, no dates, no limit.
  for (const key of ['maxDiscount', 'startsAt', 'endsAt', 'usageLimit']) if (data[key] === null) data[key] = undefined;
  if (data.minOrder === null) data.minOrder = 0;
  if (data.value === null) data.value = 0;
  return data;
}

router.get('/', async (req, res) => {
  const offers = await Offer.find().sort({ active: -1, createdAt: -1 }).lean();
  res.json({ offers });
});

router.post('/', requireAdmin, async (req, res) => {
  const offer = await Offer.create(offerInput(req.body));
  res.status(201).json({ offer });
});

router.patch('/:id', requireAdmin, async (req, res) => {
  const offer = await Offer.findById(assertId(req.params.id, 'offer'));
  if (!offer) throw httpError(404, 'That offer was not found.');
  offer.set(offerInput(req.body));
  if (req.body?.resetUses) offer.usedCount = 0;
  await offer.save();
  res.json({ offer });
});

router.delete('/:id', requireAdmin, async (req, res) => {
  const offer = await Offer.findByIdAndDelete(assertId(req.params.id, 'offer'));
  if (!offer) throw httpError(404, 'That offer was not found.');
  res.json({ ok: true });
});

export default router;
