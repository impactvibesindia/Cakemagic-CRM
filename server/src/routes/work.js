import { Router } from 'express';
import { assertId, httpError } from '../lib/http.js';
import { textValue } from '../lib/input.js';
import { openLive, broadcast } from '../lib/live.js';
import { mayDo } from '../lib/orderFlow.js';
import { reachOrder } from '../lib/progress.js';
import { Notice, SupportTask, audit } from '../models/Work.js';

// Live updates, the bell and the customer-care list.
const router = Router();

router.get('/live', openLive);

router.get('/notices', async (req, res) => {
  const [notices, unread] = await Promise.all([Notice.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(40).lean(), Notice.countDocuments({ user: req.user._id, readAt: null })]);
  res.json({ notices, unread });
});
router.post('/notices/read', async (req, res) => {
  const filter = { user: req.user._id, readAt: null };
  if (req.body?.id) filter._id = assertId(req.body.id, 'notice');
  await Notice.updateMany(filter, { $set: { readAt: new Date() } });
  res.json({ ok: true });
});

router.get('/tasks', async (req, res) => {
  const status = req.query.status === 'resolved' ? 'resolved' : 'open';
  const [tasks, open] = await Promise.all([
    SupportTask.find({ status }).sort({ createdAt: -1 }).limit(200).populate('order', 'orderNo').populate('lead', 'name phone').populate('customer', 'name phone').populate('assignedTo', 'name').lean(),
    SupportTask.countDocuments({ status: 'open' }),
  ]);
  res.json({ tasks, open });
});
router.patch('/tasks/:id', async (req, res) => {
  if (!mayDo(req.user, ['store-manager', 'support', 'sales-manager'])) throw httpError(403, 'Only a store manager can settle this.');
  const task = await SupportTask.findById(assertId(req.params.id, 'task'));
  if (!task) throw httpError(404, 'That task was not found.');
  const resolution = textValue(req.body?.resolution);
  if (!resolution) throw httpError(400, 'Write how it was settled.');
  if (task.status === 'open') {
    task.set({ status: 'resolved', resolution, resolvedAt: new Date(), resolvedByName: req.user.name });
    await task.save();
    void audit('support.resolved', { by: req.user._id, byName: req.user.name, lead: task.lead, order: task.order, resolution });
    if (task.order) await reachOrder(task.order, ['support_resolved'], { alone: true });
    broadcast('task', { id: String(task._id) });
  }
  res.json({ task });
});

export default router;
