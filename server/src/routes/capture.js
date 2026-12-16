import { Router } from 'express';
import { LEAD_SOURCES } from '../constants.js';
import { httpError } from '../lib/http.js';
import { ingestLead } from '../lib/leadIntake.js';
import { createLimiter } from '../lib/rateLimit.js';
import { safeEqual } from '../lib/security.js';
import { ensureSettings } from '../models/Setting.js';

// Lets other systems (a chatbot, Zapier/Make, the bakery website's server) drop leads straight
// into the CRM. Server to server only: send the key in X-Capture-Key.
const router = Router();
const limiter = createLimiter({ max: 120, windowMs: 60 * 1000 });

router.post('/lead', async (req, res) => {
  if (limiter.blockedFor(req.ip)) throw httpError(429, 'Too many leads at once. Slow down.');
  limiter.hit(req.ip);

  const settings = await ensureSettings({ secrets: true });
  if (!safeEqual(req.get('X-Capture-Key'), settings.captureKey)) {
    throw httpError(401, 'The capture key is missing or wrong.');
  }

  const body = req.body || {};
  if (!LEAD_SOURCES.includes(body.source)) {
    throw httpError(400, `"source" is required: ${LEAD_SOURCES.join(', ')}.`);
  }
  const { lead, duplicate } = await ingestLead({ ...body, channel: body.channel || 'API' });
  res.status(duplicate ? 200 : 201).json({ ok: true, leadId: lead._id, duplicate });
});

export default router;
