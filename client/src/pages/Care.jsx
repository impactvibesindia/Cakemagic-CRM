import { useState } from 'react';
import { Button, EmptyState, ErrorNote, Loading, PageHeader, Pill, Segmented } from '../components/ui.jsx';
import { useAction } from '../features/leads/LeadWork.jsx';
import { api } from '../lib/api.js';
import { useApp } from '../lib/appContext.js';
import { canDo, RATINGS } from '../lib/constants.js';
import { timeAgo } from '../lib/format.js';
import { useData } from '../lib/hooks.js';

function Task({ task }) {
  const { open, user } = useApp();
  const [busy, run] = useAction();
  const [text, setText] = useState('');
  const person = task.customer?.name || task.lead?.name || '';
  return (
    <li className="work-card">
      <header className="work-head">
        <h4>{task.title}</h4>
        {task.rating && <Pill color={RATINGS[task.rating]?.color}>{RATINGS[task.rating]?.label || task.rating}</Pill>}
      </header>
      {task.detail && <p>{task.detail}</p>}
      <p className="muted small">
        {[person, task.customer?.phone || task.lead?.phone, timeAgo(task.createdAt), task.assignedTo?.name && `with ${task.assignedTo.name}`].filter(Boolean).join(' · ')}
      </p>
      <div className="work-buttons">
        {task.order && (
          <Button variant="secondary" size="sm" icon="receipt" onClick={() => open('order', task.order._id)}>
            Order {task.order.orderNo}
          </Button>
        )}
        {task.lead && (
          <Button variant="secondary" size="sm" icon="sparkles" onClick={() => open('lead', task.lead._id)}>
            Open lead
          </Button>
        )}
      </div>
      {task.status === 'resolved' ? (
        <p className="settled">
          Settled by {task.resolvedByName}: {task.resolution}
        </p>
      ) : (
        canDo(user, ['store-manager', 'support', 'sales-manager']) && (
          <form
            className="note-form"
            onSubmit={(e) => {
              e.preventDefault();
              run('settle', () => api.patch(`/tasks/${task._id}`, { resolution: text }), 'Settled. The customer is told on WhatsApp.');
            }}
          >
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="How did you settle it?" maxLength={1000} required />
            <Button type="submit" icon="check" busy={busy === 'settle'} disabled={!text.trim()}>
              Settled
            </Button>
          </form>
        )
      )}
    </li>
  );
}

// Low ratings and complaints that somebody has to put right.
export default function Care() {
  const { version } = useApp();
  const [status, setStatus] = useState('open');
  const { data, error, loading } = useData((signal) => api.get(`/tasks?status=${status}`, { signal }), [status, version]);
  return (
    <div className="page care-page">
      <PageHeader title="Customer care" subtitle="Complaints and low ratings from WhatsApp.">
        <Segmented
          value={status}
          onChange={setStatus}
          options={[
            { value: 'open', label: `To settle${data?.open ? ` (${data.open})` : ''}` },
            { value: 'resolved', label: 'Settled' },
          ]}
        />
      </PageHeader>
      <ErrorNote error={error} />
      {!data && loading ? (
        <Loading />
      ) : data?.tasks.length ? (
        <ul className="care-list">
          {data.tasks.map((task) => (
            <Task key={task._id} task={task} />
          ))}
        </ul>
      ) : (
        <div className="card">
          <EmptyState icon="checkCircle" title={status === 'open' ? 'Nothing to settle' : 'Nothing settled yet'} text={status === 'open' ? 'A low rating or a complaint on WhatsApp shows here at once.' : ''} />
        </div>
      )}
    </div>
  );
}
