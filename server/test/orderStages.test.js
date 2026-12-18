import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { before, after, test } from 'node:test';
import express from 'express';
import mongoose from 'mongoose';

const database = `cakemagic_order_stages_test_${crypto.randomBytes(6).toString('hex')}`;
process.env.AUTH_SECRET ||= 'cake-order-stages-test-secret-only-0000000000';
const { default: router } = await import('../src/routes/orders.js');
const { Order } = await import('../src/models/Order.js');
const { User } = await import('../src/models/User.js');
const { Outbox } = await import('../src/models/BotLink.js');
const { AuditLog } = await import('../src/models/Work.js');
const { errorHandler } = await import('../src/lib/http.js');
const { previousOrderStages } = await import('../src/lib/orderRollback.js');
let server, base, admin, rakesh, other;
let sequence = 0;

before(async () => {
  await mongoose.connect(`mongodb://127.0.0.1:27017/${database}`, { serverSelectionTimeoutMS: 4000 });
  [admin, rakesh, other] = await User.create([
    { name: 'Admin', email: 'admin@stage.test', role: 'admin', jobs: [], passwordHash: 'test-only' },
    { name: 'Rakesh', email: 'rakesh@stage.test', role: 'staff', jobs: ['sales'], passwordHash: 'test-only' },
    { name: 'Other', email: 'other@stage.test', role: 'staff', jobs: ['sales'], passwordHash: 'test-only' },
  ]);
  const users = new Map([admin, rakesh, other].map((user) => [String(user._id), user]));
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = users.get(req.get('x-test-user')) || admin; next(); });
  app.use('/orders', router);
  app.use(errorHandler);
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (mongoose.connection.readyState === 1) {
    assert.equal(mongoose.connection.name, database);
    assert.match(database, /^cakemagic_order_stages_test_[a-f0-9]+$/);
    await mongoose.connection.dropDatabase();
  }
  await mongoose.disconnect();
});
async function makeOrder(extra = {}) {
  return Order.create({ orderNo: `STAGE-${++sequence}`, customer: new mongoose.Types.ObjectId(), customerName: 'Stage test',
    phone: '9000000000', items: [{ name: 'Cake', quantity: 1, unitPrice: 1500 }], payments: [{ amount: 300 }],
    dueAt: new Date(Date.now() + 86400000), status: 'preparing', stage: 'in_preparation', fulfilment: 'delivery', chef: rakesh._id,
    isDemo: true, ...extra });
}
async function request(order, path = '', body, user = admin, expected = 200) {
  const res = await fetch(`${base}/orders/${order._id}${path}`, { method: body ? 'POST' : 'GET',
    headers: { 'x-test-user': String(user._id), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const result = await res.json();
  assert.equal(res.status, expected, JSON.stringify(result));
  return result;
}

test('an assigned Chef sees and performs kitchen work even when their Team job is Sales', async () => {
  const order = await makeOrder();
  const detail = await request(order, '', undefined, rakesh);
  assert.ok(detail.orderActions.includes('start_decoration'));
  assert.ok(detail.orderActions.includes('send_quality'));
  assert.ok(!detail.orderActions.includes('assign_chef'), 'assignment does not grant team management');
  assert.deepEqual(detail.previousStages, []);
  const { order: changed } = await request(order, '/action', { action: 'start_decoration' }, rakesh);
  assert.equal(changed.stage, 'decoration');
  assert.equal(changed.status, 'preparing');
  assert.ok(changed.milestones.production_decoration);
  assert.equal(changed.stageHistory.at(-1).byName, 'Rakesh');
  await request(order, '/action', { action: 'send_quality' }, rakesh);
  await request(order, '/action', { action: 'quality_approve' }, rakesh, 403);
});

test('unassigned people cannot use someone else\'s Chef assignment, and reassignment removes access', async () => {
  const order = await makeOrder();
  await request(order, '/action', { action: 'start_decoration' }, other, 403);
  await Order.updateOne({ _id: order._id }, { $set: { chef: other._id } });
  const detail = await request(order, '', undefined, rakesh);
  assert.ok(!detail.orderActions.includes('start_decoration'));
  await request(order, '/action', { action: 'start_decoration' }, rakesh, 403);
});

test('assigned delivery work is allowed, while the unpaid handover check still applies', async () => {
  const order = await makeOrder({ status: 'ready', stage: 'ready', chef: other._id, deliveryPerson: rakesh._id });
  await request(order, '/action', { action: 'dispatch' }, rakesh);
  await request(order, '/action', { action: 'arrived' }, rakesh);
  await request(order, '/action', { action: 'hand_over' }, rakesh, 409);
});

test('Admin can return Preparing to Chef assigned; payments, assignments and voice review remain saved', async () => {
  const order = await makeOrder({ milestones: { order_chef_assigned: new Date(), production_voice_reviewed: new Date(), production_preparing: new Date(), production_decoration: new Date() } });
  const detail = await request(order);
  assert.equal(detail.previousStages.at(-1).key, 'chef_assigned');
  const { order: returned } = await request(order, '/previous-stage', { stage: 'chef_assigned', expectedStage: 'in_preparation' });
  assert.equal(returned.stage, 'chef_assigned');
  assert.equal(returned.status, 'accepted');
  assert.equal(returned.chef, String(rakesh._id));
  assert.equal(returned.total, 1500);
  assert.equal(returned.amountPaid, 300);
  assert.equal(returned.payments.length, 1);
  assert.ok(returned.milestones.production_voice_reviewed);
  assert.ok(!returned.milestones.production_preparing);
  assert.ok(!returned.milestones.production_decoration);
  assert.equal(returned.stageHistory.at(-1).byName, 'Admin');
  assert.equal(returned.statusHistory.at(-1).status, 'accepted');
  assert.equal(await AuditLog.countDocuments({ action: 'order.return_stage', order: order._id }), 1);
  assert.ok((await request(order, '', undefined, rakesh)).orderActions.includes('start_preparing'));
});

test('returning to Quality clears later steps and queued completion events; paid money remains cleared', async () => {
  const marks = Object.fromEntries(['order_chef_assigned', 'production_voice_reviewed', 'production_preparing', 'production_decoration', 'production_quality_check', 'production_approved', 'production_packed', 'order_ready', 'delivery_assigned', 'delivery_dispatched', 'delivery_arrived', 'payment_balance_cleared', 'delivery_confirmed', 'order_completed'].map((key) => [key, new Date()]));
  const order = await makeOrder({ stage: 'packing', payments: [{ amount: 1500 }], deliveryPerson: other._id, milestones: marks });
  const pending = await Outbox.create({ order: order._id, event: 'crm.changed', reached: ['production_preparing', 'order_ready', 'order_completed', 'payment_balance_cleared'] });
  const { order: returned } = await request(order, '/previous-stage', { stage: 'quality_check', expectedStage: 'packing' });
  assert.equal(returned.stage, 'quality_check');
  assert.ok(returned.milestones.production_quality_check);
  assert.ok(returned.milestones.payment_balance_cleared);
  assert.ok(returned.milestones.delivery_assigned);
  for (const key of ['production_approved', 'production_packed', 'order_ready', 'delivery_dispatched', 'delivery_arrived', 'delivery_confirmed', 'order_completed']) assert.ok(!returned.milestones[key], key);
  assert.deepEqual((await Outbox.findById(pending._id)).reached, ['production_preparing', 'payment_balance_cleared']);
  assert.equal(returned.amountPaid, 1500);
  await request(order, '/action', { action: 'quality_approve' });
  assert.ok((await request(order, '', undefined, rakesh)).orderActions.includes('packed'));
});

test('only Admin may return stages; stale, repeated, forward and wrong-fulfilment targets are rejected', async () => {
  const order = await makeOrder();
  await request(order, '/previous-stage', { stage: 'chef_assigned', expectedStage: 'in_preparation' }, rakesh, 403);
  await request(order, '/previous-stage', { stage: 'ready', expectedStage: 'in_preparation' }, admin, 409);
  await request(order, '/previous-stage', { stage: 'chef_assigned', expectedStage: 'decoration' }, admin, 409);
  await request(order, '/previous-stage', { stage: 'chef_assigned', expectedStage: 'in_preparation' });
  await request(order, '/previous-stage', { stage: 'chef_assigned', expectedStage: 'in_preparation' }, admin, 409);
  assert.ok(!previousOrderStages({ status: 'delivered', stage: 'completed', fulfilment: 'pickup' }).some((stage) => stage.key === 'out_for_delivery'));
  assert.deepEqual(previousOrderStages({ status: 'cancelled', stage: 'packing' }), []);
  assert.equal(previousOrderStages({ status: 'preparing' }).at(-1).key, 'confirmed', 'older orders without a chef or stage can still go back');
});
