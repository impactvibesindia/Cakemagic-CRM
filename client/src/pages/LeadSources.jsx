import { useState } from 'react';
import { Icon } from '../components/Icon.jsx';
import { Button, Card, CopyField, ErrorNote, Field, PageHeader, SourceIcon, Toggle } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { useApp } from '../lib/appContext.js';
import { SOURCE_KEYS, SOURCES } from '../lib/constants.js';
import { phoneDigits, timeAgo } from '../lib/format.js';
import { useData } from '../lib/hooks.js';

const LINK_USES = {
  instagram: 'Add it to your Instagram bio, story link stickers and highlight covers.',
  facebook: 'Use it as your Page button ("Book now" / "Contact us"), in posts and in the About section.',
  whatsapp: 'Send it from your WhatsApp Business auto-reply, catalogue and status.',
  website: 'Link your website’s “Order a cake” button to it.',
  'walk-in': 'Print it as a QR code at the counter so walk-ins can leave their details.',
  referral: 'Give it to happy customers to share with friends.',
};

function useCopy() {
  const { toast } = useApp();
  return async (text, what = 'Link') => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${what} copied`);
    } catch {
      toast('Copying is blocked in this browser. Select the text and copy it.', 'error');
    }
  };
}

function ChannelCards({ stats, metaConnected, enquiryOn }) {
  const cards = [
    { key: 'instagram', auto: metaConnected, detail: 'DMs and lead ads' },
    { key: 'facebook', auto: metaConnected, detail: 'Messenger and lead ads' },
    { key: 'whatsapp', auto: metaConnected, detail: 'Every new chat' },
    { key: 'website', auto: enquiryOn, detail: 'Enquiry form', autoLabel: 'Form live' },
  ];
  return (
    <div className="channel-grid">
      {cards.map((c) => {
        const s = stats[c.key] || {};
        return (
          <div key={c.key} className="channel-card">
            <div className="channel-card-head">
              <SourceIcon source={c.key} size={16} />
              <div>
                <strong>{SOURCES[c.key].label}</strong>
                <span>{c.detail}</span>
              </div>
              <span className={`status-dot ${c.auto ? 'on' : 'off'}`}>
                {c.auto ? c.autoLabel || 'Automatic' : 'Links only'}
              </span>
            </div>
            <div className="channel-card-stats">
              <div>
                <strong>{s.last30 ?? 0}</strong>
                <span>30 days</span>
              </div>
              <div>
                <strong>{s.won ?? 0}</strong>
                <span>won</span>
              </div>
              <div>
                <strong>{s.lastAt ? timeAgo(s.lastAt) : '-'}</strong>
                <span>latest</span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function EnquiryLinks({ copy }) {
  const { settings, setSettings, isAdmin, toast } = useApp();
  const [note, setNote] = useState(settings.enquiryNote || '');
  const [saving, setSaving] = useState(false);
  const base = `${window.location.origin}/enquiry`;

  const save = async (patch, message) => {
    setSaving(true);
    try {
      const { settings: saved } = await api.patch('/settings', patch);
      setSettings(saved);
      toast(message);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card
      title="Enquiry form links"
      subtitle="Works straight away, no Meta setup needed. Each link tags the lead with the channel you shared it on."
      action={
        <a className="btn btn-secondary btn-sm" href={`${base}?src=instagram`} target="_blank" rel="noreferrer">
          <Icon name="external" size={14} />
          <span>Preview form</span>
        </a>
      }
    >
      {isAdmin && (
        <div className="inline-settings">
          <Toggle
            checked={settings.enquiryEnabled !== false}
            onChange={(v) => save({ enquiryEnabled: v }, v ? 'Enquiry form is live' : 'Enquiry form paused')}
            label="Accept online enquiries"
          />
          <div className="inline-field">
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Short note shown on the form (optional)" />
            <Button variant="secondary" size="sm" busy={saving} onClick={() => save({ enquiryNote: note }, 'Form note saved')}>
              Save note
            </Button>
          </div>
        </div>
      )}
      <ul className="link-list">
        {['instagram', 'facebook', 'whatsapp', 'website', 'google', 'walk-in', 'referral'].map((key) => (
          <li key={key}>
            <SourceIcon source={key} size={14} />
            <div className="link-info">
              <strong>{SOURCES[key].label}</strong>
              <span>{LINK_USES[key]}</span>
            </div>
            <CopyField value={`${base}?src=${key}`} label={`${SOURCES[key].label} link`} onCopy={copy} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ClickToChat({ copy }) {
  const { settings, navigate } = useApp();
  const [text, setText] = useState(`Hi ${settings.bakeryName || 'Cake Magic'}! I'd like to order a cake.`);
  const digits = phoneDigits(settings.phone, settings.countryCode);
  const link = digits ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : '';

  return (
    <Card title="WhatsApp click-to-chat" subtitle="Opens a WhatsApp chat with your bakery, with the first message already typed.">
      {!digits ? (
        <div className="notice">
          <Icon name="alert" size={16} />
          <span>Add your bakery’s WhatsApp number in Settings first.</span>
          <Button variant="secondary" size="sm" onClick={() => navigate('settings')}>
            Open settings
          </Button>
        </div>
      ) : (
        <div className="stack">
          <Field label="Message the customer starts with">
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} />
          </Field>
          <CopyField value={link} label="WhatsApp link" onCopy={copy} />
          <p className="muted small">
            Put it on Instagram, your Facebook Page’s WhatsApp button, Google Business Profile and click-to-WhatsApp ads. Once Meta is connected
            below, each new chat becomes a lead by itself.
          </p>
        </div>
      )}
    </Card>
  );
}

function SecretField({ label, saved, placeholder, onSave, hint, multiline }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (next) => {
    setBusy(true);
    try {
      await onSave(next);
      setValue('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Field label={label} hint={hint} wide>
      <div className="secret-row">
        {multiline ? (
          <textarea rows={2} value={value} onChange={(e) => setValue(e.target.value)} placeholder={saved ? `Saved (${saved}). Paste a new one to replace it.` : placeholder} />
        ) : (
          <input
            type="password"
            autoComplete="off"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={saved ? `Saved (${saved}). Paste a new one to replace it.` : placeholder}
          />
        )}
        <Button variant="secondary" busy={busy} disabled={!value.trim()} onClick={() => save(value.trim())}>
          Save
        </Button>
        {saved && (
          <Button variant="ghost-danger" onClick={() => save('')}>
            Remove
          </Button>
        )}
      </div>
    </Field>
  );
}

function MetaConnection({ copy }) {
  const { settings, setSettings, toast, confirm } = useApp();
  const [test, setTest] = useState(null);
  const [testing, setTesting] = useState(false);
  const [version, setVersion] = useState(settings.graphVersion || 'v23.0');
  const webhook = `${window.location.origin}/api/meta/webhook`;
  const connected = Boolean(settings.metaAppSecret);

  const patch = async (body, message) => {
    try {
      const { settings: saved } = await api.patch('/settings', body);
      setSettings(saved);
      toast(message);
    } catch (err) {
      toast(err.message, 'error');
      throw err;
    }
  };

  const newToken = async () => {
    const ok = await confirm({
      title: 'Make a new verify token?',
      message: 'You will need to paste the new token into the Meta app’s webhook settings again.',
      confirmLabel: 'Make new token',
      danger: true,
    });
    if (!ok) return;
    const { settings: saved } = await api.post('/settings/verify-token');
    setSettings(saved);
    toast('New verify token ready');
  };

  const runTest = async () => {
    setTesting(true);
    setTest(null);
    try {
      const { page } = await api.post('/settings/meta-test');
      setTest({ ok: true, text: `Token works for the Page “${page.name}”.` });
    } catch (err) {
      setTest({ ok: false, text: err.message });
    } finally {
      setTesting(false);
    }
  };

  return (
    <Card
      title="Connect Meta: Instagram, Facebook and WhatsApp"
      subtitle="New Instagram DMs, Messenger chats, WhatsApp chats and lead-ad forms become leads within seconds."
      action={<span className={`status-dot ${connected ? 'on' : 'off'}`}>{connected ? 'Connected' : 'Not connected'}</span>}
    >
      {settings.metaLastEventAt && (
        <p className="last-event">
          <Icon name="bell" size={14} /> Last event {timeAgo(settings.metaLastEventAt)}: {settings.metaLastEventNote}
        </p>
      )}

      <div className="meta-layout">
        <div className="form-grid form-grid-1">
          <Field label="Callback URL" wide hint="Paste into Meta app → Webhooks → Callback URL.">
            <CopyField value={webhook} label="Callback URL" onCopy={copy} />
          </Field>
          <Field label="Verify token" wide hint="Paste into Meta app → Webhooks → Verify token.">
            <div className="secret-row">
              <CopyField value={settings.metaVerifyToken || ''} label="Verify token" onCopy={copy} />
              <Button variant="ghost" icon="refresh" onClick={newToken}>
                New
              </Button>
            </div>
          </Field>
          <SecretField
            label="App secret"
            saved={settings.metaAppSecret}
            placeholder="From Meta app → App settings → Basic"
            hint="Used to check that every event really comes from Meta. Required."
            onSave={(v) => patch({ metaAppSecret: v }, v ? 'App secret saved' : 'App secret removed')}
          />
          <SecretField
            label="Page access token"
            multiline
            saved={settings.metaPageToken}
            placeholder="Long-lived Page access token"
            hint="Lets the CRM read lead-form answers and customer names."
            onSave={(v) => patch({ metaPageToken: v }, v ? 'Page token saved' : 'Page token removed')}
          />
          <div className="field field-wide">
            <span className="field-label">Graph API version</span>
            <div className="secret-row">
              <input value={version} onChange={(e) => setVersion(e.target.value)} maxLength={8} className="narrow" />
              <Button variant="secondary" onClick={() => patch({ graphVersion: version }, 'Graph version saved').catch(() => {})}>
                Save
              </Button>
              <span className="spacer" />
              <Button variant="secondary" icon="check" busy={testing} disabled={!settings.metaPageToken} onClick={runTest}>
                Test page token
              </Button>
            </div>
            {test && <p className={`test-result ${test.ok ? 'ok' : 'bad'}`}>{test.text}</p>}
          </div>
        </div>

        <div className="setup-steps">
          <h4>How to connect</h4>
          <ol>
            <li>
              On <strong>developers.facebook.com</strong>, create a Business app and add the <em>Webhooks</em>, <em>Messenger</em>, <em>Instagram</em> and{' '}
              <em>WhatsApp</em> products you need.
            </li>
            <li>
              In <em>Webhooks</em>, enter the Callback URL and Verify token from this page, then subscribe to:
              <ul>
                <li>
                  <SourceIcon source="facebook" size={11} /> Page: <code>leadgen</code> and <code>messages</code>
                </li>
                <li>
                  <SourceIcon source="instagram" size={11} /> Instagram: <code>messages</code>
                </li>
                <li>
                  <SourceIcon source="whatsapp" size={11} /> WhatsApp Business Account: <code>messages</code>
                </li>
              </ul>
            </li>
            <li>Copy the App secret from App settings → Basic and save it here.</li>
            <li>
              Create a long-lived Page access token with <code>leads_retrieval</code>, <code>pages_messaging</code>,{' '}
              <code>pages_manage_metadata</code> and <code>instagram_manage_messages</code>, save it here and press Test.
            </li>
            <li>Subscribe your Facebook Page to the app, and link your Instagram professional account to that Page.</li>
          </ol>
          <p className="muted small">
            Meta only delivers to a public https address, and the app needs Meta’s approval (App Review) before it receives messages from customers outside
            your team.
          </p>
        </div>
      </div>
    </Card>
  );
}

function ApiAccess({ copy }) {
  const { settings, setSettings, toast, confirm } = useApp();
  const [show, setShow] = useState(false);
  const endpoint = `${window.location.origin}/api/capture/lead`;
  const key = settings.captureKey || '';
  const example = `curl -X POST ${endpoint} \\
  -H "Content-Type: application/json" \\
  -H "X-Capture-Key: ${show ? key : '<your key>'}" \\
  -d '{"source":"instagram","name":"Isha Gupta","phone":"+91 98xxx xxxxx","message":"1.5kg red velvet for Saturday"}'`;

  const rotate = async () => {
    const ok = await confirm({
      title: 'Make a new API key?',
      message: 'Anything still using the old key will stop sending leads until you give it the new one.',
      confirmLabel: 'Make new key',
      danger: true,
    });
    if (!ok) return;
    try {
      const { settings: saved } = await api.post('/settings/capture-key');
      setSettings(saved);
      setShow(true);
      toast('New API key ready');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <Card title="Other tools (API)" subtitle="For Zapier, Make, a chatbot or your website’s server. Keep the key private and use it only from a server.">
      <div className="secret-row">
        <code className="key-text">{show ? key : '•'.repeat(28)}</code>
        <Button variant="ghost" icon={show ? 'eyeOff' : 'eye'} onClick={() => setShow((v) => !v)}>
          {show ? 'Hide' : 'Show'}
        </Button>
        <Button variant="secondary" icon="copy" onClick={() => copy(key, 'API key')}>
          Copy key
        </Button>
        <Button variant="ghost-danger" icon="refresh" onClick={rotate}>
          New key
        </Button>
      </div>
      <p className="muted small api-sources">
        <code>source</code> is one of {SOURCE_KEYS.join(', ')}.
      </p>
      <pre className="code-block">{example}</pre>
    </Card>
  );
}

export default function LeadSources() {
  const { isAdmin, settings, version } = useApp();
  const copy = useCopy();
  const { data, error } = useData((signal) => api.get('/leads/channel-stats', { signal }), [version]);
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname);

  return (
    <div className="page sources-page">
      <PageHeader title="Lead sources" subtitle="Bring every Instagram, Facebook and WhatsApp enquiry into Leads, automatically." />

      {local && (
        <div className="notice notice-info">
          <Icon name="globe" size={16} />
          <span>
            You are running the CRM on this computer. Customers and Meta can reach these links once the CRM is online at your own web address
            (for example <strong>crm.yourbakery.com</strong>); the links on this page switch to that address by themselves.
          </span>
        </div>
      )}

      <ErrorNote error={error} />
      <ChannelCards stats={data?.stats || {}} metaConnected={Boolean(settings.metaAppSecret)} enquiryOn={settings.enquiryEnabled !== false} />

      <div className="sources-grid">
        <EnquiryLinks copy={copy} />
        <ClickToChat copy={copy} />
      </div>
      {isAdmin && <MetaConnection key={settings.updatedAt} copy={copy} />}
      {isAdmin && <ApiAccess copy={copy} />}
      {!isAdmin && <p className="muted small">An admin can connect Meta and manage the API key.</p>}
    </div>
  );
}
