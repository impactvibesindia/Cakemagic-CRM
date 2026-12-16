import { Notice } from '../models/Work.js';
import { User } from '../models/User.js';

// Live updates to open CRM screens (server-sent events). The database stays the source of truth:
// a message only says "this lead changed", and the screen reads it again.
const clients = new Map();
let nextId = 1;

export function openLive(req, res) {
  res.set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  res.write('retry: 4000\n\n');
  const id = nextId++;
  clients.set(id, { res, user: String(req.user._id), role: req.user.role });
  const beat = setInterval(() => res.write(': ok\n\n'), 25000);
  req.on('close', () => {
    clearInterval(beat);
    clients.delete(id);
  });
}

/** Tells every open screen (or only one person's) that something changed. Returns how many heard it. */
export function broadcast(type, data = {}, { user } = {}) {
  const text = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  let heard = 0;
  for (const client of clients.values()) {
    if (user && client.user !== String(user)) continue;
    try {
      client.res.write(text);
      heard += 1;
    } catch {
      /* the screen went away */
    }
  }
  return heard;
}

// Open screens now, for the live-update receipt the bot's steps show.
export const listeners = () => ({
  screens: clients.size,
  people: new Set([...clients.values()].map((c) => c.user)).size,
  admins: new Set([...clients.values()].filter((c) => c.role === 'admin').map((c) => c.user)).size,
  has: (user) => [...clients.values()].some((c) => c.user === String(user)),
});

/** Puts a row under the bell for each person and shows it at once on their open screens. */
export async function notify(users, { title, body, ref }) {
  const ids = [...new Set((Array.isArray(users) ? users : [users]).filter(Boolean).map(String))];
  if (!ids.length) return 0;
  await Notice.insertMany(ids.map((user) => ({ user, title: title.slice(0, 160), body: body?.slice(0, 300), ref })));
  for (const user of ids) broadcast('notice', { title, body, ref }, { user });
  return ids.length;
}

// Active people who do one of these jobs. Nobody has the job yet? Then the admins.
export async function peopleFor(jobs, { orAdmins = true } = {}) {
  const found = await User.find({ active: true, jobs: { $in: jobs } }).select('name email phone jobs available').lean();
  if (found.length || !orAdmins) return found;
  return User.find({ active: true, role: 'admin' }).select('name email phone jobs available').lean();
}
