import { useState } from 'react';
import { Button, Card, ErrorNote, Field, PageHeader, Segmented } from '../components/ui.jsx';
import { PaymentSettings, StoreSettings, WhatsappSettings } from '../features/settings/WhatsappSettings.jsx';
import { api } from '../lib/api.js';
import { useApp } from '../lib/appContext.js';

function BakeryProfile() {
  const { settings, setSettings, isAdmin, toast } = useApp();
  const [form, setForm] = useState({
    bakeryName: settings.bakeryName || '',
    phone: settings.phone || '',
    email: settings.email || '',
    address: settings.address || '',
    countryCode: settings.countryCode || '91',
    currency: settings.currency || '₹',
    dailyCapacity: settings.dailyCapacity || 15,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { settings: saved } = await api.patch('/settings', form);
      setSettings(saved);
      toast('Bakery details saved');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Bakery details" subtitle="Used on the enquiry form, WhatsApp messages and kitchen tickets.">
      <form className="form" onSubmit={submit}>
        <fieldset disabled={!isAdmin}>
          <div className="form-grid">
            <Field label="Bakery name">
              <input value={form.bakeryName} onChange={set('bakeryName')} maxLength={80} />
            </Field>
            <Field label="Phone / WhatsApp number" hint="Customers reach you here; used for click-to-chat links">
              <input value={form.phone} onChange={set('phone')} maxLength={30} />
            </Field>
            <Field label="Email">
              <input type="email" value={form.email} onChange={set('email')} maxLength={160} />
            </Field>
            <Field label="Cakes you can bake a day" hint="Shown as the capacity line">
              <input type="number" min="1" max="500" value={form.dailyCapacity} onChange={set('dailyCapacity')} />
            </Field>
            <Field label="Phone country code" hint="Added to 10-digit numbers for WhatsApp links">
              <input value={form.countryCode} onChange={set('countryCode')} maxLength={5} inputMode="numeric" />
            </Field>
            <Field label="Currency symbol">
              <input value={form.currency} onChange={set('currency')} maxLength={4} />
            </Field>
            <Field label="Address" wide>
              <textarea rows={2} value={form.address} onChange={set('address')} maxLength={400} />
            </Field>
          </div>
        </fieldset>
        <ErrorNote error={error} />
        {isAdmin ? (
          <Button type="submit" icon="check" busy={busy}>
            Save details
          </Button>
        ) : (
          <p className="muted small">Only an admin can change these.</p>
        )}
      </form>
    </Card>
  );
}

function ChangePassword() {
  const { toast } = useApp();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', repeat: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError(null);
    if (form.newPassword !== form.repeat) {
      setError(new Error('The two new passwords are not the same.'));
      return;
    }
    setBusy(true);
    try {
      await api.post('/auth/password', { currentPassword: form.currentPassword, newPassword: form.newPassword });
      setForm({ currentPassword: '', newPassword: '', repeat: '' });
      toast('Password changed. Other devices are logged out.');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Your password" subtitle="Changing it logs you out everywhere else">
      <form className="form" onSubmit={submit}>
        <div className="form-grid">
          <Field label="Current password" required>
            <input type="password" value={form.currentPassword} onChange={set('currentPassword')} required autoComplete="current-password" />
          </Field>
          <Field label="New password" required hint="At least 8 characters">
            <input type="password" value={form.newPassword} onChange={set('newPassword')} required minLength={8} autoComplete="new-password" />
          </Field>
          <Field label="New password again" required>
            <input type="password" value={form.repeat} onChange={set('repeat')} required minLength={8} autoComplete="new-password" />
          </Field>
        </div>
        <ErrorNote error={error} />
        <Button type="submit" icon="check" busy={busy}>
          Change password
        </Button>
      </form>
    </Card>
  );
}

export default function Settings() {
  const { settings, isAdmin } = useApp();
  const [tab, setTab] = useState('bakery');
  return (
    <div className="page settings-page">
      <PageHeader title="Settings" subtitle="Bakery details and your sign-in. Lead channels are under Lead sources." />
      {isAdmin && (
        <div className="settings-tabs">
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: 'bakery', label: 'Bakery', icon: 'cake' },
              { value: 'whatsapp', label: 'WhatsApp bot', icon: 'whatsapp' },
              { value: 'payments', label: 'Payments', icon: 'wallet' },
              { value: 'stores', label: 'Stores', icon: 'store' },
            ]}
          />
        </div>
      )}
      {tab === 'bakery' && (
        <div className="settings-grid">
          <BakeryProfile key={settings.updatedAt || 'loading'} />
          <ChangePassword />
        </div>
      )}
      {/* Waits for the saved values, so the boxes never start empty. */}
      {tab === 'whatsapp' && settings.updatedAt && <WhatsappSettings />}
      {tab === 'payments' && settings.updatedAt && <PaymentSettings />}
      {tab === 'stores' && <StoreSettings />}
    </div>
  );
}
