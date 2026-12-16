import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon.jsx';
import {
  Avatar,
  Button,
  EmptyState,
  ErrorNote,
  LeadStatusPill,
  Loading,
  PageHeader,
  Pill,
  SearchBox,
  Segmented,
  SourceBadge,
  SourceIcon,
  Toggle,
} from '../components/ui.jsx';
import { api, query } from '../lib/api.js';
import { useApp } from '../lib/appContext.js';
import { LEAD_PAYMENT, LEAD_STAGES, LEAD_STATUSES, OCCASIONS, OPEN_LEAD, PRIORITIES, SOURCE_KEYS, SOURCES } from '../lib/constants.js';
import { dayFromUtc, formatDate, formatDay, formatTime, startOfDay, timeAgo } from '../lib/format.js';
import { useData, useDebounced, useLocalChoice } from '../lib/hooks.js';

const PAGE = 25;

function followState(lead) {
  if (!lead.followUpAt || !OPEN_LEAD.includes(lead.status)) return null;
  const day = dayFromUtc(lead.followUpAt);
  const today = startOfDay();
  if (day < today) return { label: 'Overdue', tone: 'danger' };
  if (day.getTime() === today.getTime()) return { label: 'Due today', tone: 'warn' };
  return { label: `Follow up ${formatDay(lead.followUpAt)}`, tone: 'neutral' };
}

function cakeLine(lead) {
  return [lead.cake?.weightKg ? `${lead.cake.weightKg} kg` : null, lead.cake?.flavour, lead.cake?.eggless ? 'Eggless' : null]
    .filter(Boolean)
    .join(' · ');
}

function LeadCard({ lead, onOpen, money }) {
  const follow = followState(lead);
  return (
    <article
      className="lead-card"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', lead._id);
        e.dataTransfer.effectAllowed = 'move';
        e.currentTarget.classList.add('dragging');
      }}
      onDragEnd={(e) => e.currentTarget.classList.remove('dragging')}
      onClick={onOpen}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      tabIndex={0}
      role="button"
      aria-label={`Open lead ${lead.name}`}
    >
      <div className="lead-card-top">
        <SourceIcon source={lead.source} size={12} />
        <strong>{lead.name}</strong>
        {lead.budget ? <span className="lead-budget">{money(lead.budget)}</span> : null}
      </div>
      <p className="lead-line">
        <Icon name="calendar" size={13} />
        {lead.occasionText || OCCASIONS[lead.occasion]}
        {lead.dueAt ? ` · ${formatDate(lead.dueAt, { weekday: true })}, ${formatTime(lead.dueAt)}` : lead.eventDate ? ` · ${formatDay(lead.eventDate, { weekday: true })}` : ''}
      </p>
      {cakeLine(lead) && (
        <p className="lead-line">
          <Icon name="cake" size={13} />
          {cakeLine(lead)}
        </p>
      )}
      {(lead.stage || LEAD_PAYMENT[lead.paymentStatus] || ['high', 'urgent'].includes(lead.priority)) && (
        <p className="lead-tags">
          {['high', 'urgent'].includes(lead.priority) && <span className="tag tag-danger">{PRIORITIES[lead.priority]}</span>}
          {lead.stage && OPEN_LEAD.includes(lead.status) && <span className={`tag tag-${['awaiting_salesperson', 'follow_up'].includes(lead.stage) ? 'warn' : 'neutral'}`}>{LEAD_STAGES[lead.stage]?.label}</span>}
          {LEAD_PAYMENT[lead.paymentStatus] && !(lead.stage === 'awaiting_payment' && lead.paymentStatus !== 'failed') && <span className="tag tag-neutral">{LEAD_PAYMENT[lead.paymentStatus].label}</span>}
        </p>
      )}
      <div className="lead-card-foot">
        {follow ? <span className={`tag tag-${follow.tone}`}>{follow.label}</span> : <span className="muted small">{timeAgo(lead.lastInteractionAt || lead.updatedAt)}</span>}
        {lead.assignedTo?.name && <Avatar name={lead.assignedTo.name} size={22} />}
      </div>
    </article>
  );
}

export default function Leads() {
  const { version, open, newLead, team, refresh, toast, money, navigate } = useApp();
  const [view, setView] = useLocalChoice('cm.leads.view', 'board');
  const [source, setSource] = useState('');
  const [status, setStatus] = useState('');
  const [owner, setOwner] = useState('');
  const [dueOnly, setDueOnly] = useState(false);
  const [priority, setPriority] = useState('');
  const [page, setPage] = useState(0);
  const [q, setQ] = useState('');
  const [dropTarget, setDropTarget] = useState('');
  const [moved, setMoved] = useState({});
  const search = useDebounced(q);

  const { data, error, loading } = useData(
    (signal) =>
      api.get(
        `/leads${query({ q: search, source, status: view === 'list' && !status.startsWith('step:') ? status : '', stage: view === 'list' && status.startsWith('step:') ? status.slice(5) : '', priority, waiting: owner === 'waiting' ? 'yes' : '', assignedTo: owner === 'waiting' ? '' : owner, followUp: dueOnly ? 'due' : '' })}`,
        { signal }
      ),
    [search, source, status, owner, dueOnly, priority, view, version]
  );
  useEffect(() => setPage(0), [search, source, status, owner, dueOnly, priority, view]);

  const leads = (data?.leads || []).map((l) => (moved[l._id] ? { ...l, status: moved[l._id] } : l));
  const bySource = data?.bySource || {};
  const total = Object.values(bySource).reduce((a, b) => a + b, 0);
  const filtered = Boolean(q || source || dueOnly || owner || priority || (view === 'list' && status));
  const pages = Math.max(1, Math.ceil(leads.length / PAGE));
  const shownPage = Math.min(page, pages - 1);
  const rows = leads.slice(shownPage * PAGE, (shownPage + 1) * PAGE);

  async function moveLead(id, nextStatus) {
    const lead = leads.find((l) => l._id === id);
    if (!lead || lead.status === nextStatus) return;
    if (nextStatus === 'lost') {
      open('lead', id);
      toast('Choose a reason to mark this lead as lost', 'info');
      return;
    }
    setMoved((m) => ({ ...m, [id]: nextStatus }));
    try {
      await api.patch(`/leads/${id}`, { status: nextStatus });
      toast(`${lead.name} moved to ${LEAD_STATUSES.find((s) => s.key === nextStatus)?.label}`);
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setMoved((m) => {
        const next = { ...m };
        delete next[id];
        return next;
      });
    }
  }

  return (
    <div className="page leads-page">
      <PageHeader title="Leads" subtitle="Every cake enquiry, from first message to confirmed order.">
        <Button variant="secondary" icon="globe" onClick={() => navigate('sources')}>
          Lead sources
        </Button>
        <Button icon="plus" onClick={() => newLead(source ? { source } : undefined)}>
          New lead
        </Button>
      </PageHeader>

      <div className="source-tabs" role="tablist" aria-label="Filter by source">
        <button type="button" role="tab" aria-selected={!source} className={!source ? 'active' : ''} onClick={() => setSource('')}>
          <span className="source-tab-all">
            <Icon name="sparkles" size={14} />
          </span>
          <span>All sources</span>
          <strong>{total}</strong>
        </button>
        {SOURCE_KEYS.map((key) => (
          <button
            type="button"
            role="tab"
            key={key}
            aria-selected={source === key}
            className={source === key ? 'active' : ''}
            onClick={() => setSource(source === key ? '' : key)}
          >
            <SourceIcon source={key} size={12} />
            <span>{SOURCES[key].label}</span>
            <strong>{bySource[key] ?? 0}</strong>
          </button>
        ))}
      </div>

      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search name, phone, username, flavour" />
        {view === 'list' && (
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Stage">
            <option value="">All stages</option>
            {LEAD_STATUSES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
            <optgroup label="Step on WhatsApp">
              {Object.entries(LEAD_STAGES).map(([key, stage]) => (
                <option key={key} value={`step:${key}`}>
                  {stage.label}
                </option>
              ))}
            </optgroup>
          </select>
        )}
        <select value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority">
          <option value="">Any priority</option>
          {Object.entries(PRIORITIES).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <select value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Owner">
          <option value="">All owners</option>
          <option value="me">My leads</option>
          <option value="waiting">Needs a salesperson</option>
          {team.map((m) => (
            <option key={m._id} value={m._id}>
              {m.name}
            </option>
          ))}
        </select>
        <Toggle checked={dueOnly} onChange={setDueOnly} label="Follow-ups due" />
        <span className="spacer" />
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'board', label: 'Board', icon: 'board' },
            { value: 'list', label: 'List', icon: 'list' },
          ]}
        />
      </div>

      <ErrorNote error={error} />
      {!data && loading ? (
        <Loading />
      ) : leads.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="sparkles"
            title={filtered ? 'No leads match these filters' : 'No leads yet'}
            text={filtered ? 'Try a different search or filter.' : 'Share your enquiry links or connect Meta so leads arrive on their own.'}
            action={
              <div className="empty-actions">
                <Button variant="secondary" icon="globe" onClick={() => navigate('sources')}>
                  Set up lead sources
                </Button>
                <Button icon="plus" onClick={() => newLead()}>
                  Add a lead
                </Button>
              </div>
            }
          />
        </div>
      ) : view === 'board' ? (
        <div className="board">
          {LEAD_STATUSES.map((s) => {
            const column = leads.filter((l) => l.status === s.key);
            const value = column.reduce((sum, l) => sum + (l.budget || 0), 0);
            return (
              <section
                key={s.key}
                className={`board-col ${dropTarget === s.key ? 'drop' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropTarget(s.key);
                }}
                onDragLeave={() => setDropTarget('')}
                onDrop={(e) => {
                  e.preventDefault();
                  setDropTarget('');
                  moveLead(e.dataTransfer.getData('text/plain'), s.key);
                }}
              >
                <header className="board-col-head">
                  <i style={{ background: s.color }} />
                  <h3>{s.label}</h3>
                  <span className="count">{column.length}</span>
                  {value > 0 && <span className="col-value">{money(value)}</span>}
                </header>
                <div className="board-col-body">
                  {column.map((lead) => (
                    <LeadCard key={lead._id} lead={lead} money={money} onOpen={() => open('lead', lead._id)} />
                  ))}
                  {column.length === 0 && <p className="board-empty">No leads</p>}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Lead</th>
                <th>Source</th>
                <th>What they want</th>
                <th>Needed on</th>
                <th>Stage</th>
                <th>Payment</th>
                <th>Priority</th>
                <th>Follow-up</th>
                <th>Last contact</th>
                <th>Salesperson</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((lead) => {
                const follow = followState(lead);
                return (
                  <tr key={lead._id} onClick={() => open('lead', lead._id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && open('lead', lead._id)}>
                    <td>
                      <div className="cell-person">
                        <Avatar name={lead.name} size={30} />
                        <div>
                          <strong>{lead.name}</strong>
                          <span>{lead.phone || (lead.handle ? `@${lead.handle}` : '')}</span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <SourceBadge source={lead.source} />
                    </td>
                    <td>
                      {lead.occasionText || OCCASIONS[lead.occasion]}
                      {(cakeLine(lead) || lead.budget > 0) && <span className="cell-sub">{[cakeLine(lead), lead.budget ? `budget ${money(lead.budget)}` : ''].filter(Boolean).join(' · ')}</span>}
                    </td>
                    <td>
                      {lead.dueAt ? formatDate(lead.dueAt, { weekday: true }) : lead.eventDate ? formatDay(lead.eventDate, { weekday: true }) : '-'}
                      {lead.dueAt && (
                        <span className="cell-sub">
                          {formatTime(lead.dueAt)}
                          {lead.fulfilment ? `, ${lead.fulfilment}` : ''}
                        </span>
                      )}
                    </td>
                    <td>
                      <LeadStatusPill status={lead.status} />
                      {lead.stage && <span className="cell-sub">{LEAD_STAGES[lead.stage]?.label}</span>}
                    </td>
                    <td>{LEAD_PAYMENT[lead.paymentStatus] ? <Pill color={LEAD_PAYMENT[lead.paymentStatus].color}>{LEAD_PAYMENT[lead.paymentStatus].label}</Pill> : '-'}</td>
                    <td>{['high', 'urgent'].includes(lead.priority) ? <span className="tag tag-danger">{PRIORITIES[lead.priority]}</span> : PRIORITIES[lead.priority || 'normal']}</td>
                    <td>{follow ? <span className={`tag tag-${follow.tone}`}>{follow.label}</span> : '-'}</td>
                    <td>{timeAgo(lead.lastInteractionAt || lead.updatedAt)}</td>
                    <td>{lead.assignedTo?.name || '-'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <div className="pager">
            <span>
              {shownPage * PAGE + 1} to {shownPage * PAGE + rows.length} of {leads.length}
            </span>
            <Button variant="secondary" size="sm" icon="chevronLeft" disabled={shownPage === 0} onClick={() => setPage(shownPage - 1)}>
              Previous
            </Button>
            <Button variant="secondary" size="sm" disabled={shownPage >= pages - 1} onClick={() => setPage(shownPage + 1)}>
              Next
            </Button>
          </div>
        )}
        </>
      )}
    </div>
  );
}
