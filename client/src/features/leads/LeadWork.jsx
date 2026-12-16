import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { Button, EmptyState, ErrorNote, Field, LinkButton, Loading, Pill, Toggle } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useApp } from '../../lib/appContext.js';
import { OCCASIONS, PAYMENT_METHODS, PAYMENT_PURPOSES, QUOTE_STATUS, REQUEST_STATUS, SHAPES, canDo } from '../../lib/constants.js';
import { dateInput, formatDate, formatTime, timeAgo, whatsappLink } from '../../lib/format.js';
import { useData } from '../../lib/hooks.js';

const when = (at) => `${formatDate(at)}, ${formatTime(at)}`;

// Runs one change at a time and says how it went.
export function useAction() {
  const { toast, refresh } = useApp();
  const [busy, setBusy] = useState('');
  const run = async (label, fn, message) => {
    setBusy(label);
    try {
      await fn();
      if (message) toast(message);
      refresh();
      return true;
    } catch (err) {
      toast(err.message, 'error');
      return false;
    } finally {
      setBusy('');
    }
  };
  return [busy, run];
}

const toBase64 = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new Error('That file could not be read.'));
    reader.readAsDataURL(file);
  });

/** Sends one picture or recording to the CRM and gives back its id. */
export async function uploadFile(file) {
  if (file.size > 8 * 1024 * 1024) throw new Error('Pick a file under 8 MB.');
  const { file: saved } = await api.post('/media', { base64: await toBase64(file), mimeType: file.type, fileName: file.name });
  return saved._id;
}

/** Reference pictures and voice instructions, with a way to add more. */
export function FilesPanel({ images = [], voiceNotes = [], onAdd, onRemove, busy }) {
  const input = useRef(null);
  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) await onAdd(file);
  };
  return (
    <section className="work-card">
      <header className="work-head">
        <h4>Pictures and voice instructions</h4>
        {onAdd && (
          <>
            <input ref={input} type="file" accept="image/*,audio/*" hidden onChange={pick} />
            <Button variant="secondary" size="sm" icon="plus" busy={busy} onClick={() => input.current?.click()}>
              Add
            </Button>
          </>
        )}
      </header>
      {images.length === 0 && voiceNotes.length === 0 && <p className="muted small">Nothing shared yet.</p>}
      {images.length > 0 && (
        <div className="file-grid">
          {images.map((image) => (
            <figure key={image.file}>
              <a href={`/api/media/${image.file}`} target="_blank" rel="noreferrer">
                <img src={`/api/media/${image.file}`} alt="Cake design shared by the customer" loading="lazy" />
              </a>
              {onRemove && (
                <button type="button" aria-label="Remove picture" title="Remove picture" onClick={() => onRemove(image.file)}>
                  <Icon name="x" size={13} />
                </button>
              )}
            </figure>
          ))}
        </div>
      )}
      {voiceNotes.map((voice) => (
        <div key={voice.file} className="voice-row">
          <audio controls preload="none" src={`/api/media/${voice.file}`} />
          <span className="muted small">
            {voice.byName || 'Customer'} · {timeAgo(voice.at)}
          </span>
        </div>
      ))}
    </section>
  );
}

/** The next thing to do on this lead, in the order the WhatsApp workflow follows. */
export function NextStep({ lead, work, goTo, setLosing }) {
  const { user, team } = useApp();
  const [busy, run] = useAction();
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState('');
  const done = lead.milestones || {};
  const open = !['won', 'lost'].includes(lead.status);
  const quote = work?.quotation;
  const step = (action, message, extra) => run(action, () => api.post(`/leads/${lead._id}/step`, { action, ...extra }), message);
  const assign = (id) => id && run('assign', () => api.post(`/leads/${lead._id}/assign`, { user: id }), 'Salesperson changed');
  const pending = work?.payments?.find((p) => p.status === 'pending');

  let title = '';
  let text = '';
  let buttons = null;
  if (!open) {
    title = lead.status === 'won' ? 'This customer ordered' : 'This lead is closed';
    text = lead.status === 'won' ? 'The order holds everything from here.' : lead.lostReason || '';
  } else if (!lead.assignedTo) {
    title = 'Nobody looks after this lead';
    text = 'Pick a salesperson. They get a message, and the customer is told who will help them.';
  } else if (!quote || quote.status === 'draft') {
    if (!done.lead_reviewed) {
      title = 'Look at what the customer wants';
      text = 'Check the date, the pictures and the voice instructions.';
      buttons = (
        <Button icon="check" busy={busy === 'review'} onClick={() => step('review', 'Marked as reviewed')}>
          I have checked it
        </Button>
      );
    } else if (!done.lead_consulted) {
      title = 'Talk to the customer';
      text = 'Call them or reply on WhatsApp to settle the design, the weight and the flavour.';
      buttons = (
        <Button icon="phone" busy={busy === 'consulted'} onClick={() => step('consulted', 'Marked as talked to')}>
          I talked to them
        </Button>
      );
    } else if (!done.lead_feasible) {
      title = 'Can we make this design?';
      text = lead.alternative ? `You suggested: ${lead.alternative}` : 'If not, write what you suggest instead and talk to them again.';
      buttons = (
        <>
          <Button icon="check" busy={busy === 'feasible'} onClick={() => step('feasible', 'Design can be made')}>
            Yes, we can
          </Button>
          <Button variant="secondary" onClick={() => setAsking('not_feasible')}>
            No, suggest another
          </Button>
        </>
      );
    } else {
      title = 'Make the quotation';
      text = 'Fill in the weight, the flavour and the price. Vera sends it on WhatsApp.';
      buttons = (
        <Button icon="receipt" onClick={() => goTo('quote')}>
          Open quotation
        </Button>
      );
    }
  } else if (lead.stage === 'follow_up') {
    title = 'Follow up with this customer';
    text = 'They have not answered for a while, or the payment did not work.';
    buttons = (
      <>
        <Button icon="arrowRight" busy={busy === 'continue'} onClick={() => step('continue', 'Continuing with this customer')}>
          Continue
        </Button>
        <Button variant="secondary" onClick={() => setLosing(true)}>
          Mark as lost
        </Button>
      </>
    );
  } else if (pending) {
    title = 'Waiting for the payment';
    text = pending.proofs?.length ? 'The customer sent a payment screenshot. Check your bank before you confirm it.' : 'The order is made by itself when the payment is confirmed.';
    buttons = (
      <Button icon="wallet" onClick={() => goTo('quote')}>
        Open payment
      </Button>
    );
  } else if (quote.status === 'changes') {
    title = 'The customer wants changes';
    text = 'Talk to them, then change the quotation and send it again.';
    buttons = (
      <Button icon="edit" onClick={() => goTo('quote')}>
        Change quotation
      </Button>
    );
  } else {
    const info = { generated: ['The quotation is on its way', 'Vera sends it on WhatsApp.'], sent: ['Waiting for the answer', 'The customer can accept it, ask for changes or decline on WhatsApp.'], accepted: ['Ask for the payment', 'The customer accepted the quotation.'], expired: ['The quotation ran out', 'Change it to send a new one.'], declined: ['The customer declined', ''] }[quote.status] || ['', ''];
    [title, text] = info;
    buttons = (
      <Button icon="receipt" onClick={() => goTo('quote')}>
        Open quotation
      </Button>
    );
  }

  return (
    <section className={`work-card next-card ${open && !lead.assignedTo ? 'attention' : ''}`}>
      <div className="next-main">
        <div>
          <h4>{title}</h4>
          {text && <p>{text}</p>}
        </div>
        {buttons && <div className="next-buttons">{buttons}</div>}
      </div>
      {asking === 'not_feasible' && (
        <form
          className="note-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await step('not_feasible', 'Suggestion saved', { note })) {
              setAsking('');
              setNote('');
            }
          }}
        >
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Which design do you suggest instead?" maxLength={1000} autoFocus required />
          <Button type="submit" busy={busy === 'not_feasible'}>
            Save
          </Button>
          <Button variant="ghost" onClick={() => setAsking('')}>
            Cancel
          </Button>
        </form>
      )}
      <div className="next-foot">
        <label>
          <span>Salesperson</span>
          <select value={lead.assignedTo?._id || ''} disabled={Boolean(busy) || !canDo(user, ['sales', 'sales-manager', 'store-manager'])} onChange={(e) => assign(e.target.value)}>
            <option value="" disabled>
              Not assigned
            </option>
            {team.map((m) => (
              <option key={m._id} value={m._id}>
                {m.name}
                {m.available === false ? ' (away)' : ''}
              </option>
            ))}
          </select>
        </label>
        {lead.bot?.paused && (
          <div className="paused-note">
            <span>You are answering this chat. Vera is waiting.</span>
            <Button variant="secondary" size="sm" icon="refresh" busy={busy === 'chat_resolved'} onClick={() => step('chat_resolved', 'Vera answers this chat again')}>
              Hand back to Vera
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

const num = (value) => Number(value) || 0;

function QuoteForm({ lead, quote, minAdvance, onDone }) {
  const { money, toast, settings } = useApp();
  const [busy, run] = useAction();
  const occasion = lead.occasionText || (lead.occasion !== 'other' && OCCASIONS[lead.occasion]) || 'Custom';
  const [form, setForm] = useState({
    design: quote?.design || lead.cake?.theme || `${occasion} cake`,
    weightKg: quote?.weightKg ?? lead.cake?.weightKg ?? '',
    flavour: quote?.flavour || lead.cake?.flavour || '',
    eggless: Boolean(quote ? quote.eggless : lead.cake?.eggless),
    shape: quote?.shape || 'round',
    tiers: quote?.tiers || lead.cake?.tiers || 1,
    cakePrice: quote?.cakePrice ?? '',
    customisation: quote?.customisation ?? '',
    deliveryCharge: quote?.deliveryCharge ?? ((lead.fulfilment === 'delivery' && settings.website?.deliveryFee) || ''),
    discount: quote?.discount ?? '',
    taxPercent: quote?.taxPercent ?? (settings.bot?.taxPercent || ''),
    advancePercent: quote?.advancePercent || minAdvance,
    validTill: quote && ['draft', 'generated'].includes(quote.status) ? dateInput(quote.validTill) : '',
    note: quote?.note || '',
  });
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const before = Math.max(0, num(form.cakePrice) + num(form.customisation) + num(form.deliveryCharge) - num(form.discount));
  const tax = Math.round(before * num(form.taxPercent)) / 100;
  const total = Math.round((before + tax) * 100) / 100;
  const advance = Math.min(total, Math.ceil((total * (num(form.advancePercent) || 50)) / 100));

  const save = (extrasDone) => {
    const body = { ...form, extrasDone };
    if (body.validTill) body.validTill = new Date(`${body.validTill}T23:59:00`).toISOString();
    else delete body.validTill;
    for (const key of ['customisation', 'deliveryCharge', 'discount', 'taxPercent']) if (body[key] === '') body[key] = 0;
    for (const key of ['weightKg', 'cakePrice']) if (body[key] === '') body[key] = null;
    return api.put(`/leads/${lead._id}/quotation`, body);
  };
  const send = (e) => {
    e.preventDefault();
    run('send', async () => {
      await save(true);
      await api.post(`/leads/${lead._id}/quotation/generate`);
      toast('Quotation ready. Vera is sending it on WhatsApp.');
      onDone();
    });
  };

  return (
    <form className="work-card quote-form" onSubmit={send}>
      <header className="work-head">
        <h4>{quote ? `Quotation ${quote.quoteNo}` : 'New quotation'}</h4>
      </header>
      <div className="form-grid">
        <Field label="Cake design" wide>
          <input value={form.design} onChange={set('design')} maxLength={200} />
        </Field>
        <Field label="Weight (kg)" required>
          <input type="number" min="0.25" max="100" step="0.25" value={form.weightKg} onChange={set('weightKg')} required />
        </Field>
        <Field label="Flavour" required>
          <input value={form.flavour} onChange={set('flavour')} maxLength={60} required list="quote-flavours" />
        </Field>
        <Field label="Shape">
          <select value={form.shape} onChange={set('shape')}>
            {Object.entries(SHAPES).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Tiers">
          <input type="number" min="1" max="6" value={form.tiers} onChange={set('tiers')} />
        </Field>
        <Field label="Cake price" required>
          <input type="number" min="1" step="1" value={form.cakePrice} onChange={set('cakePrice')} required />
        </Field>
        <Field label="Customisation">
          <input type="number" min="0" step="1" value={form.customisation} onChange={set('customisation')} placeholder="0" />
        </Field>
        <Field label="Delivery">
          <input type="number" min="0" step="1" value={form.deliveryCharge} onChange={set('deliveryCharge')} placeholder="0" />
        </Field>
        <Field label="Discount">
          <input type="number" min="0" step="1" value={form.discount} onChange={set('discount')} placeholder="0" />
        </Field>
        <Field label="Tax (%)">
          <input type="number" min="0" max="100" step="0.5" value={form.taxPercent} onChange={set('taxPercent')} placeholder="0" />
        </Field>
        <Field label="Advance (%)" hint={`At least ${minAdvance}%`}>
          <input type="number" min={minAdvance} max="100" value={form.advancePercent} onChange={set('advancePercent')} />
        </Field>
        <Field label="Valid until">
          <input type="date" value={form.validTill} onChange={set('validTill')} />
        </Field>
        <Field label="Note for the customer" wide>
          <input value={form.note} onChange={set('note')} maxLength={500} />
        </Field>
      </div>
      <Toggle checked={form.eggless} onChange={(v) => setForm((f) => ({ ...f, eggless: v }))} label="Eggless" icon="eggless" />
      <dl className="bill">
        {tax > 0 && (
          <div>
            <dt>Tax</dt>
            <dd>{money(tax)}</dd>
          </div>
        )}
        <div className="bill-total">
          <dt>Total</dt>
          <dd>{money(total)}</dd>
        </div>
        <div>
          <dt>Advance to confirm</dt>
          <dd>{money(advance)}</dd>
        </div>
        <div>
          <dt>Balance</dt>
          <dd>{money(total - advance)}</dd>
        </div>
      </dl>
      <div className="work-buttons">
        <Button type="submit" icon="whatsapp" busy={busy === 'send'} disabled={Boolean(busy)}>
          Send quotation
        </Button>
        <Button variant="secondary" busy={busy === 'draft'} disabled={Boolean(busy)} onClick={() => run('draft', () => save(false), 'Draft saved')}>
          Save draft
        </Button>
        {quote && (
          <Button variant="ghost" onClick={onDone}>
            Close
          </Button>
        )}
      </div>
    </form>
  );
}

function PaymentRow({ payment, lead, canConfirm }) {
  const { money, toast, confirm } = useApp();
  const [busy, run] = useAction();
  const [method, setMethod] = useState('upi');
  const info = REQUEST_STATUS[payment.status];
  const received = async () => {
    const ok = await confirm({ title: `Is ${money(payment.amount)} in your account?`, message: 'Check your bank or UPI app first. A screenshot is not proof. Your name is saved with this confirmation, and the order is confirmed to the customer.', confirmLabel: 'Yes, money received' });
    if (ok) run('verify', () => api.post(`/leads/${lead._id}/payments/${payment._id}/verify`, { method }), 'Payment confirmed');
  };
  return (
    <li className="pay-row">
      <div className="pay-row-top">
        <strong>{money(payment.amount)}</strong>
        <span>{PAYMENT_PURPOSES[payment.purpose] || payment.purpose}</span>
        <Pill color={info.color}>{info.label}</Pill>
        <span className="muted small">
          {payment.payNo} · {when(payment.paidAt || payment.createdAt)}
          {payment.verifiedHow === 'staff' ? ` · confirmed by ${payment.verifiedByName}` : payment.status === 'paid' ? ' · confirmed by the payment gateway' : ''}
        </span>
      </div>
      {payment.failReason && payment.status === 'failed' && <p className="muted small">{payment.failReason}</p>}
      {payment.proofs?.length > 0 && (
        <div className="file-grid small">
          {payment.proofs.map((proof) => (
            <figure key={proof.file}>
              <a href={`/api/media/${proof.file}`} target="_blank" rel="noreferrer">
                <img src={`/api/media/${proof.file}`} alt="Payment screenshot from the customer, not checked" loading="lazy" />
              </a>
            </figure>
          ))}
        </div>
      )}
      {payment.status === 'pending' && (
        <div className="work-buttons">
          {payment.shortUrl && (
            <Button
              variant="secondary"
              size="sm"
              icon="copy"
              onClick={() => navigator.clipboard.writeText(payment.shortUrl).then(() => toast('Payment link copied'), () => toast('Copying is blocked in this browser', 'error'))}
            >
              Copy payment link
            </Button>
          )}
          {canConfirm && (
            <>
              <select value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Paid by" className="small-select">
                {Object.entries(PAYMENT_METHODS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              <Button size="sm" icon="check" busy={busy === 'verify'} onClick={received}>
                Money received
              </Button>
              <Button variant="ghost" size="sm" busy={busy === 'fail'} onClick={() => run('fail', () => api.post(`/leads/${lead._id}/payments/${payment._id}/fail`, {}), 'Marked as not received')}>
                Not received
              </Button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

/** Quotation and payment, from the first draft to the confirmed order. */
export function QuotePanel({ lead, work }) {
  const { user, money, settings, toast } = useApp();
  const [busy, run] = useAction();
  const [editing, setEditing] = useState(false);
  const quote = work.quotation;
  const open = !['won', 'lost'].includes(lead.status);
  const form = open && (!quote || quote.status === 'draft' || editing);
  const answer = (step, message, body) => run(step, () => api.post(`/leads/${lead._id}/quotation/${step}`, body), message);
  const ask = (purpose) => run(purpose, () => api.post(`/leads/${lead._id}/payment-request`, { purpose }), 'Payment asked for');
  const info = quote && QUOTE_STATUS[quote.status];
  const waiting = work.payments.some((p) => p.status === 'pending');
  const paid = work.payments.filter((p) => p.status === 'paid').reduce((sum, p) => sum + p.amount, 0);

  return (
    <>
      {form && <QuoteForm key={`${quote?._id || 'new'}-${quote?.status || ''}`} lead={lead} quote={quote} minAdvance={work.advancePercent} onDone={() => setEditing(false)} />}
      {quote && !form && (
        <section className="work-card">
          <header className="work-head">
            <h4>Quotation {quote.quoteNo}</h4>
            <Pill color={info.color}>{info.label}</Pill>
          </header>
          <pre className="quote-text">{work.quotationText.replace(/\*/g, '')}</pre>
          <div className="work-buttons">
            {open && !['accepted'].includes(quote.status) && (
              <Button variant="secondary" size="sm" icon="edit" onClick={() => setEditing(true)}>
                Change quotation
              </Button>
            )}
            <Button variant="secondary" size="sm" icon="copy" onClick={() => navigator.clipboard.writeText(work.quotationText).then(() => toast('Quotation copied'), () => toast('Copying is blocked in this browser', 'error'))}>
              Copy text
            </Button>
            {!work.connected && (
              <LinkButton href={whatsappLink(lead.phone, settings.countryCode, work.quotationText)} icon="whatsapp" iconColor="#1fa855">
                Send from your phone
              </LinkButton>
            )}
          </div>
          {open && ['generated', 'sent'].includes(quote.status) && (
            <div className="answer-row">
              <span>They answered by phone?</span>
              <button type="button" className="chip" disabled={Boolean(busy)} onClick={() => answer('accept', 'Quotation accepted')}>
                Accepted
              </button>
              <button type="button" className="chip" disabled={Boolean(busy)} onClick={() => answer('changes', 'Changes noted')}>
                Wants changes
              </button>
              <button type="button" className="chip" disabled={Boolean(busy)} onClick={() => answer('decline', 'Marked as declined')}>
                Declined
              </button>
            </div>
          )}
        </section>
      )}
      {(work.payments.length > 0 || quote?.status === 'accepted') && (
        <section className="work-card">
          <header className="work-head">
            <h4>Payment</h4>
            {paid > 0 && <span className="muted small">{money(paid)} received</span>}
          </header>
          {!work.onlinePayments && <p className="muted small">Online payment is not connected, so a team member confirms each payment.</p>}
          <ul className="pay-rows">
            {work.payments.map((p) => (
              <PaymentRow key={p._id} payment={p} lead={lead} canConfirm={canDo(user, ['sales-manager', 'orders', 'store-manager'])} />
            ))}
          </ul>
          {open && !lead.order && quote?.status === 'accepted' && !waiting && (
            <div className="work-buttons">
              <Button icon="wallet" busy={busy === 'advance'} onClick={() => ask('advance')}>
                Ask for {money(quote.requiredAdvance)}
              </Button>
              <Button variant="secondary" busy={busy === 'full'} onClick={() => ask('full')}>
                Ask for the full {money(quote.total)}
              </Button>
            </div>
          )}
          {!lead.order && paid > 0 && !waiting && (
            <div className="work-buttons">
              <Button variant="secondary" size="sm" icon="receipt" busy={busy === 'order'} onClick={() => run('order', () => api.post(`/leads/${lead._id}/order`), 'Order made')}>
                Make the order now
              </Button>
            </div>
          )}
        </section>
      )}
      {work.quotations.length > 1 && (
        <section className="work-card">
          <h4>Earlier quotations</h4>
          <ul className="plain-rows">
            {work.quotations
              .filter((q) => q._id !== quote?._id)
              .map((q) => (
                <li key={q._id}>
                  <span>{q.quoteNo}</span>
                  <span>{money(q.total)}</span>
                  <span className="muted small">
                    {QUOTE_STATUS[q.status]?.label} · {formatDate(q.createdAt)}
                  </span>
                </li>
              ))}
          </ul>
        </section>
      )}
    </>
  );
}

const KINDS = { image: 'Picture', audio: 'Voice message', video: 'Video', document: 'Document', location: 'Location' };
// WhatsApp writes bold as *text*.
const bold = (text) => text.split(/(\*[^*\n]+\*)/).map((part, i) => (/^\*[^*\n]+\*$/.test(part) ? <strong key={i}>{part.slice(1, -1)}</strong> : part));
const words = (m) => (/^\[\w+\]$/.test(m.text || '') || !m.text ? m.file || KINDS[m.type] || m.text || 'Message' : bold(m.text));
const FROM = { customer: 'Customer', team: 'Team', bot: 'Vera' };

/** The WhatsApp chat as it is now, with the way into the inbox to answer. */
export function ChatPanel({ lead }) {
  const { version, navigate, isAdmin } = useApp();
  const [tick, setTick] = useState(0);
  const { data, error, loading } = useData((signal) => api.get(`/leads/${lead._id}/chat`, { signal }), [lead._id, version, tick]);
  const list = useRef(null);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [data]);

  if (!data && loading) return <Loading text="Loading the chat…" />;
  if (!data) return <ErrorNote error={error} onRetry={() => setTick((n) => n + 1)} />;
  if (!data.connected) {
    return (
      <div className="work-card">
        <EmptyState
          icon="whatsapp"
          title="WhatsApp is not connected"
          text="Connect it once and every chat with this customer shows here."
          action={
            isAdmin && (
              <Button variant="secondary" onClick={() => navigate('settings')}>
                Open settings
              </Button>
            )
          }
        />
      </div>
    );
  }
  return (
    <section className="work-card chat-card">
      <header className="work-head">
        <h4>WhatsApp chat</h4>
        <LinkButton href={data.link} icon="whatsapp" iconColor="#1fa855">
          Open and reply
        </LinkButton>
      </header>
      <ErrorNote error={error} />
      {data.messages.length === 0 ? (
        <p className="muted small">No messages with this number yet.</p>
      ) : (
        <ol className="chat-list" ref={list}>
          {data.more && <li className="chat-more">Earlier messages are in the inbox.</li>}
          {data.messages.map((m) => (
            <li key={m.id} className={`from-${m.from}`}>
              <p>{words(m)}</p>
              <span>
                {m.by || FROM[m.from]} · {when(m.at)}
                {m.status === 'failed' ? ' · not delivered' : ''}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
