import { useState } from 'react';
import { CustomerAttachments } from './OrderAttachments.jsx';
import { Icon } from '../../components/Icon.jsx';
import { Button, Pill } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useApp } from '../../lib/appContext.js';
import { canDo, ORDER_STAGES, orderStage, RATINGS } from '../../lib/constants.js';
import { formatDate, formatTime } from '../../lib/format.js';
import { FilesPanel, uploadFile, useAction } from '../leads/LeadWork.jsx';

const KITCHEN_STEPS = ['confirmed', 'chef_assigned', 'in_preparation', 'decoration', 'quality_check', 'packing', 'ready'];

// Which buttons fit where the order is now: [action, button text, jobs that may press it].
function stepsFor(order, stage) {
  const pickup = order.fulfilment === 'pickup';
  switch (stage) {
    case 'confirmed':
    case 'chef_assigned':
      return [['start_preparing', 'Start preparing', ['chef']]];
    case 'in_preparation':
      return [
        ['start_decoration', 'Start decoration', ['chef']],
        ['send_quality', 'Send to quality check', ['chef']],
      ];
    case 'decoration':
      return [['send_quality', 'Send to quality check', ['chef']]];
    case 'rework':
      return [['send_quality', 'Corrected, check again', ['chef']]];
    case 'quality_check':
      return [
        ['quality_approve', 'Approve the cake', ['store-manager', 'orders']],
        ['quality_reject', 'Needs correction', ['store-manager', 'orders']],
      ];
    case 'packing':
      return order.milestones?.production_packed
        ? [['ready', pickup ? 'Ready for pickup' : 'Ready for delivery', ['chef', 'orders', 'store-manager']]]
        : [['packed', 'Packed', ['chef', 'orders', 'store-manager']]];
    case 'ready':
      return pickup ? [['arrived', 'Customer is here', ['orders', 'store-manager']]] : [['dispatch', 'Out for delivery', ['delivery', 'orders', 'store-manager']]];
    case 'out_for_delivery':
      return [['arrived', 'Reached the address', ['delivery', 'orders', 'store-manager']]];
    case 'arrived':
      if (pickup && !order.milestones?.pickup_verified) return [['verify', 'Check order ID or phone', ['orders', 'store-manager']]];
      return [['hand_over', pickup ? 'Hand over the cake' : 'Delivered', ['delivery', 'orders', 'store-manager']]];
    default:
      return [];
  }
}

const ASK = {
  quality_reject: { label: 'What has to be corrected?', field: 'note', button: 'Send back' },
  verify: { label: 'Order ID or phone number the customer gives', field: 'code', button: 'Check' },
};

/** Kitchen, counter and delivery steps for one order. */
export function ProductionPanel({ order, balance, orderActions, previousStages = [], onReturnStage, returnBusy = false }) {
  const { user, team, money } = useApp();
  const [busy, run] = useAction();
  const [asking, setAsking] = useState('');
  const [text, setText] = useState('');
  const stage = orderStage(order);
  const info = ORDER_STAGES[stage];
  const delivery = order.fulfilment === 'delivery';
  const act = (action, body = {}) => run(action, () => api.post(`/orders/${order._id}/action`, { action, ...body }), 'Order updated');
  const allowed = (action, jobs) => orderActions ? orderActions.includes(action) : canDo(user, jobs);
  const steps = stepsFor(order, stage).filter(([action, , jobs]) => allowed(action, jobs));
  const blocked = Boolean(busy) || returnBusy;
  const canReturn = user.role === 'admin' && Boolean(onReturnStage) && previousStages.length > 0;
  const previous = previousStages.at(-1);
  const people = (job) => [...team].sort((a, b) => Number(b.jobs?.includes(job) || 0) - Number(a.jobs?.includes(job) || 0));
  const unheard = order.voiceNotes?.length > 0 && !order.milestones?.production_voice_reviewed && KITCHEN_STEPS.includes(stage) && stage !== 'ready';
  const now = KITCHEN_STEPS.indexOf(stage === 'rework' ? 'quality_check' : stage);

  const picker = (label, value, action, job, jobs) => (
    <label>
      <span>{label}</span>
      <select value={value?._id || ''} disabled={blocked || !allowed(action, jobs)} onChange={(e) => act(action, { user: e.target.value })}>
        <option value="" disabled>
          Not assigned
        </option>
        {people(job).map((m) => (
          <option key={m._id} value={m._id}>
            {m.name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <section className="work-card">
      <header className="work-head">
        <h4>{now >= 0 && stage !== 'ready' ? 'Kitchen' : delivery ? 'Delivery' : 'Pickup'}</h4>
        {info && <Pill color={info.color}>{info.label}</Pill>}
      </header>

      {now >= 0 && (
        <ol className="stage-line" aria-label="Kitchen steps">
          {KITCHEN_STEPS.slice(1).map((key, i) => (
            <li key={key} className={i + 1 < now ? 'done' : i + 1 === now ? 'current' : ''}>
              {canReturn && previousStages.some((stage) => stage.key === key)
                ? <button type="button" className="stage-return-link" disabled={blocked} onClick={() => onReturnStage(key)} title={`Return to ${ORDER_STAGES[key].label}`}>{ORDER_STAGES[key].short}</button>
                : ORDER_STAGES[key].short}
            </li>
          ))}
        </ol>
      )}

      {unheard && (
        <p className="work-alert">
          <Icon name="alert" size={15} /> Listen to the voice instructions below before you start.
          {allowed('review_voice', ['chef']) && (
            <Button variant="secondary" size="sm" busy={busy === 'review_voice'} disabled={blocked} onClick={() => act('review_voice')}>
              I heard them
            </Button>
          )}
        </p>
      )}
      {stage === 'arrived' && balance > 0 && (
        <p className="work-alert">
          <Icon name="wallet" size={15} /> Collect {money(balance)} and record it below before you hand over the cake.
        </p>
      )}

      {(steps.length > 0 || canReturn) && (
        <div className="work-buttons">
          {steps.map(([action, label], i) => (
            <Button
              key={action}
              variant={i === 0 ? 'primary' : 'secondary'}
              busy={busy === action}
              disabled={blocked || (action === 'hand_over' && balance > 0) || (action === 'dispatch' && !order.deliveryPerson)}
              onClick={() => (ASK[action] ? (setAsking(action), setText('')) : act(action))}
            >
              {label}
            </Button>
          ))}
          {canReturn && <Button variant="secondary" icon="chevronLeft" busy={returnBusy} disabled={blocked} onClick={() => onReturnStage(previous.key)} title={`Return to ${previous.label}`}>Previous stage</Button>}
        </div>
      )}
      {canReturn && <p className="stage-return-hint">Previous stage: <strong>{previous.label}</strong>. Admin can also select an earlier kitchen step above.</p>}
      {stage === 'quality_check' && !steps.length && <p className="muted small">Waiting for quality approval from an Admin, Orders desk or Store manager.</p>}
      {stage === 'ready' && delivery && !order.deliveryPerson && <p className="muted small">Pick who delivers it first.</p>}
      {asking && (
        <form
          className="note-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act(asking, { [ASK[asking].field]: text })) setAsking('');
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={ASK[asking].label} aria-label={ASK[asking].label} maxLength={500} autoFocus required />
          <Button type="submit" busy={busy === asking}>
            {ASK[asking].button}
          </Button>
          <Button variant="ghost" onClick={() => setAsking('')}>
            Cancel
          </Button>
        </form>
      )}

      {stage !== 'completed' && (
        <div className="next-foot">
          {picker('Chef', order.chef, 'assign_chef', 'chef', ['store-manager', 'orders', 'chef'])}
          {delivery && picker('Delivery person', order.deliveryPerson, 'assign_delivery', 'delivery', ['orders', 'store-manager', 'delivery'])}
        </div>
      )}
    </section>
  );
}

/** Pictures, voice instructions, receiver and feedback that came with the order. */
export function OrderExtras({ order }) {
  const [busy, run] = useAction();
  const leadId = order.lead?._id;
  const add = leadId ? (file) => run('file', async () => api.post(`/leads/${leadId}/files`, { file: await uploadFile(file) }), 'Added for the kitchen') : null;
  const point = order.location?.lat ? `${order.location.lat},${order.location.lng}` : '';
  const details = [
    ['Receiver', [order.receiverName, order.receiverPhone].filter(Boolean).join(' · ')],
    ['Store', order.fulfilment === 'pickup' ? order.store?.name : ''],
    ['Salesperson', order.salesperson?.name],
    ['Enquiry ID', order.enquiryId],
  ].filter(([, value]) => value);
  return (
    <>
      {(details.length > 0 || point) && (
        <dl className="facts">
          {details.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
          {point && (
            <div>
              <dt>Shared location</dt>
              <dd>
                <a className="link" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(point)}`} target="_blank" rel="noreferrer">
                  Open in Maps
                </a>
              </dd>
            </div>
          )}
        </dl>
      )}
      {(leadId || order.images?.length > 0 || order.voiceNotes?.length > 0) && <FilesPanel images={order.images} voiceNotes={order.voiceNotes} onAdd={add} busy={busy === 'file'} />}
      <CustomerAttachments remarks={order.remarks} attachments={order.customerAttachments} />
      {order.feedback?.rating && (
        <section className="work-card">
          <header className="work-head">
            <h4>Customer feedback</h4>
            <Pill color={RATINGS[order.feedback.rating]?.color}>{RATINGS[order.feedback.rating]?.label}</Pill>
          </header>
          {order.feedback.comment && <p>{order.feedback.comment}</p>}
        </section>
      )}
    </>
  );
}

/** Asks for what is still due, by link or with the UPI details. */
export function AskBalance({ order }) {
  const [busy, run] = useAction();
  return (
    <Button variant="secondary" size="sm" icon="whatsapp" busy={busy === 'ask'} onClick={() => run('ask', () => api.post(`/orders/${order._id}/payment-request`), 'Payment asked for')}>
      Ask for the balance
    </Button>
  );
}

export function StageHistory({ order }) {
  return (
    <ul>
      {[...order.stageHistory].reverse().map((h, i) => (
        <li key={i}>
          <span className="tl-dot" style={{ background: ORDER_STAGES[h.stage]?.color }} />
          <div>
            <p>
              {h.label}
              {h.note ? `: ${h.note}` : ''}
            </p>
            <span>
              {h.byName ? `${h.byName} · ` : ''}
              {formatDate(h.at)}, {formatTime(h.at)}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
