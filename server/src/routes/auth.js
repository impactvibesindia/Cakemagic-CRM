import { Router } from 'express';
import { httpError } from '../lib/http.js';
import { createLimiter } from '../lib/rateLimit.js';
import { burnPasswordCheck, hashPassword, verifyPassword } from '../lib/security.js';
import { clearSessionCookie, requireAuth, setSessionCookie } from '../middleware/auth.js';
import { User } from '../models/User.js';

const router = Router();
const loginLimiter = createLimiter({ max: 8, windowMs: 15 * 60 * 1000 });

router.post('/login', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!email || !password) throw httpError(400, 'Enter your email and password.');

  const key = `${req.ip}|${email}`;
  const wait = loginLimiter.blockedFor(key);
  if (wait) {
    res.set('Retry-After', String(wait));
    throw httpError(429, `Too many tries. Please wait ${Math.ceil(wait / 60)} minute(s) and try again.`);
  }

  const user = await User.findOne({ email }).select('+passwordHash');
  let ok = false;
  if (user) ok = await verifyPassword(password, user.passwordHash);
  else await burnPasswordCheck(password);

  if (!ok) {
    loginLimiter.hit(key);
    throw httpError(401, "That email and password don't match. Try again.");
  }
  if (!user.active) throw httpError(403, 'This account is switched off. Ask your admin to turn it back on.');

  loginLimiter.reset(key);
  user.lastLoginAt = new Date();
  await user.save();
  setSessionCookie(res, user);
  res.json({ user: user.toPublic() });
});

router.post('/logout', (req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user.toPublic() });
});

router.post('/password', requireAuth, async (req, res) => {
  const current = String(req.body?.currentPassword || '');
  const next = String(req.body?.newPassword || '');
  if (next.length < 8) throw httpError(400, 'The new password needs at least 8 characters.');

  const user = await User.findById(req.user._id).select('+passwordHash');
  if (!(await verifyPassword(current, user.passwordHash))) throw httpError(400, 'Your current password is not right.');

  user.passwordHash = await hashPassword(next);
  user.tokenVersion += 1; // signs out other devices
  await user.save();
  setSessionCookie(res, user);
  res.json({ ok: true });
});

export default router;
