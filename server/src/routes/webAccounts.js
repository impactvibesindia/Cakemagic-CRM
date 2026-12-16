import { Router } from 'express';
import { assertId, httpError, searchRegex } from '../lib/http.js';
import { requireAdmin } from '../middleware/auth.js';
import { Order } from '../models/Order.js';
import { WebAccount } from '../models/WebAccount.js';

// Admin view of the customers who signed up on the website.
const router = Router();
router.use(requireAdmin);

function view(a, orderCounts) {
  return {
    _id: a._id,
    name: a.name,
    phone: a.phone,
    email: a.email || '',
    active: a.active,
    addresses: (a.addresses || []).length,
    customer: a.customer,
    orders: orderCounts.get(String(a._id)) || 0,
    lastLoginAt: a.lastLoginAt,
    createdAt: a.createdAt,
  };
}

router.get('/', async (req, res) => {
  const rx = searchRegex(req.query.q);
  const filter = rx ? { $or: [{ name: rx }, { phone: rx }, { email: rx }] } : {};
  const accounts = await WebAccount.find(filter).sort({ createdAt: -1 }).limit(300).lean();
  const counts = await Order.aggregate([
    { $match: { account: { $in: accounts.map((a) => a._id) } } },
    { $group: { _id: '$account', n: { $sum: 1 } } },
  ]);
  const orderCounts = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json({ accounts: accounts.map((a) => view(a, orderCounts)), total: await WebAccount.countDocuments() });
});

// Block or unblock. Blocking also logs the customer out everywhere.
router.patch('/:id', async (req, res) => {
  const account = await WebAccount.findById(assertId(req.params.id, 'account'));
  if (!account) throw httpError(404, 'That account was not found.');
  if (req.body?.active !== undefined) {
    account.active = Boolean(req.body.active);
    if (!account.active) account.tokenVersion = (account.tokenVersion || 0) + 1;
  }
  await account.save();
  res.json({ ok: true, active: account.active });
});

export default router;
