import { useEffect, useRef, useState } from 'react';
import { LogoMark, Wordmark } from '../components/Brand.jsx';
import { Icon } from '../components/Icon.jsx';
import { SourceIcon } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { usePrefersReducedMotion } from '../lib/hooks.js';
import '../styles/auth.css';

// Point on the front edge of a cake tier (an ellipse seen from the front).
const front = (cx, rx, ry, x, y) => y + ry * Math.sqrt(Math.max(0, 1 - ((x - cx) / rx) ** 2));

function garland(cx, rx, ry, y, count, dip) {
  const step = (rx * 2) / count;
  let d = `M ${cx - rx} ${front(cx, rx, ry, cx - rx, y)}`;
  for (let i = 0; i < count; i += 1) {
    const x0 = cx - rx + i * step;
    const xm = x0 + step / 2;
    const x1 = x0 + step;
    d += ` Q ${xm} ${front(cx, rx, ry, xm, y) + dip} ${x1} ${front(cx, rx, ry, x1, y)}`;
  }
  return d;
}

function sparkle(x, y, s) {
  return `M ${x} ${y - s} L ${x + s * 0.22} ${y - s * 0.22} L ${x + s} ${y} L ${x + s * 0.22} ${y + s * 0.22} L ${x} ${y + s} L ${x - s * 0.22} ${y + s * 0.22} L ${x - s} ${y} L ${x - s * 0.22} ${y - s * 0.22} Z`;
}

// Gold line drawing of a three-tier cake that draws itself in.
function CakeLineArt() {
  const tiers = [
    { cx: 200, rx: 130, ry: 15, top: 244, bottom: 330 },
    { cx: 200, rx: 90, ry: 11, top: 178, bottom: 242 },
    { cx: 200, rx: 56, ry: 8, top: 124, bottom: 176 },
  ];
  let delay = 0;
  const next = (step = 0.12) => {
    delay += step;
    return { '--d': `${delay.toFixed(2)}s` };
  };
  const line = (d, extra = {}) => <path className="draw" pathLength="1" d={d} style={next()} {...extra} />;

  return (
    <svg className="cake-line-art" viewBox="0 0 400 420" aria-hidden="true">
      <defs>
        <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f6e2b8" />
          <stop offset="0.5" stopColor="#d9b47a" />
          <stop offset="1" stopColor="#a9803f" />
        </linearGradient>
        <radialGradient id="glow">
          <stop offset="0" stopColor="#f7d999" stopOpacity="0.55" />
          <stop offset="1" stopColor="#f7d999" stopOpacity="0" />
        </radialGradient>
      </defs>

      <g fill="none" stroke="url(#gold)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        {/* cake stand */}
        {line('M 40 340 A 160 16 0 0 1 360 340 A 160 16 0 0 1 40 340 Z')}
        {line('M 40 340 L 40 346 A 160 16 0 0 0 360 346 L 360 340')}
        {line('M 180 362 C 184 372 184 381 172 392 L 228 392 C 216 381 216 372 220 362')}
        {line('M 150 394 A 50 7 0 0 0 250 394 A 50 7 0 0 0 150 394 Z')}

        {tiers.map((t, i) => (
          <g key={i}>
            <path className="tier-fill" d={`M ${t.cx - t.rx} ${t.top} L ${t.cx - t.rx} ${t.bottom} A ${t.rx} ${t.ry} 0 0 0 ${t.cx + t.rx} ${t.bottom} L ${t.cx + t.rx} ${t.top} Z`} style={{ '--d': `${1.6 + i * 0.2}s` }} />
            {line(`M ${t.cx - t.rx} ${t.top} L ${t.cx - t.rx} ${t.bottom} A ${t.rx} ${t.ry} 0 0 0 ${t.cx + t.rx} ${t.bottom} L ${t.cx + t.rx} ${t.top}`)}
            {line(`M ${t.cx - t.rx} ${t.top} A ${t.rx} ${t.ry} 0 0 1 ${t.cx + t.rx} ${t.top} A ${t.rx} ${t.ry} 0 0 1 ${t.cx - t.rx} ${t.top} Z`)}
          </g>
        ))}

        {/* bottom tier: swags and a band */}
        {line(garland(200, 130, 15, 262, 8, 15))}
        {line('M 70 312 A 130 15 0 0 0 330 312')}
        {/* middle tier: ribbon drape */}
        {line('M 110 196 Q 200 238 290 196')}
        {line('M 110 206 Q 200 248 290 206')}
        {line('M 192 224 C 178 214 172 232 190 229 M 208 224 C 222 214 228 232 210 229')}
        {/* top tier: piped scallops */}
        {line(garland(200, 56, 8, 140, 6, 9))}
        {/* candle */}
        {line('M 196 122 L 196 86 L 204 86 L 204 122')}
        {line('M 196 98 L 204 94 M 196 110 L 204 106')}
      </g>

      {/* pearls along the middle tier */}
      <g className="pearls" fill="url(#gold)">
        {Array.from({ length: 15 }, (_, i) => {
          const x = 116 + i * 12;
          return <circle key={i} cx={x} cy={front(200, 90, 11, x, 242) - 1} r="2.3" style={{ '--d': `${1.9 + i * 0.03}s` }} />;
        })}
        {Array.from({ length: 9 }, (_, i) => {
          const x = 70 + (i * 260) / 8;
          return <circle key={`g${i}`} cx={x} cy={front(200, 130, 15, x, 262)} r="2.6" style={{ '--d': `${2.1 + i * 0.03}s` }} />;
        })}
      </g>

      {/* flame */}
      <circle className="flame-glow" cx="200" cy="72" r="22" fill="url(#glow)" />
      <path className="flame" d="M 200 58 C 207 67 207 76 200 82 C 193 76 193 67 200 58 Z" fill="url(#gold)" />

      {/* sparkles */}
      <g className="sparkles" fill="#e9c98f">
        <path d={sparkle(84, 132, 7)} style={{ '--d': '2.2s' }} />
        <path d={sparkle(322, 100, 9)} style={{ '--d': '2.4s' }} />
        <path d={sparkle(348, 214, 6)} style={{ '--d': '2.6s' }} />
        <path d={sparkle(52, 236, 5)} style={{ '--d': '2.8s' }} />
        <path d={sparkle(290, 150, 4)} style={{ '--d': '3s' }} />
      </g>
    </svg>
  );
}

export default function Login({ onEntered }) {
  const [form, setForm] = useState({ email: '', password: '' });
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [capsLock, setCapsLock] = useState(false);
  const [entering, setEntering] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    if (error) setError('');
  };

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    if (!form.email.trim() || !form.password) {
      setError('Enter your email and password.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { user } = await api.post('/auth/login', { email: form.email.trim(), password: form.password });
      setEntering(true);
      timer.current = setTimeout(() => onEntered(user), reducedMotion ? 150 : 820);
    } catch (err) {
      setBusy(false);
      setError(err.message);
    }
  }

  return (
    <div className={`auth ${entering ? 'is-entering' : ''}`}>
      <aside className="auth-visual">
        <div className="auth-visual-top">
          <Wordmark size={34} sub="Bakery CRM" />
        </div>
        <div className="auth-art">
          <CakeLineArt />
        </div>
        <div className="auth-copy">
          <h2>Where every celebration begins.</h2>
          <p>Enquiries, orders, kitchen and customers for your bakery, organised in one calm place.</p>
          <div className="auth-channels">
            <SourceIcon source="instagram" size={14} />
            <SourceIcon source="facebook" size={14} />
            <SourceIcon source="whatsapp" size={14} />
            <span>Leads from Instagram, Facebook and WhatsApp land here automatically.</span>
          </div>
        </div>
        <p className="auth-legal">© {new Date().getFullYear()} Cake Magic · Bakery CRM</p>
      </aside>

      <main className="auth-panel">
        <form className="auth-form" onSubmit={submit} noValidate>
          <div className="auth-mobile-brand">
            <LogoMark size={40} />
          </div>
          <h1>Sign in</h1>
          <p className="auth-lead">Welcome back. Sign in to your bakery workspace.</p>

          <label className="auth-field">
            <span>Email</span>
            <div className="auth-input">
              <Icon name="mail" size={17} />
              <input
                type="email"
                name="email"
                autoComplete="username"
                placeholder="you@cakemagic.in"
                value={form.email}
                onChange={set('email')}
                autoFocus
                required
              />
            </div>
          </label>

          <label className="auth-field">
            <span>Password</span>
            <div className="auth-input">
              <Icon name="lock" size={17} />
              <input
                type={showPw ? 'text' : 'password'}
                name="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={form.password}
                onChange={set('password')}
                onKeyUp={(e) => setCapsLock(Boolean(e.getModifierState?.('CapsLock')))}
                required
              />
              <button type="button" className="auth-peek" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}>
                <Icon name={showPw ? 'eyeOff' : 'eye'} size={17} />
              </button>
            </div>
            {capsLock && <small className="auth-caps">Caps Lock is on</small>}
          </label>

          {error && (
            <div className="auth-error" role="alert">
              <Icon name="alert" size={16} />
              <span>{error}</span>
            </div>
          )}

          <button type="submit" className="auth-submit" disabled={busy}>
            {busy ? <span className="spinner" aria-hidden="true" /> : null}
            <span>{entering ? 'Opening your workspace…' : busy ? 'Signing in…' : 'Sign in'}</span>
            {!busy && <Icon name="arrowRight" size={17} />}
          </button>

          <p className="auth-help">
            <Icon name="lock" size={13} /> Forgot your password? Ask your administrator to reset it.
          </p>
        </form>
      </main>
    </div>
  );
}
