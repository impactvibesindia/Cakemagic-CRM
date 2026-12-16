import { LEAD_SOURCES, OCCASIONS, OPEN_LEAD_STATUSES } from '../constants.js';
import { Lead } from '../models/Lead.js';
import { phoneKey } from './http.js';

// Follow-up dates are date-only (midnight UTC), like the ones picked in the app.
export function todayDate() {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

const clean = (value, max = 200) => {
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim().slice(0, max);
  return text || undefined;
};

function cleanNumber(value, max) {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(String(value).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n >= 0 && n <= max ? n : undefined;
}

function cleanDate(value) {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/**
 * Every channel (enquiry form, Meta webhooks, the capture API) creates leads through here.
 * If the same person already has an open lead, their new message is added to it instead.
 * Returns { lead, duplicate }.
 */
export async function ingestLead(input) {
  const source = LEAD_SOURCES.includes(input.source) ? input.source : 'website';
  const channel = clean(input.channel, 40) || source;
  const phone = clean(input.phone, 30);
  const handle = clean(input.handle, 80)?.replace(/^@/, '');
  const email = clean(input.email, 160)?.toLowerCase();
  const message = clean(input.message, 2000);
  const channelId = clean(input.channelId, 120);

  const or = [];
  if (channelId) or.push({ channelId });
  const key = phoneKey(phone);
  if (key) or.push({ phoneKey: key });
  if (handle) or.push({ source, handle });
  if (email) or.push({ email });

  const existing = or.length
    ? await Lead.findOne({ $or: or, status: { $in: OPEN_LEAD_STATUSES } }).sort({ updatedAt: -1 })
    : null;

  if (existing) {
    existing.activity.push({ kind: 'message', text: message || `New enquiry via ${channel}`, byName: channel });
    if (!existing.phone && phone) existing.phone = phone;
    if (!existing.email && email) existing.email = email;
    if (!existing.handle && handle) existing.handle = handle;
    if (!existing.channelId && channelId) existing.channelId = channelId;
    existing.followUpAt = todayDate();
    await existing.save();
    return { lead: existing, duplicate: true };
  }

  const lead = new Lead({
    name: clean(input.name, 120) || (handle ? `@${handle}` : phone) || `New ${channel} enquiry`,
    phone,
    email,
    handle,
    source,
    channel,
    channelId,
    message,
    occasion: OCCASIONS.includes(input.occasion) ? input.occasion : 'birthday',
    eventDate: cleanDate(input.eventDate),
    budget: cleanNumber(input.budget, 10000000),
    cake: {
      flavour: clean(input.flavour, 60),
      weightKg: cleanNumber(input.weightKg, 100),
      eggless: Boolean(input.eggless),
      theme: clean(input.theme, 200),
    },
    followUpAt: todayDate(),
  });
  lead.activity.push({ kind: 'system', text: `New lead from ${channel}`, byName: channel });
  if (message) lead.activity.push({ kind: 'message', text: message, byName: channel });
  await lead.save();
  return { lead, duplicate: false };
}
