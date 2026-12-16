import { Router } from 'express';
import { LEAD_SOURCES } from '../constants.js';
import { assertId, httpError, phoneKey, searchRegex } from '../lib/http.js';
import { compact, dateValue, oneOf, textValue } from '../lib/input.js';
import { nextOccasion } from '../lib/occasions.js';
import { requireAdmin } from '../middleware/auth.js';
import { Customer } from '../models/Customer.js';
import { Lead } from '../models/Lead.js';
import { Order } from '../models/Order.js';

const router = Router();

function customerInput(body = {}) {
  let tags;
  if (Array.isArray(body.tags)) tags = body.tags;
  else if (typeof body.tags === 'string') tags = body.tags.split(',');
  return compact({
    name: textValue(body.name),
    phone: textValue(body.phone),
    email: textValue(body.email),
    address: textValue(body.address),
    birthday: dateValue(body.birthday, 'Birthday'),
    anniversary: dateValue(body.anniversary, 'Anniversary'),
    eggless: body.eggless === undefined ? undefined : Boolean(body.eggless),
    favouriteFlavour: textValue(body.favouriteFlavour),
    tags: tags?.map((t) => String(t).trim()).filter(Boolean).slice(0, 12),
    notes: textValue(body.notes),
    source: oneOf(body.source, [...LEAD_SOURCES, 'other'], 'Source'),
  });
}

async function assertPhoneFree(phone, exceptId) {
  const key = phoneKey(phone);
  if (!key) return;
  const existing = await Customer.findOne({ phoneKey: key, ...(exceptId ? { _id: { $ne: exceptId } } : {}) });
  if (existing) {
    const err = httpError(409, `${existing.name} already has this phone number.`);
    err.existingId = existing._id;
    throw err;
  }
}

router.get('/', async (req, res) => {
  const match = {};
  const rx = searchRegex(req.query.q);
  if (rx) match.$or = [{ name: rx }, { phone: rx }, { email: rx }, { tags: rx }, { favouriteFlavour: rx }];

  const rows = await Customer.aggregate([
    { $match: match },
    { $sort: { updatedAt: -1 } },
    { $limit: 1000 },
    {
      $lookup: {
        from: 'orders',
        let: { cid: '$_id' },
        pipeline: [
          { $match: { $expr: { $eq: ['$customer', '$$cid'] }, status: { $ne: 'cancelled' } } },
          { $group: { _id: null, orders: { $sum: 1 }, spent: { $sum: '$total' }, lastOrderAt: { $max: '$dueAt' } } },
        ],
        as: 'stats',
      },
    },
    { $addFields: { stats: { $ifNull: [{ $first: '$stats' }, { orders: 0, spent: 0, lastOrderAt: null }] } } },
  ]);

  let customers = rows.map((c) => ({ ...c, nextOccasion: nextOccasion(c) }));
  if (req.query.upcoming) {
    customers = customers
      .filter((c) => c.nextOccasion && c.nextOccasion.inDays <= 30)
      .sort((a, b) => a.nextOccasion.inDays - b.nextOccasion.inDays);
  }
  res.json({ customers });
});

// Short list used by the order form's customer picker.
router.get('/lookup', async (req, res) => {
  const rx = searchRegex(req.query.q);
  const filter = rx ? { $or: [{ name: rx }, { phone: rx }] } : {};
  const customers = await Customer.find(filter)
    .sort({ updatedAt: -1 })
    .limit(12)
    .select('name phone address eggless favouriteFlavour')
    .lean();
  res.json({ customers });
});

router.get('/:id', async (req, res) => {
  const customer = await Customer.findById(assertId(req.params.id, 'customer')).lean();
  if (!customer) throw httpError(404, 'That customer was not found.');
  const [orders, leads] = await Promise.all([
    Order.find({ customer: customer._id }).sort({ dueAt: -1 }).limit(200).lean(),
    Lead.find({ customer: customer._id }).sort({ createdAt: -1 }).select('-activity').lean(),
  ]);
  res.json({ customer: { ...customer, nextOccasion: nextOccasion(customer) }, orders, leads });
});

router.post('/', async (req, res) => {
  const data = customerInput(req.body);
  await assertPhoneFree(data.phone);
  const customer = await Customer.create(data);
  res.status(201).json({ customer });
});

router.patch('/:id', async (req, res) => {
  const customer = await Customer.findById(assertId(req.params.id, 'customer'));
  if (!customer) throw httpError(404, 'That customer was not found.');
  const data = customerInput(req.body);
  if (data.phone !== undefined) await assertPhoneFree(data.phone, customer._id);
  customer.set(data);
  await customer.save();

  // Keep the name and phone printed on open orders in step.
  if (data.name !== undefined || data.phone !== undefined) {
    await Order.updateMany(
      { customer: customer._id, status: { $nin: ['delivered', 'cancelled'] } },
      { $set: { customerName: customer.name, phone: customer.phone } }
    );
  }
  res.json({ customer });
});

router.delete('/:id', requireAdmin, async (req, res) => {
  const id = assertId(req.params.id, 'customer');
  if (await Order.exists({ customer: id })) {
    throw httpError(409, 'This customer has orders, so they cannot be deleted. Remove their orders first.');
  }
  const customer = await Customer.findByIdAndDelete(id);
  if (!customer) throw httpError(404, 'That customer was not found.');
  await Lead.updateMany({ customer: id }, { $unset: { customer: 1 } });
  res.json({ ok: true });
});

export default router;
