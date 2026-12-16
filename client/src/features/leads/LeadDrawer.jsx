import { useState } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { Button, Drawer, ErrorNote, LeadStatusPill, LinkButton, Loading, Segmented, SourceIcon } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useApp } from '../../lib/appContext.js';
import { LEAD_PAYMENT, LEAD_STAGES, LEAD_STATUSES, OCCASIONS, OPEN_LEAD, ORDER_STAGES, ORDER_TYPES, orderStage, PRIORITIES, SOURCES } from '../../lib/constants.js';
import { dateInput, dayFromUtc, dueLabel, formatDate, formatDay, telLink, timeAgo, whatsappLink } from '../../lib/format.js';
import { useData } from '../../lib/hooks.js';
import { ChatPanel, FilesPanel, NextStep, QuotePanel, uploadFile, useAction } from './LeadWork.jsx';

const LOST_REASONS = ['Budget too low', 'Went with another bakery', 'No reply', 'Date not available', 'Changed plans'];

export function leadToOrderDraft(lead, customer) {
  const due = lead.eventDate ? dayFromUtc(lead.eventDate) : null;
  if (due) due.setHours(12, 0, 0, 0);
  return {
    customer,
    lead: lead._id,
    occasion: lead.occasion,
    source: lead.source,
    dueAt: due,
    designNotes: lead.cake?.theme || '',
    items: [
      {
        name: lead.cake?.flavour ? `${lead.cake.flavour} cake` : 'Custom cake',
        flavour: lead.cake?.flavour || '',
        weightKg: lead.cake?.weightKg ?? 1,
        tiers: lead.cake?.tiers || 1,
        eggless: Boolean(lead.cake?.eggless),
        shape: (lead.cake?.tiers || 1) > 1 ? 'tiered' : 'round',
        quantity: 1,
        unitPrice: lead.budget || 0,
      },
    ],
  };
}

export default function LeadDrawer({ id }) {
  const { version, close, editLead, newOrder, refresh, toast, confirm, isAdmin, settings, money, open } = useApp();
  const [reload, setReload] = useState(0);
  const { data, error, loading } = useData((signal) => api.get(`/leads/${id}`, { signal }), [id, version, reload]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [losing, setLosing] = useState(false);
  const [tab, setTab] = useState('details');
  const [fileBusy, runFile] = useAction();
  const { data: work } = useData((signal) => api.get(`/leads/${id}/work`, { signal }), [id, version, reload]);

  const lead = data?.lead;

  async function run(label, fn) {
    setBusy(label);
    try {
      await fn();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  }

  const patch = (body, message) =>
    run('patch', async () => {
      await api.patch(`/leads/${id}`, body);
      toast(message);
      refresh();
    });

  const addNote = (e) => {
    e.preventDefault();
    if (!note.trim()) return;
    run('note', async () => {
      await api.post(`/leads/${id}/activity`, { text: note.trim() });
      setNote('');
      setReload((n) => n + 1);
    });
  };

  const convert = () =>
    run('convert', async () => {
      const { lead: updated, customer } = await api.post(`/leads/${id}/convert`);
      refresh();
      toast(`${customer.name} is now a customer`);
      newOrder(leadToOrderDraft(updated, customer));
    });

  const remove = async () => {
    const ok = await confirm({
      title: 'Delete this lead?',
      message: `${lead.name} and all notes on this lead will be removed. This cannot be undone.`,
      confirmLabel: 'Delete lead',
      danger: true,
    });
    if (!ok) return;
    run('delete', async () => {
      await api.del(`/leads/${id}`);
      toast('Lead deleted');
      close();
      refresh();
    });
  };

  if (!lead) {
    return (
      <Drawer onClose={close}>
        {loading ? <Loading /> : <ErrorNote error={error} />}
      </Drawer>
    );
  }

  const info = SOURCES[lead.source];
  const isOpen = OPEN_LEAD.includes(lead.status);
  const firstName = lead.name.split(' ')[0];
  const wa = whatsappLink(lead.phone, settings.countryCode, `Hi ${firstName}! This is ${settings.bakeryName}. Thank you for your cake enquiry.`);

  return (
    <Drawer onClose={close} wide>
      <div className="drawer-hero">
        <SourceIcon source={lead.source} size={22} />
        <div>
          <span className="eyebrow">
            {info?.label || 'Lead'}
            {lead.channel && lead.channel !== info?.label ? ` · ${lead.channel}` : ''}
            {lead.enquiryId ? ` · ${lead.enquiryId}` : ''}
          </span>
          <h2>{lead.name}</h2>
          <p>
            Came in {timeAgo(lead.createdAt)}
            {lead.assignedTo ? ` · looked after by ${lead.assignedTo.name}` : ''}
          </p>
        </div>
      </div>

      <div className="drawer-body">
        <div className="stage-picker" role="group" aria-label="Lead stage">
          {LEAD_STATUSES.map((s) => (
            <button
              type="button"
              key={s.key}
              className={lead.status === s.key ? 'active' : ''}
              style={{ '--stage': s.color }}
              disabled={Boolean(busy)}
              onClick={() => {
                if (s.key === lead.status) return;
                if (s.key === 'lost') setLosing(true);
                else patch({ status: s.key }, `Moved to ${s.label}`);
              }}
            >
              {s.label}
            </button>
          ))}
        </div>

        {losing && (
          <div className="lost-box">
            <p>Why was it lost?</p>
            <div className="chip-row">
              {LOST_REASONS.map((reason) => (
                <button
                  type="button"
                  key={reason}
                  className="chip"
                  onClick={() => {
                    setLosing(false);
                    patch({ status: 'lost', lostReason: reason }, 'Marked as lost');
                  }}
                >
                  {reason}
                </button>
              ))}
              <button type="button" className="chip ghost" onClick={() => setLosing(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}

        <NextStep lead={lead} work={work} goTo={setTab} setLosing={setLosing} />

        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'details', label: 'Details', icon: 'note' },
            { value: 'chat', label: 'WhatsApp chat', icon: 'whatsapp' },
            { value: 'quote', label: 'Quotation and payment', icon: 'receipt' },
          ]}
        />
        {tab === 'chat' && <ChatPanel lead={lead} />}
        {tab === 'quote' && (work ? <QuotePanel lead={lead} work={work} /> : <Loading />)}

        {tab === 'details' && (
          <>
        <div className="contact-actions">
          {work?.connected && lead.phone ? (
            <Button variant="secondary" icon="whatsapp" onClick={() => setTab('chat')}>
              WhatsApp chat
            </Button>
          ) : (
            <LinkButton href={wa} icon="whatsapp" iconColor="#1fa855">
              WhatsApp
            </LinkButton>
          )}
          <LinkButton href={telLink(lead.phone)} icon="phone">
            Call
          </LinkButton>
          {lead.handle && info?.profile && (
            <LinkButton href={info.profile(lead.handle)} icon={lead.source === 'facebook' ? 'facebook' : 'instagram'}>
              @{lead.handle}
            </LinkButton>
          )}
          {lead.email && (
            <LinkButton href={`mailto:${lead.email}`} icon="mail">
              Email
            </LinkButton>
          )}
        </div>

        <dl className="facts">
          <div>
            <dt>Occasion</dt>
            <dd>
              {lead.occasionText || OCCASIONS[lead.occasion]}
              {lead.orderType ? `, ${ORDER_TYPES[lead.orderType].toLowerCase()}` : ''}
            </dd>
          </div>
          <div>
            <dt>Needed on</dt>
            <dd>{lead.dueAt ? `${formatDate(lead.dueAt, { weekday: true })}, ${dueLabel(lead.dueAt).split(' · ')[1]}` : lead.eventDate ? formatDay(lead.eventDate, { weekday: true }) : '-'}</dd>
          </div>
          {lead.fulfilment && (
            <div>
              <dt>{lead.fulfilment === 'pickup' ? 'Pickup from' : 'Delivery to'}</dt>
              <dd>
                {lead.fulfilment === 'pickup' ? lead.store?.name || 'The store' : lead.address || lead.location?.text || 'Address not given yet'}
                {lead.location?.lat && (
                  <a className="link map-link" href={`https://www.google.com/maps/search/?api=1&query=${lead.location.lat},${lead.location.lng}`} target="_blank" rel="noreferrer">
                    Open in Maps
                  </a>
                )}
              </dd>
            </div>
          )}
          {(lead.receiverName || lead.receiverPhone) && (
            <div>
              <dt>Receiver</dt>
              <dd>{[lead.receiverName, lead.receiverPhone].filter(Boolean).join(' · ')}</dd>
            </div>
          )}
          <div>
            <dt>Budget</dt>
            <dd>{lead.budget ? money(lead.budget) : '-'}</dd>
          </div>
          <div>
            <dt>Follow up</dt>
            <dd>
              <input
                type="date"
                className="fact-input"
                value={dateInput(lead.followUpAt)}
                disabled={!isOpen || Boolean(busy)}
                onChange={(e) => patch({ followUpAt: e.target.value || null }, e.target.value ? 'Follow-up set' : 'Follow-up removed')}
                aria-label="Follow up on"
              />
            </dd>
          </div>
          <div>
            <dt>Phone</dt>
            <dd>{lead.phone || '-'}</dd>
          </div>
          <div>
            <dt>Stage</dt>
            <dd>
              <LeadStatusPill status={lead.status} />
              {lead.stage && <span className="cell-sub">{LEAD_STAGES[lead.stage]?.label}</span>}
            </dd>
          </div>
          <div>
            <dt>Priority</dt>
            <dd>
              <select className="fact-input" value={lead.priority || 'normal'} disabled={Boolean(busy)} onChange={(e) => patch({ priority: e.target.value }, 'Priority changed')} aria-label="Priority">
                {Object.entries(PRIORITIES).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </dd>
          </div>
          {lead.paymentStatus && (
            <div>
              <dt>Payment</dt>
              <dd>{LEAD_PAYMENT[lead.paymentStatus]?.label}</dd>
            </div>
          )}
          {lead.lastInteractionAt && (
            <div>
              <dt>Last contact</dt>
              <dd>{timeAgo(lead.lastInteractionAt)}</dd>
            </div>
          )}
          {lead.campaign && (
            <div>
              <dt>Campaign</dt>
              <dd>{lead.campaign}</dd>
            </div>
          )}
        </dl>

        <div className="wish-card">
          <h4>What they want</h4>
          <p>
            {[
              lead.cake?.weightKg ? `${lead.cake.weightKg} kg` : null,
              lead.cake?.flavour,
              lead.cake?.tiers > 1 ? `${lead.cake.tiers} tiers` : null,
              lead.cake?.eggless ? 'Eggless' : null,
            ]
              .filter(Boolean)
              .join(' · ') || 'Not decided yet'}
          </p>
          {lead.cake?.theme && <p className="wish-theme">“{lead.cake.theme}”</p>}
          {lead.interest && <p>Looked at: {lead.interest}</p>}
          {lead.cakeMessage && <p>Message on the cake: “{lead.cakeMessage}”</p>}
          {lead.instructions && <p className="wish-notes">{lead.instructions}</p>}
          {lead.status === 'lost' && lead.lostReason && <p className="lost-reason">Lost: {lead.lostReason}</p>}
        </div>

        <FilesPanel
          images={lead.images}
          voiceNotes={lead.voiceNotes}
          busy={fileBusy === 'add'}
          onAdd={(file) => runFile('add', async () => api.post(`/leads/${id}/files`, { file: await uploadFile(file) }), 'Added')}
          onRemove={async (file) => {
            if (await confirm({ title: 'Remove this picture?', message: 'It is taken off this lead.', confirmLabel: 'Remove', danger: true })) runFile('remove', () => api.del(`/leads/${id}/files/${file}`), 'Removed');
          }}
        />

        {lead.customer && (
          <button type="button" className="linked-row" onClick={() => open('customer', lead.customer._id)}>
            <Icon name="user" size={16} /> Customer: <strong>{lead.customer.name}</strong>
            <Icon name="chevronRight" size={16} />
          </button>
        )}
        {lead.order && (
          <button type="button" className="linked-row" onClick={() => open('order', lead.order._id)}>
            <Icon name="receipt" size={16} /> Order <strong>{lead.order.orderNo}</strong> · {money(lead.order.total)}
            <Icon name="chevronRight" size={16} />
          </button>
        )}

        {(work?.orders.filter((o) => o._id !== lead.order?._id).length > 0 || work?.otherLeads.length > 0) && (
          <section className="work-card">
            <h4>Earlier orders and enquiries</h4>
            <ul className="plain-rows">
              {work.orders
                .filter((o) => o._id !== lead.order?._id)
                .map((o) => (
                  <li key={o._id}>
                    <button type="button" className="link" onClick={() => open('order', o._id)}>
                      {o.orderNo}
                    </button>
                    <span>{money(o.total)}</span>
                    <span className="muted small">
                      {ORDER_STAGES[orderStage(o)]?.label || 'Cancelled'} · {formatDate(o.dueAt)}
                    </span>
                  </li>
                ))}
              {work.otherLeads.map((l) => (
                <li key={l._id}>
                  <button type="button" className="link" onClick={() => open('lead', l._id)}>
                    {l.enquiryId || 'Enquiry'}
                  </button>
                  <span>{l.occasionText || OCCASIONS[l.occasion]}</span>
                  <span className="muted small">
                    {LEAD_STATUSES.find((s) => s.key === l.status)?.label} · {formatDate(l.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="timeline">
          <h4>Notes and history</h4>
          <form className="note-form" onSubmit={addNote}>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note: called, sent price list…" maxLength={2000} />
            <Button type="submit" icon="plus" busy={busy === 'note'} disabled={!note.trim()}>
              Add
            </Button>
          </form>
          <ul>
            {[...lead.activity].reverse().map((a) => (
              <li key={a._id} className={`tl-${a.kind}`}>
                <span className="tl-dot" />
                <div>
                  <p>{a.text}</p>
                  <span>
                    {a.byName ? `${SOURCES[a.byName]?.label || a.byName} · ` : ''}
                    {timeAgo(a.at)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
          </>
        )}
      </div>

      <footer className="drawer-foot">
        {isAdmin && (
          <Button variant="ghost-danger" icon="trash" onClick={remove} busy={busy === 'delete'}>
            Delete
          </Button>
        )}
        <span className="spacer" />
        <Button variant="soft" icon="edit" onClick={() => editLead(lead)}>
          Edit
        </Button>
        {!lead.order && lead.status !== 'lost' && (!work?.quotation || work.quotation.status === 'draft') && (
          <Button variant="secondary" icon="arrowRight" onClick={convert} busy={busy === 'convert'}>
            Create order
          </Button>
        )}
      </footer>
    </Drawer>
  );
}
