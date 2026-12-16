import { Router } from 'express';
import { JOBS, ROLES } from '../constants.js';
import { assertId, httpError } from '../lib/http.js';
import { compact, oneOf, textValue } from '../lib/input.js';
import { hashPassword } from '../lib/security.js';
import { requireAdmin } from '../middleware/auth.js';
import { User } from '../models/User.js';

const router = Router();

// Names for "assigned to" pickers. Everyone can see these.
router.get('/options', async (req, res) => {
  const users = await User.find({ active: true }).sort({ name: 1 }).select('name role jobs available').lean();
  res.json({ users });
});

// Everyone can switch themselves off while away, so new leads go to the others.
router.patch('/me/available', async (req, res) => {
  const user = await User.findByIdAndUpdate(req.user._id, { $set: { available: Boolean(req.body?.available) } }, { returnDocument: 'after' });
  res.json({ user: user.toPublic() });
});

const jobsInput = (value) => (value === undefined ? undefined : [...new Set((Array.isArray(value) ? value : []).map((job) => oneOf(job, JOBS, 'Job')))]);

router.use(requireAdmin);

router.get('/', async (req, res) => {
  const users = await User.find().sort({ createdAt: 1 });
  res.json({ users: users.map((u) => u.toPublic()) });
});

router.post('/', async (req, res) => {
  const password = String(req.body?.password || '');
  if (password.length < 8) throw httpError(400, 'The password needs at least 8 characters.');
  const user = await User.create({
    name: textValue(req.body?.name),
    email: textValue(req.body?.email),
    role: oneOf(req.body?.role || 'staff', ROLES, 'Role'),
    jobs: jobsInput(req.body?.jobs) ?? [],
    phone: textValue(req.body?.phone),
    passwordHash: await hashPassword(password),
  });
  res.status(201).json({ user: user.toPublic() });
});

router.patch('/:id', async (req, res) => {
  const user = await User.findById(assertId(req.params.id, 'team member'));
  if (!user) throw httpError(404, 'That team member was not found.');

  const data = compact({
    name: textValue(req.body?.name),
    email: textValue(req.body?.email),
    role: oneOf(req.body?.role, ROLES, 'Role'),
    active: req.body?.active === undefined ? undefined : Boolean(req.body.active),
    jobs: jobsInput(req.body?.jobs),
    phone: textValue(req.body?.phone),
    available: req.body?.available === undefined ? undefined : Boolean(req.body.available),
  });
  const isSelf = String(user._id) === String(req.user._id);
  if (isSelf && (data.role === 'staff' || data.active === false)) {
    throw httpError(400, 'You cannot remove your own admin access or switch yourself off.');
  }
  const losingAdmin = user.role === 'admin' && (data.role === 'staff' || data.active === false);
  if (losingAdmin && (await User.countDocuments({ role: 'admin', active: true, _id: { $ne: user._id } })) === 0) {
    throw httpError(400, 'Keep at least one active admin.');
  }

  user.set(data);
  if (data.active === false) user.tokenVersion += 1;
  if (req.body?.password) {
    const password = String(req.body.password);
    if (password.length < 8) throw httpError(400, 'The password needs at least 8 characters.');
    user.passwordHash = await hashPassword(password);
    user.tokenVersion += 1;
  }
  await user.save();
  res.json({ user: user.toPublic() });
});

export default router;
