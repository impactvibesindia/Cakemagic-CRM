import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import mongoose from 'mongoose';
import { config } from './config.js';
import { errorHandler } from './lib/http.js';
import { releasePlanned } from './lib/orderFlow.js';
import { deliver } from './lib/outbox.js';
import { checkPayments } from './lib/payments.js';
import { remindCustomers } from './lib/retention.js';
import { requireAppHeader, requireAuth } from './middleware/auth.js';
import { ensureCategories } from './models/Category.js';
import { ensureSettings } from './models/Setting.js';
import { ensureStore } from './models/Store.js';
import authRoutes from './routes/auth.js';
import botRoutes, { needsSignature } from './routes/bot.js';
import captureRoutes from './routes/capture.js';
import categoryRoutes from './routes/categories.js';
import offerRoutes from './routes/offers.js';
import metaRoutes from './routes/meta.js';
import publicRoutes from './routes/public.js';
import accountRoutes from './routes/account.js';
import { migrateOrderStatuses } from './lib/migrations.js';
import webAccountRoutes from './routes/webAccounts.js';
import customerRoutes from './routes/customers.js';
import dashboardRoutes from './routes/dashboard.js';
import leadRoutes from './routes/leads.js';
import leadStepRoutes from './routes/leadSteps.js';
import mediaRoutes from './routes/media.js';
import orderRoutes from './routes/orders.js';
import payRoutes from './routes/pay.js';
import productRoutes from './routes/products.js';
import settingRoutes from './routes/settings.js';
import storeRoutes from './routes/stores.js';
import userRoutes from './routes/users.js';
import workRoutes from './routes/work.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);
// Photos from WhatsApp and voice notes from staff are bigger than other requests. The bot's requests
// must be signed before anything is read.
const keepRaw = (req, res, buf) => {
  req.rawBody = buf;
};
app.use('/api/bot', needsSignature, express.json({ limit: '12mb', verify: keepRaw }));
app.use('/api/media', requireAppHeader, requireAuth, express.json({ limit: '12mb' }));
// Meta and Razorpay sign the exact bytes they send, so their webhooks need the raw body too.
app.use(
  express.json({
    limit: '1mb',
    verify: (req, res, buf) => {
      if (/^\/api\/(meta|pay)\//.test(req.originalUrl)) req.rawBody = buf;
    },
  })
);
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'same-origin');
  next();
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true, db: mongoose.connection.readyState === 1 ? 'connected' : 'not connected' });
});

// Key-protected lead intake for other systems. Sits before the app-only checks.
app.use('/api/capture', captureRoutes);
app.use('/api/meta', metaRoutes);
app.use('/api/bot', botRoutes);
app.use('/api/pay', payRoutes);

// The customer website may live on another address (Vercel, Netlify). Only /api/public is shared with it.
app.use('/api/public', (req, res, next) => {
  const origin = req.get('Origin');
  if (origin && websiteOriginAllowed(origin)) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With, Authorization');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
    res.set('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});

app.use('/api', requireAppHeader);
app.use('/api/auth', authRoutes);
app.use('/api/public/account', accountRoutes);
app.use('/api/public', publicRoutes);
app.use('/api', requireAuth);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/leads', leadStepRoutes);
app.use('/api/leads', leadRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/products', productRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/offers', offerRoutes);
app.use('/api/web-accounts', webAccountRoutes);
app.use('/api/users', userRoutes);
app.use('/api/settings', settingRoutes);
app.use('/api/stores', storeRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api', workRoutes);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// In production the built React app (client/dist) is served from here too.
const dist = path.resolve(here, '../../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get('/{*splat}', (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use(errorHandler);

function websiteOriginAllowed(origin) {
  if (config.websiteOrigins.includes(origin)) return true;
  return !config.isProd && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

// Plain-language hints for the usual MongoDB Atlas failures.
function mongoHint(err) {
  const text = `${err?.message || ''} ${err?.cause?.message || ''}`;
  if (/bad auth|authentication failed/i.test(text)) {
    return 'Atlas rejected the username or password in MONGODB_URI. Check them under Atlas > Database Access. Special characters in the password (@ : / ? # %) must be URL-encoded.';
  }
  if (/querySrv|ENOTFOUND|EREFUSED|ETIMEOUT.*_mongodb/i.test(text)) {
    return 'The cluster address could not be looked up (DNS). Check the cluster name in MONGODB_URI, or switch this PC to DNS 8.8.8.8 / 1.1.1.1.';
  }
  if (/whitelist|not authorized|Server selection timed out|ECONNREFUSED|ETIMEDOUT|ReplicaSetNoPrimary/i.test(text)) {
    return "This computer's IP address is probably not on the Atlas allow list (Atlas > Network Access > Add IP address). Home and mobile IPs change often. A firewall or office network blocking port 27017 does the same.";
  }
  return '';
}

try {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 15000 });
} catch (err) {
  console.error(`Could not reach MongoDB at ${config.mongoUri.replace(/\/\/[^@]*@/, '//***@')}`);
  console.error(err.message);
  const hint = mongoHint(err);
  if (hint) console.error(`Hint: ${hint}`);
  process.exit(1);
}
console.log(`Connected to MongoDB database "${mongoose.connection.name}"`);
await ensureSettings();
await ensureCategories();
await migrateOrderStatuses();
await ensureStore();

// Regular work: waiting messages to the WhatsApp platform, payments whose message got lost, planned
// orders whose day has come, and reminders. Each job waits for its last round to finish.
function every(ms, name, work) {
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await work();
    } catch (err) {
      console.error(`[${name}] ${err.message}`);
    } finally {
      busy = false;
    }
  }, ms).unref();
}
every(15000, 'whatsapp', deliver);
every(30000, 'payments', checkPayments);
every(60000, 'production', releasePlanned);
every(15 * 60000, 'reminders', remindCustomers);

// Express 5 hands start-up errors (such as the port being taken) to this callback.
app.listen(config.port, (err) => {
  if (err) {
    console.error(
      err.code === 'EADDRINUSE'
        ? `Port ${config.port} is already in use. Is another copy of the CRM API running?`
        : `Could not start the API: ${err.message}`
    );
    process.exit(1);
  }
  console.log(`Cake Magic CRM API running on http://localhost:${config.port}`);
});
