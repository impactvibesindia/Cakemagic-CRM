import { useState } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { Button, Card, CopyField, ErrorNote, Field, Loading, Modal, Pill, Toggle } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useApp } from '../../lib/appContext.js';
import { LEAD_STAGES, LEAD_STATUSES } from '../../lib/constants.js';
import { timeAgo } from '../../lib/format.js';
import { useData } from '../../lib/hooks.js';
import { uploadFile } from '../leads/LeadWork.jsx';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function useSave() {
  const { setSettings, toast } = useApp();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);
  const save = async (body, message = 'Saved', label = 'save') => {
    setBusy(label);
    setError(null);
    try {
      const { settings } = await api.patch('/settings', body);
      setSettings(settings);
      toast(message);
      return true;
    } catch (err) {
      setError(err);
      return false;
    } finally {
      setBusy('');
    }
  };
  return { busy, error, save, setBusy };
}

function useCopy() {
  const { toast } = useApp();
  return (value, label) => navigator.clipboard.writeText(value).then(() => toast(`${label} copied`), () => toast('Copying is blocked in this browser', 'error'));
}

function Connection() {
  const { settings, setSettings, toast, confirm, version, refresh } = useApp();
  const { busy, error, save, setBusy } = useSave();
  const copy = useCopy();
  const bot = settings.bot || {};
  const [address, setAddress] = useState(bot.publicUrl || '');
  const [shown, setShown] = useState(false);
  const { data } = useData((signal) => api.get('/settings/bot-status', { signal }), [version]);

  const newKey = async () => {
    const ok = await confirm({ title: 'Make a new connection key?', message: 'The old key stops at once. WhatsApp updates pause until the new key is pasted in the WhatsApp platform.', confirmLabel: 'Make a new key', danger: true });
    if (!ok) return;
    setBusy('key');
    try {
      setSettings((await api.post('/settings/bot-key')).settings);
      toast('New key made');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };
  const retry = async () => {
    await api.post('/settings/bot-retry').catch((err) => toast(err.message, 'error'));
    setTimeout(refresh, 1500);
  };

  return (
    <Card
      title="WhatsApp connection"
      subtitle="Links this CRM to Vera, the bot on your WhatsApp number."
      action={<Pill color={bot.connectedAt ? '#15803d' : '#b45309'}>{bot.connectedAt ? 'Connected' : 'Not connected'}</Pill>}
    >
      <div className="form">
        {bot.connectedAt ? (
          <p className="muted small">
            {bot.businessName || 'WhatsApp'} connected {timeAgo(bot.connectedAt)}
            {bot.lastSeenAt ? `, last active ${timeAgo(bot.lastSeenAt)}` : ''}.
          </p>
        ) : (
          <p className="muted small">In the WhatsApp app, open Bot Studio and press CakeMagic CRM. Paste the address and the key there.</p>
        )}
        <Field label="Address of this CRM" hint="The https address your team opens the CRM on">
          <div className="inline-field">
            <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://crm.yourshop.com" maxLength={500} />
            <Button variant="secondary" busy={busy === 'address'} onClick={() => save({ bot: { publicUrl: address } }, 'Address saved', 'address')}>
              Save
            </Button>
          </div>
        </Field>
        <div className="field">
          <span className="field-label">Connection key</span>
          {shown ? (
            <CopyField value={settings.botKey || ''} label="Key" onCopy={copy} />
          ) : (
            <div className="work-buttons">
              <Button variant="secondary" size="sm" icon="eye" onClick={() => setShown(true)}>
                Show key
              </Button>
              <Button variant="secondary" size="sm" icon="copy" onClick={() => copy(settings.botKey || '', 'Key')}>
                Copy key
              </Button>
              <Button variant="ghost" size="sm" busy={busy === 'key'} onClick={newKey}>
                Make a new key
              </Button>
            </div>
          )}
          <span className="field-hint">Keep it private: it opens your leads and orders to whoever has it.</span>
        </div>
        {data?.waiting > 0 && (
          <p className="work-alert">
            <Icon name="alert" size={15} /> {data.waiting} {data.waiting === 1 ? 'update has' : 'updates have'} not reached WhatsApp yet. They are tried again by themselves.
            <Button variant="secondary" size="sm" onClick={retry}>
              Try now
            </Button>
          </p>
        )}
        {bot.lastError && <p className="muted small">Last problem: {bot.lastError}</p>}
        <ErrorNote error={error} />
      </div>
    </Card>
  );
}

// Website and staff-created orders sent to the customer's WhatsApp.
function WebsiteOrders() {
  const { settings } = useApp();
  const { busy, error, save } = useSave();
  const bot = settings.bot || {};
  const on = bot.orderMessages !== false;
  const todo = !bot.connectedAt
    ? 'Connect WhatsApp above first.'
    : !bot.websiteUrl
      ? 'Add your website link under “Links and reminders” first.'
      : !bot.orderMessagesReady
        ? 'WhatsApp has to approve this message once. In the WhatsApp app, open Bot Studio, press CakeMagic CRM, go to number 4 and press Send for approval. Until then, only customers who wrote to you in the last 24 hours get it.'
        : '';
  return (
    <Card
      title="Order details on WhatsApp"
      subtitle="After a website or manual CRM order, the customer gets the cake, date, price and a link to the order."
      action={<Toggle checked={on} label={on ? 'On' : 'Off'} onChange={(v) => !busy && save({ bot: { orderMessages: v } }, v ? 'Order details are sent to customers' : 'Automatic order messages are off')} />}
    >
      {on && todo ? (
        <p className="work-alert">{todo}</p>
      ) : (
        <p className="muted small">{on ? 'Ready. Open an order to see whether its message arrived.' : 'Automatic messages are off for website and manual CRM orders.'}</p>
      )}
      <ErrorNote error={error} />
    </Card>
  );
}

function BotRules() {
  const { settings } = useApp();
  const { busy, error, save } = useSave();
  const bot = settings.bot || {};
  const [form, setForm] = useState({
    websiteUrl: bot.websiteUrl || '',
    reviewUrl: bot.reviewUrl || '',
    offerText: bot.offerText || '',
    assignment: bot.assignment || 'round_robin',
    advancePercent: bot.advancePercent ?? 50,
    taxPercent: bot.taxPercent ?? 0,
    quoteValidDays: bot.quoteValidDays ?? 3,
    slotMinutes: bot.slotMinutes ?? 120,
    maxPerSlot: bot.maxPerSlot ?? 0,
    deliveryMode: bot.deliveryMode || 'all',
    pincodes: (bot.pincodes || []).join(', '),
    radiusKm: bot.radiusKm ?? 10,
    prepHours: bot.prepHours ?? 6,
    morningUntil: bot.morningUntil || '12:00',
    reminderDaysBefore: bot.reminderDaysBefore ?? 7,
    repeatAfterDays: bot.repeatAfterDays ?? 60,
  });
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const number = (key, label, hint, extra) => (
    <Field label={label} hint={hint}>
      <input type="number" min="0" value={form[key]} onChange={set(key)} {...extra} />
    </Field>
  );
  return (
    <Card title="What Vera works with" subtitle="Vera uses these answers and limits. Prices and flavours always come from your team.">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          save({ bot: form }, 'Bot settings saved');
        }}
      >
        <div className="form-section">
          <h4>Leads and quotations</h4>
          <div className="form-grid">
            <Field label="New leads go to">
              <select value={form.assignment} onChange={set('assignment')}>
                <option value="round_robin">Salespeople in turn</option>
                <option value="least_busy">Whoever has the fewest open leads</option>
                <option value="manual">Nobody: we pick by hand</option>
              </select>
            </Field>
            {number('advancePercent', 'Smallest advance (%)', 'Customers pay this much or all of it. 50% is the least.', { min: 50, max: 100 })}
            {number('taxPercent', 'Tax on quotations (%)', '', { max: 100, step: '0.5' })}
            {number('quoteValidDays', 'Quotation valid for (days)', '', { min: 1, max: 90 })}
          </div>
        </div>
        <div className="form-section">
          <h4>Pickup and delivery</h4>
          <div className="form-grid">
            {number('slotMinutes', 'Minutes between times', 'How far apart the times on offer are', { min: 15, max: 240 })}
            {number('maxPerSlot', 'Orders per time', '0 means no limit')}
            <Field label="We deliver">
              <select value={form.deliveryMode} onChange={set('deliveryMode')}>
                <option value="all">Everywhere</option>
                <option value="pincode">Only to these PIN codes</option>
                <option value="radius">Within a distance from the store</option>
              </select>
            </Field>
            {form.deliveryMode === 'radius' && number('radiusKm', 'Distance (km)', 'Needs the store’s position under Stores')}
            {form.deliveryMode === 'pincode' && (
              <Field label="PIN codes" wide hint="Separate them with commas or spaces">
                <textarea rows={2} value={form.pincodes} onChange={set('pincodes')} />
              </Field>
            )}
          </div>
        </div>
        <div className="form-section">
          <h4>Kitchen</h4>
          <div className="form-grid">
            {number('prepHours', 'Hours to make a cake', 'Used to plan when an order must start')}
            <Field label="Morning orders are due before" hint="These are made the evening before">
              <input type="time" value={form.morningUntil} onChange={set('morningUntil')} />
            </Field>
          </div>
        </div>
        <div className="form-section">
          <h4>Links and reminders</h4>
          <div className="form-grid">
            <Field label="Website" hint="Where “Browse Cake Collection” opens">
              <input value={form.websiteUrl} onChange={set('websiteUrl')} placeholder="https://" maxLength={500} />
            </Field>
            <Field label="Google review link" hint="Sent to happy customers">
              <input value={form.reviewUrl} onChange={set('reviewUrl')} placeholder="https://" maxLength={500} />
            </Field>
            {number('reminderDaysBefore', 'Birthday reminder (days before)', 'Only for customers who agreed to offers')}
            {number('repeatAfterDays', 'Come-back offer (days after an order)', '0 switches it off')}
            <Field label="Offer text in reminders" wide>
              <input value={form.offerText} onChange={set('offerText')} maxLength={300} placeholder="e.g. 10% off your next cake this month" />
            </Field>
          </div>
        </div>
        <ErrorNote error={error} />
        <Button type="submit" icon="check" busy={busy === 'save'}>
          Save
        </Button>
      </form>
    </Card>
  );
}

function StageMap() {
  const { settings } = useApp();
  const { busy, error, save } = useSave();
  const [map, setMap] = useState(() => ({ ...(settings.bot?.stageStatus || {}) }));
  const columns = LEAD_STATUSES.filter((s) => !['won', 'lost'].includes(s.key));
  return (
    <Card title="Bot steps on your lead board" subtitle="Which of your columns a lead sits in at each step.">
      <div className="form">
        <ul className="plain-rows">
          {Object.entries(LEAD_STAGES).map(([key, stage]) => (
            <li key={key}>
              <span>{stage.label}</span>
              {['converted', 'lost'].includes(key) ? (
                <span className="muted">{key === 'lost' ? 'Lost' : 'Won'}</span>
              ) : (
                <select value={map[key] || stage.status} onChange={(e) => setMap((m) => ({ ...m, [key]: e.target.value }))} aria-label={`Column for ${stage.label}`}>
                  {columns.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              )}
            </li>
          ))}
        </ul>
        <ErrorNote error={error} />
        <Button icon="check" busy={busy === 'save'} onClick={() => save({ bot: { stageStatus: map } }, 'Columns saved')}>
          Save columns
        </Button>
      </div>
    </Card>
  );
}

function Festival() {
  const { toast, confirm } = useApp();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const start = async () => {
    const ok = await confirm({ title: 'Send this festival offer?', message: 'It goes on WhatsApp to every customer who agreed to receive offers. Each message is charged by your WhatsApp platform.', confirmLabel: 'Send the offer' });
    if (!ok) return;
    setBusy(true);
    try {
      const { count } = await api.post('/settings/festival', { text });
      toast(count ? `The offer is on its way to ${count} ${count === 1 ? 'customer' : 'customers'}` : 'No customer has agreed to offers yet', count ? 'success' : 'info');
      if (count) setText('');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Festival offer" subtitle="Only customers who agreed to receive offers get it.">
      <div className="form">
        <Field label="Message">
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={600} placeholder="Happy Diwali! Order any 1 kg cake this week and get…" />
        </Field>
        <Button variant="secondary" icon="gift" busy={busy} disabled={text.trim().length < 10} onClick={start}>
          Send offer
        </Button>
      </div>
    </Card>
  );
}

export function WhatsappSettings() {
  return (
    <div className="settings-grid">
      <div className="stack-gap">
        <Connection />
        <WebsiteOrders />
        <StageMap />
        <Festival />
      </div>
      <BotRules />
    </div>
  );
}

export function PaymentSettings() {
  const { settings, toast } = useApp();
  const { busy, error, save, setBusy } = useSave();
  const copy = useCopy();
  const pay = settings.pay || {};
  const [form, setForm] = useState({ provider: pay.provider || 'manual', keyId: pay.keyId || '', upiId: pay.upiId || '', upiName: pay.upiName || '', note: pay.note || '' });
  const [secrets, setSecrets] = useState({ payKeySecret: '', payWebhookSecret: '' });
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const base = settings.bot?.publicUrl || window.location.origin;
  const online = form.provider === 'razorpay';

  const submit = async (e) => {
    e.preventDefault();
    const body = { pay: form };
    for (const [key, value] of Object.entries(secrets)) if (value.trim()) body[key] = value.trim();
    if (await save(body, 'Payment settings saved')) setSecrets({ payKeySecret: '', payWebhookSecret: '' });
  };
  const pickQr = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy('qr');
    try {
      await save({ pay: { upiQr: await uploadFile(file) } }, 'QR code saved', 'qr');
    } catch (err) {
      toast(err.message, 'error');
      setBusy('');
    }
  };

  return (
    <div className="settings-grid">
      <Card title="How customers pay" subtitle="Used for WhatsApp orders, website orders and balances.">
        <form className="form" onSubmit={submit}>
          <Field label="Payment method">
            <select value={form.provider} onChange={set('provider')}>
              <option value="manual">UPI, checked by our team</option>
              <option value="razorpay">Razorpay payment links, checked automatically</option>
            </select>
          </Field>
          {online && (
            <div className="form-grid">
              <Field label="Razorpay key ID">
                <input value={form.keyId} onChange={set('keyId')} maxLength={80} placeholder="rzp_live_…" autoComplete="off" />
              </Field>
              <Field label="Razorpay key secret" hint={settings.payKeySecret ? `Saved: ${settings.payKeySecret}` : 'Not saved yet'}>
                <input type="password" value={secrets.payKeySecret} onChange={(e) => setSecrets((s) => ({ ...s, payKeySecret: e.target.value }))} autoComplete="new-password" />
              </Field>
              <Field label="Webhook secret" hint={settings.payWebhookSecret ? `Saved: ${settings.payWebhookSecret}` : 'Type one here and the same one in Razorpay'}>
                <input type="password" value={secrets.payWebhookSecret} onChange={(e) => setSecrets((s) => ({ ...s, payWebhookSecret: e.target.value }))} autoComplete="new-password" />
              </Field>
            </div>
          )}
          <div className="form-grid">
            <Field label="UPI ID" hint={online ? 'Used if the payment link cannot be made' : 'Customers pay to this'}>
              <input value={form.upiId} onChange={set('upiId')} maxLength={120} placeholder="yourshop@bank" />
            </Field>
            <Field label="Name on the UPI account">
              <input value={form.upiName} onChange={set('upiName')} maxLength={80} />
            </Field>
            <Field label="Note with the payment details" wide>
              <input value={form.note} onChange={set('note')} maxLength={300} placeholder="e.g. Please write your enquiry ID in the payment note" />
            </Field>
          </div>
          <ErrorNote error={error} />
          <Button type="submit" icon="check" busy={busy === 'save'}>
            Save
          </Button>
        </form>
      </Card>
      <div className="stack-gap">
        <Card title="UPI QR code" subtitle="Sent on WhatsApp with the UPI ID.">
          <div className="form">
            {pay.upiQr ? <img className="qr-picture" src={`/api/media/${pay.upiQr}`} alt="Your UPI QR code" /> : <p className="muted small">No QR code yet.</p>}
            <div className="work-buttons">
              <label className="btn btn-secondary btn-sm">
                <Icon name="plus" size={14} />
                <span>{busy === 'qr' ? 'Saving…' : pay.upiQr ? 'Change picture' : 'Add picture'}</span>
                <input type="file" accept="image/*" hidden onChange={pickQr} />
              </label>
              {pay.upiQr && (
                <Button variant="ghost" size="sm" onClick={() => save({ pay: { upiQr: null } }, 'QR code removed')}>
                  Remove
                </Button>
              )}
            </div>
          </div>
        </Card>
        {online && (
          <Card title="Razorpay webhook" subtitle="Add this address in Razorpay, Settings, Webhooks. Tick payment_link.paid, payment_link.expired, payment_link.cancelled and payment.failed.">
            <CopyField value={`${base.replace(/\/+$/, '')}/api/pay/razorpay`} label="Webhook address" onCopy={copy} />
          </Card>
        )}
      </div>
    </div>
  );
}

function StoreForm({ store, onClose, onSaved }) {
  const { toast } = useApp();
  const [form, setForm] = useState({
    name: store.name || '',
    phone: store.phone || '',
    address: store.address || '',
    mapUrl: store.mapUrl || '',
    lat: store.lat ?? '',
    lng: store.lng ?? '',
    opensAt: store.opensAt || '09:00',
    closesAt: store.closesAt || '22:00',
    days: store.days || [0, 1, 2, 3, 4, 5, 6],
    closedDates: (store.closedDates || []).join(', '),
    active: store.active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = { ...form, closedDates: form.closedDates.split(/[\s,;]+/).filter(Boolean), lat: form.lat === '' ? null : form.lat, lng: form.lng === '' ? null : form.lng };
    const wrong = body.closedDates.find((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d));
    try {
      if (wrong) throw new Error(`Write holidays like 2026-12-25, not “${wrong}”.`);
      if (store._id) await api.patch(`/stores/${store._id}`, body);
      else await api.post('/stores', body);
      toast('Store saved');
      onSaved();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return (
    <Modal
      title={store._id ? store.name : 'Add a store'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="store-form" icon="check" busy={busy}>
            Save store
          </Button>
        </>
      }
    >
      <form id="store-form" className="form" onSubmit={submit}>
        <div className="form-grid">
          <Field label="Name" required>
            <input value={form.name} onChange={set('name')} maxLength={60} required />
          </Field>
          <Field label="Phone">
            <input value={form.phone} onChange={set('phone')} maxLength={30} />
          </Field>
          <Field label="Address" wide>
            <textarea rows={2} value={form.address} onChange={set('address')} maxLength={400} />
          </Field>
          <Field label="Google Maps link" wide hint="Maps, your shop, Share, Copy link">
            <input value={form.mapUrl} onChange={set('mapUrl')} placeholder="https://maps.app.goo.gl/…" maxLength={1000} />
          </Field>
          <Field label="Opens at">
            <input type="time" value={form.opensAt} onChange={set('opensAt')} required />
          </Field>
          <Field label="Closes at">
            <input type="time" value={form.closesAt} onChange={set('closesAt')} required />
          </Field>
          <Field label="Latitude" hint="Only needed for delivery by distance">
            <input type="number" step="any" value={form.lat} onChange={set('lat')} />
          </Field>
          <Field label="Longitude">
            <input type="number" step="any" value={form.lng} onChange={set('lng')} />
          </Field>
          <Field label="Holidays" wide hint="Dates like 2026-12-25, separated by commas">
            <input value={form.closedDates} onChange={set('closedDates')} />
          </Field>
        </div>
        <div className="chip-row" role="group" aria-label="Open days">
          {DAYS.map((day, i) => (
            <button
              type="button"
              key={day}
              className={`chip ${form.days.includes(i) ? 'active' : ''}`}
              aria-pressed={form.days.includes(i)}
              onClick={() => setForm((f) => ({ ...f, days: f.days.includes(i) ? f.days.filter((d) => d !== i) : [...f.days, i].sort() }))}
            >
              {day}
            </button>
          ))}
        </div>
        <Toggle checked={form.active} onChange={(v) => setForm((f) => ({ ...f, active: v }))} label="Customers can pick up here" icon="store" />
        <ErrorNote error={error} />
      </form>
    </Modal>
  );
}

export function StoreSettings() {
  const { version, refresh, confirm, toast } = useApp();
  const [editing, setEditing] = useState(null);
  const { data, error, loading } = useData((signal) => api.get('/stores', { signal }), [version]);
  const remove = async (store) => {
    if (!(await confirm({ title: `Remove ${store.name}?`, message: 'Vera stops offering this store. Orders that were picked up here keep their record.', confirmLabel: 'Remove store', danger: true }))) return;
    try {
      await api.del(`/stores/${store._id}`);
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  return (
    <Card
      title="Stores"
      subtitle="Vera shares the address, hours and map, and offers pickup times inside these hours."
      action={
        <Button size="sm" icon="plus" onClick={() => setEditing({})}>
          Add store
        </Button>
      }
    >
      <ErrorNote error={error} />
      {!data && loading && <Loading />}
      <ul className="store-list">
        {(data?.stores || []).map((store) => (
          <li key={store._id}>
            <div>
              <strong>{store.name}</strong> {store.active === false && <Pill color="#78716c">Closed to pickup</Pill>}
              <p>{store.address || 'No address yet'}</p>
              <p className="muted small">
                {store.opensAt} to {store.closesAt}, {store.days?.length === 7 ? 'all seven days' : store.days?.map((d) => DAYS[d]).join(', ')}
                {store.mapUrl ? '' : ' · no map link yet'}
              </p>
            </div>
            <div className="work-buttons">
              <Button variant="secondary" size="sm" icon="edit" onClick={() => setEditing(store)}>
                Edit
              </Button>
              {data.stores.length > 1 && (
                <Button variant="ghost" size="sm" onClick={() => remove(store)}>
                  Remove
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {editing && (
        <StoreForm
          store={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
    </Card>
  );
}
