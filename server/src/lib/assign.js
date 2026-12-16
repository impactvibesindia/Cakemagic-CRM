import { DEPARTMENTS, OPEN_LEAD_STATUSES } from '../constants.js';
import { Counter } from '../models/Counter.js';
import { Lead } from '../models/Lead.js';
import { ensureSettings } from '../models/Setting.js';
import { User } from '../models/User.js';
import { audit } from '../models/Work.js';
import { notify, peopleFor } from './live.js';
import { reachLead, setLeadStage } from './progress.js';

// Who gets a lead: the team's sales people who are marked available, taken in turn or by who has the
// fewest open leads. With "manual", a manager picks (Settings > WhatsApp bot > Assignment).

async function salesTeam() {
  const people = await User.find({ active: true, available: { $ne: false }, jobs: 'sales' }).sort({ createdAt: 1 }).select('name email phone').lean();
  return people;
}

/** The next salesperson by the CRM's rule, or null when nobody is free or a manager assigns by hand. */
export async function nextSalesperson(lead) {
  const settings = await ensureSettings();
  const rule = settings.bot?.assignment || 'round_robin';
  // Somebody already looks after this customer's enquiry.
  if (lead?.assignedTo) {
    const owner = await User.findOne({ _id: lead.assignedTo, active: true, available: { $ne: false } }).select('name email phone').lean();
    if (owner) return { user: owner, rule: 'already assigned' };
  }
  if (rule === 'manual') return { user: null, rule };
  const team = await salesTeam();
  if (!team.length) return { user: null, rule };
  if (rule === 'least_busy') {
    const loads = await Lead.aggregate([
      { $match: { assignedTo: { $in: team.map((u) => u._id) }, status: { $in: OPEN_LEAD_STATUSES } } },
      { $group: { _id: '$assignedTo', count: { $sum: 1 } } },
    ]);
    const load = new Map(loads.map((row) => [String(row._id), row.count]));
    const user = [...team].sort((a, b) => (load.get(String(a._id)) || 0) - (load.get(String(b._id)) || 0))[0];
    return { user, rule };
  }
  // A test run does not use up anybody's turn.
  if (lead?.isDemo) return { user: team[0], rule };
  const turn = await Counter.findByIdAndUpdate('assign', { $inc: { seq: 1 } }, { returnDocument: 'after', upsert: true });
  return { user: team[(turn.seq - 1) % team.length], rule };
}

/** Gives a lead to a person, with the history, the timeline and their notification. */
export async function assignLead(id, userId, { how = 'manual', by, byName = 'Vera', tell = true } = {}) {
  const user = await User.findOne({ _id: userId, active: true }).select('name email phone').lean();
  if (!user) return null;
  const before = await Lead.findById(id).select('assignedTo name enquiryId stage isDemo').lean();
  if (!before) return null;
  const same = String(before.assignedTo || '') === String(user._id);
  const lead = await reachLead(id, before.enquiryId ? ['lead_assigned'] : [], {
    alone: true,
    set: { assignedTo: user._id },
    activity: same ? [] : [{ text: `Assigned to ${user.name} (${how.replace('_', ' ')})`, byName, by }],
  });
  if (!same) {
    await Lead.updateOne({ _id: id }, { $push: { assignments: { user: user._id, name: user.name, how, byName } } });
    void audit('lead.assigned', { by, byName, lead: id, to: user.name, how });
    if (tell && !before.isDemo) await notify(user._id, { title: `New lead: ${before.name}`, body: `${before.enquiryId || 'WhatsApp enquiry'} is assigned to you.`, ref: { type: 'lead', id } });
  }
  return { lead, user };
}

/** Puts a confirmed enquiry in the waiting list and tells the managers. */
export async function queueLead(id) {
  return setLeadStage(id, 'awaiting_salesperson', { note: 'Waiting for a salesperson: nobody is free or a manager assigns by hand', reach: ['lead_queued'], alone: true });
}
export async function tellManagers(lead) {
  if (lead.isDemo) return 0;
  const managers = await peopleFor(['sales-manager']);
  return notify(managers.map((m) => m._id), {
    title: 'A lead waits for a salesperson',
    body: `${lead.name}${lead.enquiryId ? ` (${lead.enquiryId})` : ''}: open the lead and assign it.`,
    ref: { type: 'lead', id: lead._id },
  });
}

/** The person of a department who has the fewest open chats, for "Talk to our team". */
export async function personForDepartment(key) {
  const department = DEPARTMENTS[key] || DEPARTMENTS.other;
  for (const job of department.jobs) {
    const people = await User.find({ active: true, available: { $ne: false }, jobs: job }).select('name email phone').lean();
    if (!people.length) continue;
    const loads = await Lead.aggregate([
      { $match: { assignedTo: { $in: people.map((u) => u._id) }, status: { $in: OPEN_LEAD_STATUSES } } },
      { $group: { _id: '$assignedTo', count: { $sum: 1 } } },
    ]);
    const load = new Map(loads.map((row) => [String(row._id), row.count]));
    return { user: people.sort((a, b) => (load.get(String(a._id)) || 0) - (load.get(String(b._id)) || 0))[0], department };
  }
  return { user: null, department };
}
