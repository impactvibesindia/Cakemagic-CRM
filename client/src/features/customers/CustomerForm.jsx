import { useState } from 'react';
import { Button, ErrorNote, Field, Modal, Toggle } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useApp } from '../../lib/appContext.js';
import { SOURCE_KEYS, SOURCES } from '../../lib/constants.js';
import { dateInput } from '../../lib/format.js';
import { useFlavourOptions } from '../leads/LeadForm.jsx';

export default function CustomerForm({ initial = {}, editing, onClose, onSaved }) {
  const { toast, open } = useApp();
  const flavours = useFlavourOptions();
  const [form, setForm] = useState({
    name: initial.name || '',
    phone: initial.phone || '',
    email: initial.email || '',
    address: initial.address || '',
    birthday: dateInput(initial.birthday),
    anniversary: dateInput(initial.anniversary),
    eggless: Boolean(initial.eggless),
    favouriteFlavour: initial.favouriteFlavour || '',
    tags: (initial.tags || []).join(', '),
    source: initial.source || 'other',
    notes: initial.notes || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e?.target ? e.target.value : e }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = { ...form, birthday: form.birthday || null, anniversary: form.anniversary || null };
    try {
      const { customer } = editing ? await api.patch(`/customers/${initial._id}`, body) : await api.post('/customers', body);
      toast(editing ? 'Customer updated' : `${customer.name} added`);
      onSaved(customer);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  const existingId = error?.data?.existingId;

  return (
    <Modal
      title={editing ? `Edit ${initial.name}` : 'New customer'}
      subtitle="Birthdays and favourites help you bring them back"
      icon="user"
      size="lg"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="customer-form" icon="check" busy={busy}>
            {editing ? 'Save customer' : 'Add customer'}
          </Button>
        </>
      }
    >
      <form id="customer-form" className="form" onSubmit={submit}>
        <div className="form-grid">
          <Field label="Name" required>
            <input value={form.name} onChange={set('name')} required maxLength={120} autoFocus />
          </Field>
          <Field label="Phone / WhatsApp">
            <input value={form.phone} onChange={set('phone')} inputMode="tel" maxLength={30} />
          </Field>
          <Field label="Email">
            <input type="email" value={form.email} onChange={set('email')} maxLength={160} />
          </Field>
          <Field label="Found us through">
            <select value={form.source} onChange={set('source')}>
              <option value="other">Other / not sure</option>
              {SOURCE_KEYS.map((key) => (
                <option key={key} value={key}>
                  {SOURCES[key].label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Address" wide>
            <textarea rows={2} value={form.address} onChange={set('address')} maxLength={400} />
          </Field>
          <Field label="Birthday" hint="We'll remind you two weeks before">
            <input type="date" value={form.birthday} onChange={set('birthday')} />
          </Field>
          <Field label="Anniversary">
            <input type="date" value={form.anniversary} onChange={set('anniversary')} />
          </Field>
          <Field label="Favourite flavour">
            <input value={form.favouriteFlavour} onChange={set('favouriteFlavour')} list="customer-flavours" maxLength={60} />
          </Field>
          <Field label="Tags" hint="Comma separated, e.g. VIP, Corporate">
            <input value={form.tags} onChange={set('tags')} maxLength={300} />
          </Field>
          <Field label="Notes" wide>
            <textarea rows={2} value={form.notes} onChange={set('notes')} maxLength={2000} placeholder="Allergies, how they like to be contacted…" />
          </Field>
        </div>
        <Toggle checked={form.eggless} onChange={(v) => setForm((f) => ({ ...f, eggless: v }))} label="Prefers eggless cakes" icon="eggless" />
        <datalist id="customer-flavours">
          {flavours.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
        <ErrorNote error={error} />
        {existingId && (
          <Button
            variant="soft"
            icon="user"
            onClick={() => {
              onClose();
              open('customer', existingId);
            }}
          >
            Open that customer
          </Button>
        )}
      </form>
    </Modal>
  );
}
