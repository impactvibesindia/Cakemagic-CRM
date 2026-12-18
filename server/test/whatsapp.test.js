// The WhatsApp link end to end, against the real server, a throw-away local database, a stand-in for
// the WhatsApp platform and a stand-in for the payment gateway. Run with: npm test
// TEST_MONGODB_URI must be a local address; the tests wipe the database they use.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const BASE_DB = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/cakemagic_crm_test';
assert.match(BASE_DB, /^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/[a-z0-9_]*test/i, 'Tests only run on a local database whose name holds "test".');
const PORT = 5998;
const HOOK = 5997;
const GATE = 5996;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = `http://localhost:${PORT}`;
const ENV = { ...process.env, PORT: String(PORT), MONGODB_URI: BASE_DB, AUTH_SECRET: 'x'.repeat(40), ADMIN_EMAIL: 'admin@example.test', ADMIN_PASSWORD: 'Test@12345', ADMIN_NAME: 'Asha Admin', NODE_ENV: 'development', TZ: 'Asia/Kolkata', RAZORPAY_API_BASE: `http://localhost:${GATE}/v1/`, WEBSITE_ORIGINS: '' };

let server;
let hook;
let gate;
let cookie;
let key;
let db;
let mongoose;
const events = [];
const links = new Map();
let hookDown = false;
// What the stand-in answers about the order message of a website order; null is an app from before it.
let orderAnswer = { state: 'sent', note: '', message: 'a'.repeat(24), ready: false };
let orderNow = { state: 'sent', note: '' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, what, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Waited too long for ${what}`);
    await sleep(60);
  }
}
const sign = (secret, time, method, route, body) => `sha256=${crypto.createHmac('sha256', secret).update(`${time}.${method}.${route}.${body}`).digest('hex')}`;

async function start() {
  server = spawn(process.execPath, ['src/index.js'], { cwd: ROOT, env: ENV, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stderr.on('data', (d) => process.env.SHOW && process.stderr.write(d));
  await until(() => fetch(`${API}/api/health`).then((r) => r.ok, () => false), 'the CRM to start', 20000);
}
const stop = async () => {
  if (!server || server.exitCode !== null) return;
  const gone = new Promise((r) => server.once('exit', r));
  server.kill();
  await gone;
};

async function staff(method, route, body, { as = cookie, expect } = {}) {
  const res = await fetch(`${API}/api${route}`, { method, headers: { Cookie: as, 'X-Requested-With': 'CakeMagic', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json();
  if (expect) assert.equal(res.status, expect, `${method} ${route}: ${JSON.stringify(data)}`);
  else assert.ok(res.ok, `${method} ${route}: ${res.status} ${JSON.stringify(data)}`);
  return data;
}
async function login(email, password) {
  const res = await fetch(`${API}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'CakeMagic' }, body: JSON.stringify({ email, password }) });
  assert.equal(res.status, 200);
  return res.headers.get('set-cookie').split(';')[0];
}
async function bot(route, body, { secret = key, time = Date.now(), tamper = '' } = {}) {
  const text = JSON.stringify(body);
  const res = await fetch(`${API}/api/bot${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CakeMagic-Time': String(time), 'X-CakeMagic-Signature': sign(secret, time, 'POST', `/api/bot${route}`, text) }, body: text + tamper });
  return { status: res.status, ...(await res.json()) };
}
let n = 0;
const PHONE = '+919000000001';
function chat(phone = PHONE) {
  const s = { lead: '', order: '' };
  const act = async (action, data = {}, extra = {}) => {
    const out = await bot('/action', { action, phone, name: 'Wa Name', chat: 'chat-1', lead: s.lead, order: s.order, data, key: `t-${++n}`, step: action, ...extra });
    assert.equal(out.status, 200, `${action}: ${JSON.stringify(out)}`);
    if (out.lead) s.lead = out.lead;
    if (out.order) s.order = out.order;
    return out;
  };
  return Object.assign(act, { s, state: () => bot('/state', { ...s, phone }) });
}
const soon = () => {
  const d = new Date(Date.now() + 3 * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

before(async () => {
  mongoose = (await import('mongoose')).default;
  await mongoose.connect(BASE_DB);
  db = mongoose.connection.db;
  await db.dropDatabase();
  hook = http
    .createServer((req, res) => {
      let text = '';
      req.on('data', (d) => (text += d));
      req.on('end', () => {
        const ok = req.headers['x-cakemagic-signature'] === sign(key, req.headers['x-cakemagic-time'], 'POST', req.url, text);
        if (hookDown) return void res.writeHead(500).end('{}');
        if (!ok) return void res.writeHead(401).end('{}');
        if (req.url.endsWith('/events')) events.push(JSON.parse(text));
        const placed = req.url.endsWith('/events') && JSON.parse(text).event === 'order.placed' && orderAnswer;
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(req.url.endsWith('/messages') ? { messages: [{ id: 'm1', text: 'Hi', from: 'customer' }] } : req.url.endsWith('/order-message') ? orderNow : { ok: true, ...(placed ? { notice: placed } : {}) }));
      });
    })
    .listen(HOOK);
  gate = http
    .createServer((req, res) => {
      let text = '';
      req.on('data', (d) => (text += d));
      req.on('end', () => {
        const reply = (data, code = 200) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
        if (req.method === 'POST' && req.url === '/v1/payment_links') {
          const body = JSON.parse(text);
          const link = { id: `plink_${links.size + 1}`, short_url: `https://pay.example/${links.size + 1}`, status: 'created', ...body };
          links.set(link.id, link);
          return reply(link);
        }
        const id = req.url.split('/')[3];
        if (req.url.endsWith('/cancel')) links.get(id).status = 'cancelled';
        return links.has(id) ? reply(links.get(id)) : reply({ error: { description: 'no such link' } }, 404);
      });
    })
    .listen(GATE);
  await new Promise((resolve, reject) => {
    const seed = spawn(process.execPath, ['scripts/seed.js'], { cwd: ROOT, env: ENV, stdio: 'ignore' });
    seed.on('exit', (code) => (code ? reject(new Error('seed failed')) : resolve()));
  });
  await start();
  cookie = await login('admin@example.test', 'Test@12345');
  key = (await staff('GET', '/settings')).settings.botKey;
  assert.ok(key?.length > 30);
  const add = (name, jobs) => staff('POST', '/users', { name, email: `${name.toLowerCase()}@example.test`, password: 'Test@12345', jobs });
  for (const [name, jobs] of [['Sara', ['sales']], ['Sunil', ['sales']], ['Manoj', ['sales-manager']], ['Chandra', ['chef']], ['Ravi', ['delivery']], ['Meera', ['store-manager']]]) await add(name, jobs);
});
after(async () => {
  await stop();
  hook?.close();
  gate?.close();
  await db?.dropDatabase();
  await mongoose?.disconnect();
});

test('the bot door needs a fresh signature made with the right key', async () => {
  const body = { action: 'customer.identify', phone: PHONE };
  assert.equal((await fetch(`${API}/api/bot/action`, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } })).status, 401);
  assert.equal((await bot('/action', body, { secret: 'wrong' })).status, 401);
  assert.equal((await bot('/action', body, { time: Date.now() - 6 * 60000 })).status, 401);
  assert.equal((await bot('/action', body, { tamper: ' ' })).status, 401);
  assert.equal((await bot('/action', body)).status, 200);
  assert.equal((await bot('/connect', { callbackUrl: 'http://evil.example/x' })).status, 400);
  const linked = await bot('/connect', { callbackUrl: `http://localhost:${HOOK}/x/events`, inboxUrl: 'http://localhost:5173/inbox', businessName: 'Cake-Magic' });
  assert.equal(linked.status, 200);
  assert.ok(linked.crm.missing.includes('Google review link'));
  // The key and the payment secrets are never shown to staff who are not admins.
  const sara = await login('sara@example.test', 'Test@12345');
  const seen = JSON.stringify(await staff('GET', '/settings', undefined, { as: sara }));
  assert.ok(!seen.includes(key));
});

const vera = chat();
test('an enquiry fills one lead, field by field, however messages arrive', async () => {
  assert.equal((await vera('customer.identify')).outcome, 'no');
  await vera('customer.create');
  assert.equal((await vera('customer.identify')).outcome, 'yes');
  // Several starts in the same moment: one lead.
  const both = await Promise.all([1, 2, 3].map(() => chat()('lead.upsert', { orderType: 'custom' })));
  assert.equal(new Set(both.map((b) => b.lead)).size, 1);
  await vera('lead.upsert', { orderType: 'custom' });
  assert.equal(vera.s.lead, both[0].lead);
  assert.equal((await bot('/action', { action: 'lead.update', phone: PHONE, lead: vera.s.lead, data: { name: '12345' } })).status, 400);
  await vera('lead.update', { name: 'Priya Sharma' });
  await vera('lead.update', { occasion: 'Birthday' });
  const { file } = await bot('/file', { base64: PNG, mimeType: 'image/png', externalId: 'wamid-1' });
  assert.equal((await bot('/file', { base64: PNG, mimeType: 'image/png', externalId: 'wamid-1' })).file.id, file.id);
  assert.equal((await bot('/file', { base64: PNG, mimeType: 'text/html' })).status, 400);
  await vera('lead.images', { files: [file.id] });
  await vera('lead.images', { files: [file.id] });
  await vera('lead.stage', { stage: 'in_progress' });
  const { lead } = await staff('GET', `/leads/${vera.s.lead}`);
  assert.equal(lead.name, 'Priya Sharma');
  assert.equal(lead.stage, 'in_progress');
  assert.equal(lead.status, 'contacted');
  assert.equal(lead.images.length, 1);
  assert.equal((await fetch(`${API}/api/media/${file.id}`)).status, 401);
  assert.equal((await fetch(`${API}/api/media/${file.id}`, { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await db.collection('customers').findOne({ phoneKey: '9000000001' })).name, 'Priya Sharma');
});

test('dates, times and delivery area are checked with the shop settings', async () => {
  const days = await vera('list.dates');
  assert.equal(days.options.length, 9);
  const times = await vera('list.times', { date: soon() });
  assert.equal(times.options[0].value, '09:00');
  assert.equal((await vera('slots.check', { date: soon(), time: '1700' })).outcome, 'yes');
  const late = await vera('slots.check', { date: soon(), time: '23:30' });
  assert.equal(late.outcome, 'no');
  assert.match(late.vars.slot_alternatives, /Free times/);
  assert.equal((await vera('slots.check', { date: '2020-01-01', time: '10:00' })).outcome, 'no');
  await staff('PATCH', '/settings', { bot: { deliveryMode: 'pincode', pincodes: '500032, 500081' } });
  assert.equal((await vera('delivery.check', { address: 'Flat 4, Lake View, Gachibowli 500032' })).outcome, 'yes');
  const far = await vera('delivery.check', { address: 'Flat 4, Beach Road, Vizag 530001' });
  assert.equal(far.outcome, 'no');
  assert.match(far.vars.area_problem, /530001/);
  await staff('PATCH', '/settings', { bot: { pincodes: '12' } }, { expect: 400 });
  await staff('PATCH', '/settings', { bot: { deliveryMode: 'all' } });
});

test('confirming gives one enquiry number and one salesperson', async () => {
  const done = await vera('lead.complete', { fulfilment: 'Home Delivery', date: soon(), time: '1700', address: 'Flat 4, Lake View, Gachibowli 500032', location: { latitude: 17.44, longitude: 78.34 }, receiverName: 'Anil', receiverPhone: '9000000002', cakeMessage: 'Happy Birthday Mia', instructions: 'Less sugar' });
  assert.equal(done.vars.missing_details, '');
  assert.match(done.vars.enquiry_summary, /Happy Birthday Mia/);
  assert.match(done.vars.enquiry_summary, /Attached \(1\)/);
  const taps = [chat(), chat()];
  taps.forEach((c) => Object.assign(c.s, vera.s));
  const [a, b] = await Promise.all(taps.map((c) => c('lead.confirm')));
  assert.equal(a.vars.enquiry_id, b.vars.enquiry_id);
  assert.match(a.vars.enquiry_id, /^CME-\d+$/);
  await vera('lead.stage', { stage: 'qualified' });
  assert.equal((await vera('lead.rules')).vars.salesperson_available, 'yes');
  const given = await vera('lead.assign');
  await vera('lead.assign');
  assert.ok(['Sara', 'Sunil'].includes(given.vars.salesperson_name));
  await vera('lead.notify');
  await vera('lead.notify');
  const lead = await db.collection('leads').findOne({ _id: new mongoose.Types.ObjectId(vera.s.lead) });
  assert.equal(lead.assignments.length, 1);
  assert.equal(await db.collection('notices').countDocuments({ user: lead.assignedTo }), 1);
  assert.equal(given.sync.salesperson, given.vars.salesperson_name);
});

test('another phone number can never reach this lead or order', async () => {
  const out = await bot('/action', { action: 'lead.update', phone: '+919111111111', lead: vera.s.lead, data: { name: 'Stranger' } });
  assert.equal(out.status, 403);
  assert.equal((await bot('/state', { lead: vera.s.lead, phone: '+919111111111' })).status, 403);
});

test('only the salesperson sets weight, flavour and price; the platform hears about every step', async () => {
  await vera('bot.pause');
  await staff('POST', `/leads/${vera.s.lead}/step`, { action: 'review' });
  await vera('chat.agent_replied', { agent: 'Sara' });
  await staff('POST', `/leads/${vera.s.lead}/step`, { action: 'feasible' });
  await staff('PUT', `/leads/${vera.s.lead}/quotation`, { weightKg: 2 });
  assert.equal((await vera.state()).milestones.quotation_flavour, undefined);
  await staff('POST', `/leads/${vera.s.lead}/quotation/generate`, undefined, { expect: 400 });
  await staff('PUT', `/leads/${vera.s.lead}/quotation`, { flavour: 'Chocolate Truffle', cakePrice: 2000, customisation: 500, deliveryCharge: 100, discount: 100, taxPercent: 5 });
  await staff('PUT', `/leads/${vera.s.lead}/quotation`, { advancePercent: 10 }, { expect: 400 });
  await staff('POST', `/leads/${vera.s.lead}/quotation/generate`);
  const state = await vera.state();
  assert.ok(state.milestones.quotation_generated);
  assert.equal(state.vars.quotation_total, '₹2,625');
  assert.equal(state.vars.required_advance, '₹1,313');
  await until(() => events.some((e) => e.reached.includes('quotation_generated')), 'the update about the quotation');
  // Before it is accepted nobody can ask for money or make an order.
  assert.equal((await vera('payment.create', { purpose: 'advance' })).outcome, 'problem');
  assert.equal((await vera('order.create')).outcome, 'problem');
  await vera('quotation.sent');
  assert.equal((await staff('GET', `/leads/${vera.s.lead}`)).lead.stage, 'quotation_sent');
});

test('asking for changes starts a new round, and accepting waits for money', async () => {
  await vera('quotation.changes', { note: 'Smaller cake' });
  let state = await vera.state();
  assert.equal(state.milestones.quotation_sent, undefined);
  assert.equal(state.milestones.lead_consulted, undefined);
  const first = (await staff('GET', `/leads/${vera.s.lead}/work`)).quotation.quoteNo;
  await staff('PUT', `/leads/${vera.s.lead}/quotation`, { weightKg: 1.5, cakePrice: 1500 });
  await staff('POST', `/leads/${vera.s.lead}/quotation/generate`);
  await vera('quotation.sent');
  const work = await staff('GET', `/leads/${vera.s.lead}/work`);
  assert.notEqual(work.quotation.quoteNo, first);
  assert.equal(work.quotations.length, 2);
  await vera('quotation.accept');
  await vera('quotation.accept');
  state = await vera.state();
  assert.ok(state.milestones.quotation_accepted);
  assert.equal((await vera('order.create')).outcome, 'problem');
});

test('an order comes only from a verified payment, and only once', async () => {
  // By hand first: a UPI ID and a screenshot, which proves nothing.
  await staff('PATCH', '/settings', { pay: { upiId: 'cakemagic@bank', upiName: 'Cake Magic' } });
  const manual = await vera('payment.create', { purpose: 'advance' });
  assert.match(manual.vars.payment_message, /cakemagic@bank/);
  const { file } = await bot('/file', { base64: PNG, mimeType: 'image/png', externalId: 'wamid-proof' });
  await vera('payment.proof', { files: [file.id] });
  assert.equal((await vera.state()).milestones.payment_verified, undefined);
  assert.equal(await db.collection('orders').countDocuments(), 0);

  // Then with the gateway.
  await staff('PATCH', '/settings', { pay: { provider: 'razorpay', keyId: 'rzp_test_1' }, payKeySecret: 'k'.repeat(20), payWebhookSecret: 'hook-secret' });
  const online = await vera('payment.create', { purpose: 'advance' });
  assert.match(online.vars.payment_link, /^https:\/\/pay\.example/);
  assert.equal((await vera('payment.create', { purpose: 'advance' })).vars.payment_link, online.vars.payment_link);
  const link = [...links.values()].at(-1);
  const tell = async (event, extra = {}, secret = 'hook-secret', id = `evt-${event}`) => {
    const text = JSON.stringify({ event, payload: { payment_link: { entity: { ...link, amount_paid: link.amount, ...extra.link } }, payment: { entity: { id: 'pay_1', method: 'upi', ...extra.payment } } } });
    return fetch(`${API}/api/pay/razorpay`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Razorpay-Event-Id': id, 'X-Razorpay-Signature': crypto.createHmac('sha256', secret).update(text).digest('hex') }, body: text });
  };
  assert.equal((await tell('payment_link.paid', {}, 'wrong')).status, 401);
  assert.equal((await tell('payment.failed', { payment: { error_description: 'Bank declined' } })).status, 200);
  assert.ok((await vera.state()).milestones.payment_failed);
  await tell('payment_link.paid', { link: { amount_paid: 100 } }, 'hook-secret', 'evt-short');
  assert.equal(await db.collection('orders').countDocuments(), 0);
  const all = await Promise.all([tell('payment_link.paid'), tell('payment_link.paid'), tell('payment_link.paid', {}, 'hook-secret', 'evt-again')]);
  assert.ok(all.every((r) => r.status === 200));
  await until(async () => (await vera.state()).milestones.order_created, 'the order');
  assert.equal(await db.collection('orders').countDocuments(), 1);
  const made = await vera('order.create');
  assert.match(made.vars.order_id, /^CM-\d+$/);
  assert.equal(made.vars.required_date_text.length > 8, true);
  const { lead } = await staff('GET', `/leads/${vera.s.lead}`);
  assert.equal(lead.status, 'won');
  assert.equal(lead.paymentStatus, 'partial');
  const { order } = await staff('GET', `/orders/${vera.s.order}`);
  assert.equal(order.payments.length, 1);
  assert.equal(order.total, 2100);
  assert.equal(order.images.length, 1);
});

test('the kitchen, the road and the counter each follow their own order of steps', async () => {
  const id = vera.s.order;
  const ids = Object.fromEntries((await staff('GET', '/users')).users.map((u) => [u.name, u._id]));
  const chef = await login('chandra@example.test', 'Test@12345');
  const manager = await login('meera@example.test', 'Test@12345');
  const rider = await login('ravi@example.test', 'Test@12345');
  const step = (action, body = {}, o) => staff('POST', `/orders/${id}/action`, { action, ...body }, o);
  assert.ok(['today', 'tomorrow', 'future'].includes((await vera('production.schedule')).outcome));
  await step('hand_over', {}, { expect: 409 });
  await step('assign_chef', { user: ids.Chandra }, { as: manager });
  await step('start_preparing', {}, { as: rider, expect: 403 });
  await step('start_preparing', {}, { as: chef });
  await step('start_decoration', {}, { as: chef });
  await step('send_quality', {}, { as: chef });
  await step('quality_approve', {}, { as: chef, expect: 403 });
  await step('quality_reject', {}, { as: manager, expect: 400 });
  await step('quality_reject', { note: 'Name is spelled wrong' }, { as: manager });
  let m = (await vera.state()).milestones;
  assert.ok(m.production_rejected && !m.production_approved);
  await step('send_quality', {}, { as: chef });
  await step('quality_approve', {}, { as: manager });
  m = (await vera.state()).milestones;
  assert.ok(m.production_approved && !m.production_rejected);
  await step('packed', {}, { as: chef });
  await step('ready', {}, { as: chef });
  await step('dispatch', {}, { as: manager, expect: 409 });
  await step('assign_delivery', { user: ids.Ravi }, { as: manager });
  await step('dispatch', {}, { as: rider });
  assert.equal((await vera('order.live', { order: id })).vars.order_status, 'Out for delivery');
  assert.equal((await staff('GET', '/orders?view=out')).orders.length, 1);
  await step('arrived', {}, { as: rider });
  assert.equal((await vera('order.balance')).outcome, 'yes');
  await step('hand_over', {}, { as: rider, expect: 409 });
  await staff('POST', `/orders/${id}/payments`, { amount: 1050, method: 'cash' }, { as: rider });
  assert.equal((await vera('order.balance')).outcome, 'no');
  await step('hand_over', {}, { as: rider });
  m = (await vera.state()).milestones;
  assert.ok(m.delivery_confirmed && m.order_completed && m.payment_balance_cleared);
  assert.equal((await vera('order.complete')).outcome, 'ok');
});

test('a low rating becomes a task, offers need a yes, and records stay on the customer', async () => {
  await vera('feedback.save', { rating: 'poor', comment: 'Late' });
  await vera('feedback.save', { rating: 'poor' });
  await vera('support.create', { rating: 'poor', comment: 'Late' });
  await vera('support.create', { rating: 'poor' });
  await vera('support.notify');
  const { tasks } = await staff('GET', '/tasks');
  assert.equal(tasks.length, 1);
  await staff('PATCH', `/tasks/${tasks[0]._id}`, { resolution: 'Called and said sorry' });
  assert.ok((await vera.state()).milestones.support_resolved);
  await vera('customer.history');
  assert.equal((await vera('customer.occasions')).vars.offers_consent, '');
  assert.equal((await vera('automation.eligible', { kind: 'birthday' })).outcome, 'no');
  await vera('consent.save', { value: 'yes' });
  assert.equal((await vera('automation.eligible', { kind: 'birthday' })).outcome, 'yes');
  const customer = await db.collection('customers').findOne({ phoneKey: '9000000001' });
  assert.equal(customer.feedback.length, 1);
  assert.equal(customer.occasions.length, 1);
});

test('a returning customer gets a new enquiry and keeps the old one', async () => {
  const again = chat();
  const out = await again('lead.upsert', { orderType: 'catalogue' });
  assert.notEqual(out.lead, vera.s.lead);
  assert.equal((await staff('GET', `/leads/${again.s.lead}/work`)).otherLeads.length, 1);
  const { vars } = await again('website.link');
  assert.ok(vars.crm_problem);
  await staff('PATCH', '/settings', { bot: { websiteUrl: 'http://localhost:5200/', publicUrl: API } });
  const link = (await again('website.link')).vars.website_link;
  const preview = await fetch(link, { redirect: 'manual', headers: { 'User-Agent': 'WhatsApp/2' } });
  assert.equal(preview.status, 302);
  assert.equal((await again.state()).milestones.website_opened, undefined);
  const visit = await fetch(link, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0' } });
  const token = new URL(visit.headers.get('location')).searchParams.get('wa');
  assert.ok((await again.state()).milestones.website_opened);
  assert.equal((await staff('GET', `/leads/${again.s.lead}`)).lead.status, 'new');

  // An order on the website with that link joins the lead, and stays unconfirmed until money or staff say so.
  await staff('PATCH', '/settings', { website: { accountsEnabled: false } });
  const { category } = await staff('POST', '/categories', { name: 'Birthday Test', showOnWebsite: true });
  const { product } = await staff('POST', '/products', { name: 'Choco', category: category.key, priceUnit: 'kg', basePrice: 900, active: true, showOnWebsite: true, flavours: ['Chocolate', 'Vanilla'], variants: [{ label: '1 kg', weightKg: 1, price: 900 }] });
  const body = { items: [{ productId: product._id, variantId: product.variants?.[0]?._id, quantity: 1 }], name: 'Priya Sharma', phone: '9000000001', fulfilment: 'pickup', date: soon(), slot: '12:00', wa: token };
  const placed = await fetch(`${API}/api/public/orders`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'CakeMagic' }, body: JSON.stringify(body) });
  const answer = await placed.json();
  assert.equal(placed.status, 201, JSON.stringify(answer));
  const { order } = answer;
  assert.equal(order.canPayOnline, true);
  const state = await again.state();
  assert.equal(state.vars.order_id, order.orderNo);
  assert.equal(state.milestones.order_created, undefined);
  again.s.order = state.order;
  await again('website.sync');
  const pay = await again('website.payment');
  const link2 = [...links.values()].at(-1);
  assert.equal(link2.amount, 90000);
  link2.status = 'paid';
  link2.payments = [{ payment_id: 'pay_web', status: 'captured', method: 'card' }];
  assert.ok(pay.vars.payment_link);
  // The gateway's message got lost: our own check of the link finds the payment.
  await until(async () => (await again.state()).milestones.order_created, 'the checked payment', 45000);
  assert.equal((await staff('GET', `/leads/${again.s.lead}`)).lead.status, 'won');
  assert.ok((await again('flavours.list')).vars.flavours.includes('Vanilla'));
  assert.equal((await again('orders.active')).outcome, 'yes');
  assert.equal((await chat('+919222222222')('order.verify', { orderNo: order.orderNo })).outcome, 'no');
  assert.equal((await again('order.verify', { orderNo: order.orderNo.toLowerCase() })).outcome, 'yes');

  // Stopped right after the money was put on the order: the rest is done later, and the money counts once.
  const orders = db.collection('orders');
  const saved = await orders.findOne({ orderNo: order.orderNo });
  await db.collection('payments').updateOne({ order: saved._id }, { $set: { paidAt: new Date(Date.now() - 60000) }, $unset: { appliedAt: 1 } });
  await orders.updateOne({ _id: saved._id }, { $unset: { 'milestones.order_created': 1 } });
  await db.collection('leads').updateOne({ _id: saved.lead }, { $set: { status: 'quoted', stage: 'awaiting_payment' }, $unset: { 'milestones.order_created': 1, 'milestones.payment_verified': 1 } });
  await until(async () => (await orders.findOne({ _id: saved._id })).milestones?.order_created, 'the payment to be finished', 45000);
  assert.equal((await staff('GET', `/leads/${again.s.lead}`)).lead.status, 'won');
  assert.equal((await orders.findOne({ _id: saved._id })).payments.length, 1);
});

test('with nobody free the lead waits and the managers are told', async () => {
  const { users } = await staff('GET', '/users');
  for (const name of ['Sara', 'Sunil']) await staff('PATCH', `/users/${users.find((u) => u.name === name)._id}`, { available: false });
  const c = chat('+919333333333');
  await c('lead.upsert', { orderType: 'custom' });
  await c('lead.complete', { name: 'Kiran', occasion: 'wedding', fulfilment: 'pickup', date: soon(), time: '12:00' });
  await c('lead.confirm');
  assert.equal((await c('lead.rules')).vars.salesperson_available, 'no');
  await c('lead.queue');
  assert.equal((await c('manager.notify')).vars.managers_told, 1);
  assert.equal((await staff('GET', '/leads?waiting=yes')).leads.length, 1);
  const manoj = await login('manoj@example.test', 'Test@12345');
  await staff('POST', `/leads/${c.s.lead}/assign`, { user: users.find((u) => u.name === 'Sara')._id }, { as: manoj });
  assert.ok((await c.state()).milestones.lead_assigned);
  // Closing the lead tells the waiting workflow.
  await staff('POST', `/leads/${c.s.lead}/step`, { action: 'lost', note: 'Chose another shop' }, { as: manoj });
  assert.equal((await c.state()).closed, 'lost');
});

test('a repeated request changes nothing, and updates survive an outage and a restart', async () => {
  const one = { action: 'lead.upsert', phone: '+919444444444', data: {}, key: 'same-key' };
  const [a, b] = [await bot('/action', one), await bot('/action', one)];
  assert.equal(a.lead, b.lead);
  hookDown = true;
  const before = events.length;
  await staff('POST', `/leads/${a.lead}/step`, { action: 'consulted' });
  await sleep(400);
  assert.equal(events.length, before);
  await stop();
  hookDown = false;
  await start();
  await staff('POST', '/settings/bot-retry', {});
  await until(() => events.slice(before).some((e) => e.reached.includes('lead_consulted')), 'the late update');
  assert.equal((await staff('GET', `/leads/${a.lead}/chat`)).messages.length, 1);
});

test('a test chat uses marked records and cleans up after itself', async () => {
  const phone = '+910000012345';
  const act = async (action, data = {}, s = {}) => bot('/action', { action, phone, name: 'Tester', data, test: true, ...s });
  const { lead } = await act('lead.upsert', { orderType: 'custom' });
  const s = { lead };
  await act('lead.complete', { name: 'Tester', occasion: 'birthday', fulfilment: 'pickup', date: soon(), time: '12:00' }, s);
  await act('lead.confirm', {}, s);
  const linksBefore = links.size;
  for (const event of ['lead_assigned', 'lead_reviewed', 'lead_consulted', 'lead_feasible', 'quotation_weight', 'quotation_flavour', 'quotation_price', 'quotation_generated']) assert.equal((await bot('/test', { op: 'reach', lead, event, phone })).status, 200, event);
  await act('quotation.sent', {}, s);
  await act('quotation.accept', {}, s);
  await act('payment.create', { purpose: 'advance' }, s);
  let state = await bot('/test', { op: 'reach', lead, event: 'payment_verified', phone });
  assert.ok(state.milestones?.order_created, JSON.stringify(state));
  assert.equal(links.size, linksBefore);
  for (const event of ['order_chef_assigned', 'production_preparing', 'production_decoration', 'production_quality_check', 'production_approved', 'production_packed', 'order_ready', 'pickup_arrived', 'pickup_verified', 'payment_balance_cleared', 'pickup_handed_over']) {
    state = await bot('/test', { op: 'reach', lead, order: state.order, event, phone });
    assert.equal(state.status, 200, `${event}: ${JSON.stringify(state)}`);
    assert.ok(state.milestones[event], event);
  }
  assert.equal((await bot('/test', { op: 'reach', lead: vera.s.lead, event: 'lead_reviewed', phone: PHONE })).status, 403);
  const report = await staff('GET', '/dashboard/sales?days=30');
  assert.equal((await bot('/test', { op: 'clear', phone })).status, 200);
  assert.equal(await db.collection('leads').countDocuments({ isDemo: true }), 0);
  assert.equal(report.orders.completed, 1);
  assert.equal(report.feedback.find((f) => f.id === 'poor').count, 1);
});

// --- The order details a customer gets after ordering on the website ---
const site = { 'Content-Type': 'application/json', 'X-Requested-With': 'CakeMagic' };
async function orderOnline(more = {}) {
  const store = await fetch(`${API}/api/public/store`).then((r) => r.json());
  const cake = store.products.find((p) => p.cake && p.variants.length);
  const res = await fetch(`${API}/api/public/orders`, {
    method: 'POST',
    headers: site,
    body: JSON.stringify({ name: 'Nila Rao', phone: '98111 22233', fulfilment: 'delivery', address: '12 Park Lane, Rajahmundry 533101', date: soon(), slot: '18:00', items: [{ productId: cake.id, variantId: cake.variants[0].id, quantity: 1, flavour: cake.cake.flavours[0] || store.store.cakeOptions.flavours.at(-1).name, cakeType: store.store.cakeOptions.types[0].name, cakeCategory: store.store.cakeOptions.categories[0].name, shape: 'heart', eggless: cake.egglessOnly, message: 'Happy Birthday Nila' }], ...more }),
  });
  const data = await res.json();
  assert.equal(res.status, 201, JSON.stringify(data));
  return { order: data.order };
}
const placedEvents = () => events.filter((e) => e.event === 'order.placed');
const saved = (orderNo) => db.collection('orders').findOne({ orderNo });

const manualOrder = (more = {}) => staff('POST', '/orders', {
  newCustomer: { name: 'Manual customer', phone: '9811122300' },
  items: [{ name: 'Custom birthday cake', flavour: 'Chocolate', weightKg: 1, quantity: 1, unitPrice: 900, messageOnCake: 'Happy Birthday' }],
  dueAt: `${soon()}T12:00:00+05:30`,
  fulfilment: 'pickup',
  source: 'walk-in',
  advance: 200,
  ...more,
});

test('manual orders automatically send details to new and existing customers, without resending on edits', async () => {
  await staff('PATCH', '/settings', { bot: { websiteUrl: 'https://shop.example/', orderMessages: true } });
  for (const existing of [false, true]) {
    const { order } = await manualOrder(existing ? { customer: String((await db.collection('customers').findOne({ phoneKey: '9811122300' }))._id) } : {});
    assert.equal(order.whatsapp.state, 'waiting');
    const event = await until(() => placedEvents().find((e) => e.order === order._id), 'the manual confirmation');
    assert.equal(event.phone, '919811122300');
    assert.equal(event.data.order_id, order.orderNo);
    assert.equal(event.data.link, `https://shop.example/order/${order.orderNo}?phone=9811122300`);
    assert.match(event.data.text, /Your order is confirmed/);
    assert.match(event.data.text, /Custom birthday cake/);
    assert.match(event.data.payment, /700 to pay at pickup/);
    await until(async () => (await saved(order.orderNo)).whatsapp.state === 'sent', 'the manual message status');
    const publicOrder = await fetch(`${API}/api/public/orders/${order.orderNo}?phone=9811122300`).then((r) => r.json());
    assert.equal(publicOrder.order.orderNo, order.orderNo);
    await staff('PATCH', `/orders/${order._id}`, { designNotes: 'Updated kitchen note' });
    assert.equal(await db.collection('outboxes').countDocuments({ order: new mongoose.Types.ObjectId(order._id), event: 'order.placed' }), 1);
  }
});

test('manual remarks and uploads persist, reach WhatsApp, and have scoped customer links', async () => {
  const photo = (await staff('POST', '/media', { base64: PNG, mimeType: 'image/png', fileName: 'reference.png' })).file;
  const voice = (await staff('POST', '/media', { base64: Buffer.from('test audio').toString('base64'), mimeType: 'audio/webm;codecs=opus', fileName: 'remark.webm' })).file;
  const { order } = await manualOrder({ remarks: 'No nuts, light pink cream', designNotes: 'Private kitchen note', customerAttachments: [{ file: photo._id }, { file: voice._id }] });
  assert.equal(order.customerAttachments.length, 2);
  const event = await until(() => placedEvents().find(e => e.order === order._id), 'attachment event');
  assert.equal(event.data.remarks, 'No nuts, light pink cream');
  assert.deepEqual(event.data.attachments.map(f => f.file), [photo._id, voice._id]);
  assert.ok(!JSON.stringify(event.data).includes('Private kitchen note'));
  const read = () => fetch(`${API}/api/public/orders/${order.orderNo}?phone=9811122300`).then(r => r.json());
  const visible = (await read()).order;
  assert.equal(visible.remarks, order.remarks);
  assert.equal(visible.designNotes, undefined);
  const url = visible.customerAttachments[0].url;
  assert.equal((await fetch(`${API}${url}`)).status, 200);
  assert.equal((await fetch(`${API}${url}&token=bad`)).status, 403);
  assert.equal((await fetch(`${API}/api/public/order-media/${order._id}/${photo._id}`)).status, 403);
  assert.equal((await fetch(`${API}${url.replace(photo._id, voice._id)}`)).status, 403);
  const partial = await fetch(`${API}${visible.customerAttachments[1].url}`, { headers: { Range: 'bytes=0-3' } });
  assert.equal(partial.status, 206); assert.equal(await partial.text(), 'test');
  const updated = (await staff('PATCH', `/orders/${order._id}`, { remarks: 'Updated remark' })).order;
  assert.equal(updated.customerAttachments.length, 2, 'an unrelated edit keeps uploaded files');
  await staff('PATCH', `/orders/${order._id}`, { customerAttachments: [] });
  assert.equal((await fetch(`${API}${url}`)).status, 404, 'removed files lose public access');
  for (const customerAttachments of [[{ file: 'bad' }], [{ file: 'f'.repeat(24) }], [{ file: photo._id }, { file: photo._id }]]) {
    await staff('PATCH', `/orders/${order._id}`, { customerAttachments }, { expect: 400 });
  }
  const pdf = (await staff('POST', '/media', { base64: Buffer.from('%PDF-test').toString('base64'), mimeType: 'application/pdf', fileName: 'private.pdf' })).file;
  await staff('PATCH', `/orders/${order._id}`, { customerAttachments: [{ file: pdf._id }] }, { expect: 400 });
});

test('manual orders survive a WhatsApp outage and send their queued confirmation after recovery', async () => {
  hookDown = true;
  try {
    const { order } = await manualOrder({ newCustomer: { name: 'Outage customer', phone: '9811122301' }, fulfilment: 'delivery', address: '12 Test Lane' });
    const filter = { order: new mongoose.Types.ObjectId(order._id), event: 'order.placed' };
    await until(() => db.collection('outboxes').findOne({ ...filter, status: 'pending', attempts: { $gte: 1 } }), 'the failed manual message attempt');
    assert.equal((await saved(order.orderNo)).status, 'accepted');
    hookDown = false;
    await db.collection('outboxes').updateOne(filter, { $set: { nextAt: new Date() } });
    await staff('POST', '/settings/bot-retry');
    await until(async () => (await saved(order.orderNo)).whatsapp.state === 'sent', 'the recovered manual message', 20000);
    assert.equal(placedEvents().filter((e) => e.order === order._id).length, 1);
  } finally {
    hookDown = false;
  }
});

test('manual confirmations respect the off switch, missing phone and demo customers', async () => {
  const assertQuiet = async (body) => {
    const { order } = await manualOrder(body);
    assert.ok(!order.whatsapp?.state);
    assert.equal(await db.collection('outboxes').countDocuments({ order: new mongoose.Types.ObjectId(order._id), event: 'order.placed' }), 0);
  };
  await staff('PATCH', '/settings', { bot: { orderMessages: false } });
  try {
    await assertQuiet({});
  } finally {
    await staff('PATCH', '/settings', { bot: { orderMessages: true } });
  }
  await assertQuiet({ newCustomer: { name: 'No phone' } });
  const demoId = new mongoose.Types.ObjectId();
  await db.collection('customers').insertOne({ _id: demoId, name: 'Demo customer', phone: '9811122302', isDemo: true });
  try {
    await assertQuiet({ customer: String(demoId) });
  } finally {
    await db.collection('customers').deleteOne({ _id: demoId });
  }
  const count = await db.collection('outboxes').countDocuments({ event: 'order.placed' });
  await staff('POST', '/orders', { newCustomer: { name: 'Invalid', phone: '9811122303' }, items: [] }, { expect: 400 });
  assert.equal(await db.collection('outboxes').countDocuments({ event: 'order.placed' }), count);
});

test('a website order goes to its customer on WhatsApp with every detail and the link', async () => {
  await staff('PATCH', '/settings', { website: { accountsEnabled: false }, bot: { websiteUrl: 'https://shop.example/' } });
  const before = placedEvents().length;
  const shop = () => fetch(`${API}/api/public/store`).then((r) => r.json());
  assert.equal((await shop()).store.orderOnWhatsapp, false, 'the checkout promises nothing before WhatsApp approved the message');
  orderAnswer = { ...orderAnswer, ready: true };
  const { order } = await orderOnline();
  assert.equal(order.whatsapp, 'waiting');
  const event = await until(() => placedEvents()[before], 'the order message');
  // The customer typed ten digits; WhatsApp needs the country code.
  assert.equal(event.phone, '919811122233');
  const d = event.data;
  assert.equal(d.order_id, order.orderNo);
  assert.equal(d.link, `https://shop.example/order/${order.orderNo}?phone=9811122233`);
  assert.equal(d.link_end, `${order.orderNo}?phone=9811122233`);
  assert.ok(order.items[0].flavour && order.items[0].cakeType);
  for (const part of [order.items[0].name, order.items[0].flavour, order.items[0].cakeType, 'Heart shape', 'Happy Birthday Nila']) {
    assert.ok(d.text.includes(part), `the message has ${part}: ${d.text}`);
    assert.ok(d.items.includes(part), `the short one has ${part}: ${d.items}`);
  }
  assert.match(d.text, /Home delivery to 12 Park Lane/);
  assert.match(d.text, /6:00 PM/);
  assert.match(d.text, /Payment: ₹[\d,.]+ to pay on delivery/);
  assert.ok(d.text.length <= 1024);
  for (const name of ['customer_name', 'items', 'when', 'place', 'total', 'payment']) assert.ok(d[name] && !/\n|\t| {4}/.test(d[name]), `${name} is one line: ${d[name]}`);
  await until(async () => (await saved(order.orderNo)).whatsapp.state === 'sent', 'the state on the order');
  // The link in the message opens the order, and the checkout may now say what happens.
  const seen = await fetch(`${API}/api/public/orders/${order.orderNo}?phone=9811122233`).then((r) => r.json());
  assert.equal(seen.order.whatsapp, 'sent');
  assert.equal((await shop()).store.orderOnWhatsapp, true);
  // Read later on: noticed when the team opens the order.
  orderNow = { state: 'read', note: '' };
  const id = String((await saved(order.orderNo))._id);
  assert.equal((await staff('GET', `/orders/${id}/whatsapp`)).whatsapp.state, 'read');
});

test('a message that cannot go is shown with its reason and can be sent again', async () => {
  orderAnswer = { state: 'not_sent', note: 'This number cannot get WhatsApp messages.', message: '', ready: true };
  const { order } = await orderOnline({ fulfilment: 'pickup', phone: '+91 98111 22244' });
  await until(async () => (await saved(order.orderNo)).whatsapp.state === 'not_sent', 'the failure on the order');
  const doc = await saved(order.orderNo);
  assert.equal(doc.whatsapp.note, 'This number cannot get WhatsApp messages.');
  assert.equal(doc.status, 'placed', 'the order itself is fine');
  assert.equal(placedEvents().at(-1).phone, '919811122244');
  assert.match(placedEvents().at(-1).data.text, /Pickup from our shop[\s\S]*to pay at pickup/);
  orderAnswer = { state: 'sent', note: '', message: 'b'.repeat(24), ready: true };
  await staff('POST', `/orders/${doc._id}/whatsapp`);
  await until(async () => (await saved(order.orderNo)).whatsapp.state === 'sent', 'the second try');
});

test('WhatsApp being away never stops an order, and the message follows later', async () => {
  hookDown = true;
  const { order } = await orderOnline({ phone: '9811122255' });
  await until(async () => (await db.collection('outboxes').findOne({ event: 'order.placed', status: 'pending', attempts: { $gte: 1 } })), 'the first try');
  assert.equal((await saved(order.orderNo)).whatsapp.state, 'waiting');
  hookDown = false;
  await db.collection('outboxes').updateMany({ status: 'pending' }, { $set: { nextAt: new Date() } });
  await staff('POST', '/settings/bot-retry');
  await until(async () => (await saved(order.orderNo)).whatsapp.state === 'sent', 'the message after the outage', 20000);
  // An older WhatsApp app answers nothing about it: said plainly, not called sent.
  orderAnswer = null;
  const old = (await orderOnline({ phone: '9811122266' })).order;
  await until(async () => (await saved(old.orderNo)).whatsapp.state === 'not_sent', 'the old app');
  assert.match((await saved(old.orderNo)).whatsapp.note, /has to be updated/);
  // Switched off in Settings: orders come in as always and nothing is sent.
  await staff('PATCH', '/settings', { bot: { orderMessages: false } });
  const count = placedEvents().length;
  const quiet = (await orderOnline({ phone: '9811122277' })).order;
  await sleep(400);
  assert.equal(quiet.whatsapp, '');
  assert.equal(placedEvents().length, count);
  const refused = await staff('POST', `/orders/${(await saved(quiet.orderNo))._id}/whatsapp`, undefined, { expect: 409 });
  assert.match(refused.error, /Settings/);
});
