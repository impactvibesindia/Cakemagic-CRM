import { useEffect, useState } from 'react';
import { LogoMark } from '../components/Brand.jsx';
import { Icon } from '../components/Icon.jsx';
import { Field, Toggle } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { OCCASIONS, SOURCE_KEYS } from '../lib/constants.js';
import { whatsappLink } from '../lib/format.js';
import '../styles/enquiry.css';

// Public page customers open from the bakery's Instagram bio, Facebook page, WhatsApp or website.
// ?src=instagram (etc.) tags the lead with the channel the link was shared on.
const params = new URLSearchParams(window.location.search);
const SRC = SOURCE_KEYS.includes(params.get('src')) ? params.get('src') : 'website';

const EMPTY = {
  name: '',
  phone: '',
  email: '',
  occasion: 'birthday',
  eventDate: '',
  flavour: '',
  weightKg: '',
  budget: '',
  eggless: false,
  message: '',
  company: '',
};

export default function Enquiry() {
  const [bakery, setBakery] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  useEffect(() => {
    api
      .get('/public/bakery')
      .then(({ bakery: b }) => {
        setBakery(b);
        document.title = `Order a cake · ${b.name}`;
      })
      .catch(() => setBakery({ name: 'Cake Magic', enquiryEnabled: true }));
  }, []);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e?.target ? e.target.value : e }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api.post('/public/enquiry', { ...form, src: SRC });
      setSent(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const name = bakery?.name || 'Cake Magic';
  const wa = bakery?.phone ? whatsappLink(bakery.phone, bakery.countryCode || '91',`Hi ${name}! I just sent a cake enquiry.`) : null;

  return (
    <div className="enquiry">
      <header className="enquiry-top">
        <div className="enquiry-brand">
          <LogoMark size={36} />
          <span>{name}</span>
        </div>
        {bakery?.phone && (
          <a className="enquiry-call" href={`tel:${bakery.phone.replace(/[^\d+]/g, '')}`}>
            <Icon name="phone" size={15} /> {bakery.phone}
          </a>
        )}
      </header>

      <main className="enquiry-main">
        <section className="enquiry-intro">
          <span className="enquiry-kicker">Custom cakes</span>
          <h1>Tell us about your celebration</h1>
          <p>
            {bakery?.enquiryNote ||
              'Share a few details and our team will get back to you with designs, flavours and a price, usually within a few hours.'}
          </p>
          <ul>
            <li>
              <Icon name="check" size={16} /> Birthdays, weddings, anniversaries and corporate events
            </li>
            <li>
              <Icon name="check" size={16} /> Eggless options and custom designs
            </li>
            <li>
              <Icon name="check" size={16} /> Pickup or home delivery
            </li>
          </ul>
        </section>

        <section className="enquiry-card">
          {bakery && bakery.enquiryEnabled === false ? (
            <div className="enquiry-done">
              <h2>Online enquiries are paused</h2>
              <p>Please call or WhatsApp us and we will be happy to help.</p>
            </div>
          ) : sent ? (
            <div className="enquiry-done">
              <span className="enquiry-done-icon">
                <Icon name="check" size={26} />
              </span>
              <h2>Thank you, {form.name.split(' ')[0]}!</h2>
              <p>We have your enquiry and will contact you on {form.phone} shortly.</p>
              {wa && (
                <a className="enquiry-btn enquiry-btn-wa" href={wa} target="_blank" rel="noreferrer">
                  <Icon name="whatsapp" size={17} /> Chat with us on WhatsApp
                </a>
              )}
            </div>
          ) : (
            <form className="enquiry-form" onSubmit={submit}>
              <h2>Your details</h2>
              <div className="enquiry-grid">
                <Field label="Your name" required>
                  <input value={form.name} onChange={set('name')} required maxLength={120} autoComplete="name" />
                </Field>
                <Field label="Phone / WhatsApp" required>
                  <input value={form.phone} onChange={set('phone')} required inputMode="tel" autoComplete="tel" maxLength={30} />
                </Field>
                <Field label="Email" wide>
                  <input type="email" value={form.email} onChange={set('email')} autoComplete="email" maxLength={160} />
                </Field>
              </div>

              <h2>Your cake</h2>
              <div className="enquiry-grid">
                <Field label="Occasion">
                  <select value={form.occasion} onChange={set('occasion')}>
                    {Object.entries(OCCASIONS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Date needed">
                  <input type="date" value={form.eventDate} onChange={set('eventDate')} />
                </Field>
                <Field label="Flavour">
                  <input value={form.flavour} onChange={set('flavour')} placeholder="e.g. Chocolate truffle" maxLength={60} />
                </Field>
                <Field label="Size (kg)">
                  <input type="number" min="0.5" step="0.5" value={form.weightKg} onChange={set('weightKg')} />
                </Field>
                <Field label="Budget">
                  <input type="number" min="0" step="100" value={form.budget} onChange={set('budget')} />
                </Field>
                <div className="field enquiry-toggle">
                  <Toggle checked={form.eggless} onChange={set('eggless')} label="Eggless" />
                </div>
                <Field label="Design ideas or message" wide>
                  <textarea rows={4} value={form.message} onChange={set('message')} maxLength={2000} placeholder="Theme, colours, text on the cake, reference pictures…" />
                </Field>
              </div>

              <label className="enquiry-trap" aria-hidden="true">
                Company
                <input tabIndex={-1} autoComplete="off" value={form.company} onChange={set('company')} />
              </label>

              {error && (
                <p className="enquiry-error" role="alert">
                  <Icon name="alert" size={15} /> {error}
                </p>
              )}
              <button type="submit" className="enquiry-btn" disabled={busy}>
                {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="arrowRight" size={17} />}
                <span>{busy ? 'Sending…' : 'Send enquiry'}</span>
              </button>
              <p className="enquiry-fine">We only use your details to reply to this enquiry.</p>
            </form>
          )}
        </section>
      </main>

      <footer className="enquiry-foot">
        {name}
        {bakery?.address ? ` · ${bakery.address}` : ''}
      </footer>
    </div>
  );
}
