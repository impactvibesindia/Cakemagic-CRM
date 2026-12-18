import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, test } from 'node:test';
import express from 'express';
import mongoose from 'mongoose';
import { EMPTY_ORDER_SUMMARY } from '../src/lib/orderSummary.js';

// A new, isolated local database for this test file; never use the shop's database.
const database = `cakemagic_orders_overview_test_${crypto.randomBytes(6).toString('hex')}`;
process.env.AUTH_SECRET ||= 'cake-orders-overview-test-secret-only-00000000';
const { default: router } = await import('../src/routes/orders.js');
const { Order } = await import('../src/models/Order.js');
const { errorHandler } = await import('../src/lib/http.js');
let server, base;
const customer = new mongoose.Types.ObjectId();
const due = (day) => new Date(`2026-12-${day}T06:30:00.000Z`);

before(async () => {
  await mongoose.connect(`mongodb://127.0.0.1:27017/${database}`, { serverSelectionTimeoutMS: 4000 });
  const app = express();
  app.use((req, _res, next) => { req.user = { _id: new mongoose.Types.ObjectId(), name: 'Overview test' }; next(); });
  app.use('/orders', router);
  app.use(errorHandler);
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const rows = [
    { status: 'placed', total: 1000, amountPaid: 0, paymentStatus: 'unpaid', dueAt: due('02') },
    { status: 'accepted', total: 1500, amountPaid: 500, paymentStatus: 'partial', dueAt: due('03') },
    { status: 'preparing', total: 2000, amountPaid: 2000, paymentStatus: 'paid', dueAt: due('04') },
    { status: 'ready', total: 500, amountPaid: 0, paymentStatus: 'unpaid', dueAt: due('05') },
    { status: 'delivered', fulfilment: 'delivery', total: 1000, amountPaid: 1000, paymentStatus: 'paid', dueAt: due('06') },
    { status: 'delivered', fulfilment: 'pickup', total: 800, amountPaid: 200, paymentStatus: 'partial', dueAt: due('07') },
    { status: 'cancelled', total: 9000, amountPaid: 1000, paymentStatus: 'partial', dueAt: due('08') },
    { status: 'accepted', total: 0, amountPaid: 0, paymentStatus: 'paid', dueAt: due('09') },
    { status: 'accepted', total: 0.3, amountPaid: 0.1, paymentStatus: 'partial', dueAt: due('10') },
  ];
  await Order.collection.insertMany(rows.map((row, i) => ({ orderNo: `OVERVIEW-${i}`, customer, customerName: 'Overview test', phone: '9000000000', fulfilment: 'delivery', items: [], createdAt: new Date(), ...row })));
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (mongoose.connection.readyState === 1) {
    assert.equal(mongoose.connection.name, database);
    assert.match(database, /^cakemagic_orders_overview_test_[a-f0-9]+$/);
    await mongoose.connection.dropDatabase();
  }
  await mongoose.disconnect();
});

async function get(path) {
  const response = await fetch(base + path);
  assert.equal(response.status, 200);
  return response.json();
}

test('overview counts all workflow states, separates pickup and delivery, and excludes cancellations from money', async () => {
  const { summary: s } = await get('/orders/summary');
  assert.equal(s.orders, 9);
  assert.equal(s.pending, 6);
  assert.equal(s.placed, 1);
  assert.equal(s.accepted, 3);
  assert.equal(s.preparing, 1);
  assert.equal(s.ready, 1);
  assert.equal(s.completed, 2);
  assert.equal(s.delivered, 1);
  assert.equal(s.pickedUp, 1);
  assert.equal(s.cancelled, 1);
  assert.equal(s.paymentPending, 5, 'completed but unpaid orders still need collecting');
  assert.equal(s.unpaid, 2);
  assert.equal(s.partial, 3);
  assert.equal(s.paid, 3, 'a zero-value order is fully paid');
  assert.equal(s.orderValue, 6800.3);
  assert.equal(s.collected, 3700.1);
  assert.equal(s.balance, 3100.2);
  assert.equal(s.pending + s.completed + s.cancelled, s.orders);
});

test('summary and list agree on combined search, status, payment and inclusive local due-date filters', async () => {
  for (const params of [
    '?q=OVERVIEW-',
    '?status=placed,accepted,preparing,ready',
    '?status=delivered',
    '?payment=pending',
    '?payment=partial&status=accepted',
    '?q=OVERVIEW-&from=2026-12-01T18:30:00.000Z&to=2026-12-03T18:30:00.000Z',
    `?customer=${customer}`,
  ]) {
    const [{ summary }, { orders }] = await Promise.all([get('/orders/summary' + params), get('/orders' + params)]);
    assert.equal(summary.orders, orders.length, params);
    if (params.includes('from=')) assert.deepEqual(orders.map((order) => order.orderNo).sort(), ['OVERVIEW-0', 'OVERVIEW-1']);
    if (params === '?payment=pending') assert.ok(orders.every((order) => order.status !== 'cancelled' && order.total > order.amountPaid));
  }
});

test('an empty result returns real zeros rather than stale counts or missing fields', async () => {
  assert.deepEqual((await get('/orders/summary?q=not-an-order')).summary, EMPTY_ORDER_SUMMARY);
});

test('all matching orders are counted beyond the table limit; overdue counts only unfinished orders', async () => {
  const now = Date.now();
  const rows = Array.from({ length: 1005 }, (_, i) => ({ orderNo: `BULK-${i}`, customerName: 'Bulk overview', customer, items: [], status: 'accepted', total: 0.1, amountPaid: 0, paymentStatus: 'unpaid', dueAt: new Date(now + (i < 4 ? -3600000 : 3600000)) }));
  await Order.collection.insertMany(rows);
  const [{ summary }, { orders }] = await Promise.all([get('/orders/summary?q=BULK-'), get('/orders?q=BULK-')]);
  assert.equal(orders.length, 1000, 'existing list limit remains unchanged');
  assert.equal(summary.orders, 1005);
  assert.equal(summary.pending, 1005);
  assert.equal(summary.overdue, 4);
  assert.equal(summary.paymentPending, 1005);
  assert.equal(summary.orderValue, 100.5, 'money is summed in whole paise');
  assert.equal(summary.balance, 100.5);
});
