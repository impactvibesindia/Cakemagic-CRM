import crypto from 'node:crypto';
import { Router } from 'express';
import { httpError } from '../lib/http.js';
import { gatewayEvent } from '../lib/payments.js';
import { safeEqual } from '../lib/security.js';
import { GatewayEvent } from '../models/BotLink.js';
import { ensureSettings } from '../models/Setting.js';

// Razorpay tells us about payments here. The message counts only with Razorpay's own signature
// over the exact bytes it sent, and each message is handled once.
const router = Router();

router.post('/razorpay', async (req, res) => {
  const settings = await ensureSettings({ secrets: true });
  if (!settings.payWebhookSecret) throw httpError(503, 'Payments are not set up yet.');
  const raw = req.rawBody || Buffer.alloc(0);
  const expected = crypto.createHmac('sha256', settings.payWebhookSecret).update(raw).digest('hex');
  if (!safeEqual(expected, req.get('X-Razorpay-Signature'))) throw httpError(401, 'The signature does not match.');

  const id = req.get('X-Razorpay-Event-Id') || crypto.createHash('sha256').update(raw).digest('hex');
  try {
    await GatewayEvent.create({ _id: id, event: String(req.body?.event || '').slice(0, 80) });
  } catch (err) {
    if (err?.code === 11000) return res.json({ ok: true, duplicate: true });
    throw err;
  }
  try {
    res.json({ ok: true, result: await gatewayEvent(req.body) });
  } catch (err) {
    // Forget it, so Razorpay's next try is handled.
    await GatewayEvent.deleteOne({ _id: id });
    throw err;
  }
});

export default router;
