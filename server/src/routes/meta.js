import crypto from 'node:crypto';
import { Router } from 'express';
import { ingestLead } from '../lib/leadIntake.js';
import { graph } from '../lib/metaGraph.js';
import { safeEqual } from '../lib/security.js';
import { ensureSettings, Setting } from '../models/Setting.js';

// One webhook for Meta: WhatsApp messages, Messenger and Instagram messages, and Lead Ad forms.
// Set it up in the Meta app: Callback URL = <your site>/api/meta/webhook, Verify token = the one in Lead sources.
const router = Router();

// Meta calls this once to confirm the address belongs to us.
router.get('/webhook', async (req, res) => {
  const settings = await ensureSettings({ secrets: true });
  if (req.query['hub.mode'] === 'subscribe' && safeEqual(req.query['hub.verify_token'], settings.metaVerifyToken)) {
    return res.status(200).type('text/plain').send(String(req.query['hub.challenge'] || ''));
  }
  res.sendStatus(403);
});

router.post('/webhook', async (req, res) => {
  const settings = await ensureSettings({ secrets: true });
  if (!settings.metaAppSecret) return res.sendStatus(403);

  // Only accept events signed with our app secret.
  const expected = `sha256=${crypto.createHmac('sha256', settings.metaAppSecret).update(req.rawBody || '').digest('hex')}`;
  if (!safeEqual(req.get('X-Hub-Signature-256'), expected)) return res.sendStatus(401);

  // Answer Meta straight away, then file the leads.
  res.sendStatus(200);
  try {
    const notes = await handleEvent(req.body || {}, settings);
    if (notes.length) {
      await Setting.updateOne(
        { _id: 'bakery' },
        { $set: { metaLastEventAt: new Date(), metaLastEventNote: notes.slice(0, 3).join(', ').slice(0, 200) } }
      );
    }
  } catch (err) {
    console.error('Meta webhook:', err.message);
    await Setting.updateOne({ _id: 'bakery' }, { $set: { metaLastEventAt: new Date(), metaLastEventNote: `Problem: ${err.message}`.slice(0, 200) } });
  }
});

function whatsappText(message) {
  switch (message.type) {
    case 'text':
      return message.text?.body;
    case 'button':
      return message.button?.text;
    case 'interactive':
      return message.interactive?.button_reply?.title || message.interactive?.list_reply?.title;
    case 'image':
    case 'video':
    case 'document':
      return `[${message.type}] ${message[message.type]?.caption || ''}`.trim();
    case 'location':
      return `[location] ${message.location?.name || ''} ${message.location?.address || ''}`.trim();
    default:
      return `[${message.type || 'message'}]`;
  }
}

async function profileFor(settings, id, isInstagram) {
  if (!settings.metaPageToken) return {};
  try {
    const data = await graph(settings, id, { fields: isInstagram ? 'name,username' : 'first_name,last_name' });
    return {
      name: data.name || [data.first_name, data.last_name].filter(Boolean).join(' ') || undefined,
      username: data.username,
    };
  } catch {
    return {};
  }
}

async function leadFromAdForm(settings, value) {
  const leadgenId = value?.leadgen_id;
  if (!leadgenId) return null;
  let data = null;
  try {
    data = await graph(settings, leadgenId, { fields: 'field_data,created_time,platform,form_id,ad_name' });
  } catch (err) {
    await ingestLead({
      source: 'facebook',
      channel: 'Lead ad',
      channelId: `fbl:${leadgenId}`,
      name: 'Lead ad enquiry',
      message: `A lead form was filled in, but its details could not be read (${err.message}). Check the Page access token in Lead sources.`,
    });
    return 'Lead ad (details missing)';
  }

  const fields = Object.fromEntries((data.field_data || []).map((f) => [String(f.name).toLowerCase(), (f.values || []).join(', ')]));
  const known = new Set(['full_name', 'first_name', 'last_name', 'phone_number', 'phone', 'email']);
  const extras = Object.entries(fields)
    .filter(([key]) => !known.has(key))
    .map(([key, val]) => `${key.replace(/_/g, ' ')}: ${val}`);
  const isInstagram = data.platform === 'ig';
  await ingestLead({
    source: isInstagram ? 'instagram' : 'facebook',
    channel: isInstagram ? 'Instagram lead ad' : 'Facebook lead ad',
    channelId: `fbl:${leadgenId}`,
    name: fields.full_name || [fields.first_name, fields.last_name].filter(Boolean).join(' '),
    phone: fields.phone_number || fields.phone,
    email: fields.email,
    eventDate: Object.entries(fields).find(([key]) => key.includes('date'))?.[1],
    message: [`Filled in the lead form${data.ad_name ? ` on the ad "${data.ad_name}"` : ''}.`, ...extras].join('\n'),
  });
  return isInstagram ? 'Instagram lead ad' : 'Facebook lead ad';
}

async function handleEvent(body, settings) {
  const notes = [];

  if (body.object === 'whatsapp_business_account') {
    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value || {};
        for (const message of value.messages || []) {
          const contact = (value.contacts || []).find((c) => c.wa_id === message.from) || value.contacts?.[0];
          await ingestLead({
            source: 'whatsapp',
            channel: 'WhatsApp',
            channelId: `wa:${message.from}`,
            phone: `+${message.from}`,
            name: contact?.profile?.name,
            message: whatsappText(message),
          });
          notes.push('WhatsApp message');
        }
      }
    }
  }

  if (body.object === 'page' || body.object === 'instagram') {
    const isInstagram = body.object === 'instagram';
    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        if (change.field === 'leadgen') {
          const note = await leadFromAdForm(settings, change.value);
          if (note) notes.push(note);
        }
      }
      for (const event of entry.messaging || []) {
        const senderId = event.sender?.id;
        if (!event.message || event.message.is_echo || !senderId || senderId === entry.id) continue;
        const profile = await profileFor(settings, senderId, isInstagram);
        const text =
          event.message.text || (event.message.attachments?.length ? `[${event.message.attachments[0].type}]` : '[message]');
        await ingestLead({
          source: isInstagram ? 'instagram' : 'facebook',
          channel: isInstagram ? 'Instagram DM' : 'Messenger',
          channelId: `${isInstagram ? 'ig' : 'fb'}:${senderId}`,
          name: profile.name,
          handle: profile.username,
          message: text,
        });
        notes.push(isInstagram ? 'Instagram DM' : 'Messenger message');
      }
    }
  }

  return notes;
}

export default router;
