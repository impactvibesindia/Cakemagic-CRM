import { useMemo, useState } from 'react';
import { Button, ErrorNote, Field, Modal, SourceIcon, Toggle } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useApp } from '../../lib/appContext.js';
import { readOptions } from '../../lib/cakeOptions.js';
import { LEAD_STATUSES, OCCASIONS, PRIORITIES, SOURCE_KEYS, SOURCES } from '../../lib/constants.js';
import { combineLocal, dateInput, localDateInput, localTimeInput } from '../../lib/format.js';

function toForm(lead = {}, userId) {
  return {
    name: lead.name || '',
    phone: lead.phone || '',
    email: lead.email || '',
    handle: lead.handle || '',
    source: lead.source || '',
    status: lead.status || 'new',
    occasion: lead.occasion || 'birthday',
    eventDate: dateInput(lead.eventDate),
    budget: lead.budget ?? '',
    message: lead.message || '',
    followUpAt: dateInput(lead.followUpAt) || dateInput(new Date()),
    assignedTo: lead.assignedTo?._id || lead.assignedTo || userId || '',
    flavour: lead.cake?.flavour || '',
    weightKg: lead.cake?.weightKg ?? '',
    tiers: lead.cake?.tiers ?? 1,
    eggless: Boolean(lead.cake?.eggless),
    theme: lead.cake?.theme || '',
    dueDate: localDateInput(lead.dueAt),
    dueTime: localTimeInput(lead.dueAt),
    fulfilment: lead.fulfilment || '',
    address: lead.address || '',
    cakeMessage: lead.cakeMessage || '',
    instructions: lead.instructions || '',
    priority: lead.priority || 'normal',
  };
}

export function useFlavourOptions() {
  const { products, settings } = useApp();
  const saved = settings.website?.cakeOptions;
  return useMemo(() => {
    const set = new Set(readOptions(saved).flavours.filter((f) => f.on).map((f) => f.name));
    for (const p of products) for (const f of p.flavours || []) set.add(f);
    return [...set].sort();
  }, [products, saved]);
}

export default function LeadForm({ initial, editing, onClose, onSaved }) {
  const { team, user, toast } = useApp();
  const [form, setForm] = useState(() => toForm(initial, user._id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const flavours = useFlavourOptions();

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e?.target ? e.target.value : e }));
  const source = SOURCES[form.source];

  async function submit(e) {
    e.preventDefault();
    if (!form.source) {
      setError(new Error('Pick where this lead came from.'));
      return;
    }
    setBusy(true);
    setError(null);
    const body = {
      name: form.name,
      phone: form.phone,
      email: form.email,
      handle: form.handle,
      source: form.source,
      occasion: form.occasion,
      eventDate: form.eventDate || null,
      budget: form.budget === '' ? null : form.budget,
      followUpAt: form.followUpAt || null,
      assignedTo: form.assignedTo || null,
      dueAt: form.dueDate ? combineLocal(form.dueDate, form.dueTime).toISOString() : null,
      fulfilment: form.fulfilment,
      address: form.address,
      cakeMessage: form.cakeMessage,
      instructions: form.instructions,
      priority: form.priority,
      cake: {
        flavour: form.flavour,
        weightKg: form.weightKg === '' ? null : form.weightKg,
        tiers: form.tiers === '' ? null : form.tiers,
        eggless: form.eggless,
        theme: form.theme,
      },
    };
    if (editing) body.status = form.status;
    else body.message = form.message;
    try {
      const { lead } = editing ? await api.patch(`/leads/${initial._id}`, body) : await api.post('/leads', body);
      toast(editing ? 'Lead updated' : `${lead.name} added to leads`);
      onSaved(lead);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={editing ? `Edit ${initial.name}` : 'New lead'}
      subtitle="Log an enquiry so nobody forgets to follow up."
      icon="sparkles"
      size="lg"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="lead-form" icon="check" busy={busy}>
            {editing ? 'Save lead' : 'Add lead'}
          </Button>
        </>
      }
    >
      <form id="lead-form" className="form" onSubmit={submit}>
        <div className="form-section">
          <h4>Source</h4>
          <div className="source-picker">
            {SOURCE_KEYS.map((key) => (
              <button
                type="button"
                key={key}
                className={form.source === key ? 'active' : ''}
                style={{ '--src': SOURCES[key].color, '--src-soft': SOURCES[key].soft }}
                onClick={() => setForm((f) => ({ ...f, source: key }))}
              >
                <SourceIcon source={key} size={12} />
                {SOURCES[key].label}
              </button>
            ))}
          </div>
        </div>

        <div className="form-section">
          <h4>Who is it?</h4>
          <div className="form-grid">
            <Field label="Name" required>
              <input value={form.name} onChange={set('name')} required maxLength={120} placeholder="e.g. Priya Sharma" />
            </Field>
            <Field label="Phone / WhatsApp">
              <input value={form.phone} onChange={set('phone')} inputMode="tel" maxLength={30} placeholder="+91 98xxx xxxxx" />
            </Field>
            {source?.handleLabel && (
              <Field label={source.handleLabel}>
                <input value={form.handle} onChange={set('handle')} maxLength={80} placeholder="@username" />
              </Field>
            )}
            <Field label="Email">
              <input type="email" value={form.email} onChange={set('email')} maxLength={160} />
            </Field>
          </div>
        </div>

        <div className="form-section">
          <div className="stack">
            <h4>The cake they want</h4>
            <div className="form-grid">
              <Field label="Occasion">
                <select value={form.occasion} onChange={set('occasion')}>
                  {Object.entries(OCCASIONS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Event date">
                <input type="date" value={form.eventDate} onChange={set('eventDate')} />
              </Field>
              <Field label="Flavour">
                <input value={form.flavour} onChange={set('flavour')} list="flavour-options" maxLength={60} placeholder="e.g. Red Velvet" />
              </Field>
              <Field label="Weight (kg)">
                <input type="number" min="0" step="0.5" value={form.weightKg} onChange={set('weightKg')} />
              </Field>
              <Field label="Tiers">
                <input type="number" min="1" max="6" value={form.tiers} onChange={set('tiers')} />
              </Field>
              <Field label="Budget">
                <input type="number" min="0" step="50" value={form.budget} onChange={set('budget')} />
              </Field>
              <Field label="Theme / design idea" wide>
                <input value={form.theme} onChange={set('theme')} maxLength={200} placeholder="Colours, characters, text on the cake…" />
              </Field>
              <Field label="Needed on">
                <input type="date" value={form.dueDate} onChange={set('dueDate')} />
              </Field>
              <Field label="At">
                <input type="time" value={form.dueTime} onChange={set('dueTime')} />
              </Field>
              <Field label="Pickup or delivery">
                <select value={form.fulfilment} onChange={set('fulfilment')}>
                  <option value="">Not decided</option>
                  <option value="pickup">Pickup</option>
                  <option value="delivery">Delivery</option>
                </select>
              </Field>
              {form.fulfilment === 'delivery' && (
                <Field label="Delivery address" wide>
                  <input value={form.address} onChange={set('address')} maxLength={400} />
                </Field>
              )}
              <Field label="Message on the cake" wide>
                <input value={form.cakeMessage} onChange={set('cakeMessage')} maxLength={200} />
              </Field>
              <Field label="Special instructions" wide>
                <textarea rows={2} value={form.instructions} onChange={set('instructions')} maxLength={2000} />
              </Field>
            </div>
            <Toggle checked={form.eggless} onChange={(v) => setForm((f) => ({ ...f, eggless: v }))} label="Eggless" icon="eggless" />
          </div>
        </div>

        <div className="form-section">
          <h4>Next step</h4>
          <div className="form-grid">
            <Field label="Follow up on">
              <input type="date" value={form.followUpAt} onChange={set('followUpAt')} />
            </Field>
            <Field label="Looked after by">
              <select value={form.assignedTo} onChange={set('assignedTo')}>
                <option value="">Nobody yet</option>
                {team.map((m) => (
                  <option key={m._id} value={m._id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Priority">
              <select value={form.priority} onChange={set('priority')}>
                {Object.entries(PRIORITIES).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            {editing && (
              <Field label="Stage">
                <select value={form.status} onChange={set('status')}>
                  {LEAD_STATUSES.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {!editing && (
              <Field label="Their message" wide hint="Paste what they sent on Instagram, Facebook or WhatsApp.">
                <textarea rows={3} value={form.message} onChange={set('message')} maxLength={2000} />
              </Field>
            )}
          </div>
        </div>
        <datalist id="flavour-options">
          {flavours.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
        <ErrorNote error={error} />
      </form>
    </Modal>
  );
}
