import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { LEAD_STATUS, ORDER_STATUS, orderStepLabel, PAYMENT_STATUS, SOURCES } from '../lib/constants.js';
import { initials } from '../lib/format.js';
import { Icon } from './Icon.jsx';

export const SOURCE_ICONS = {
  instagram: 'instagram',
  facebook: 'facebook',
  whatsapp: 'whatsapp',
  website: 'globe',
  'walk-in': 'store',
  phone: 'phone',
  ivr: 'phone',
  google: 'search',
  referral: 'heart',
  other: 'sparkles',
};

// Source logo on its brand colour.
export function SourceIcon({ source, size = 16 }) {
  const info = SOURCES[source];
  const box = Math.round(size * 1.75);
  return (
    <span
      className="source-icon"
      style={{ background: info?.gradient || '#78716c', width: box, height: box, borderRadius: Math.round(box * 0.28) }}
      title={info?.label}
    >
      <Icon name={SOURCE_ICONS[source] || 'sparkles'} size={size} strokeWidth={2} />
    </span>
  );
}

export function SourceBadge({ source, compact = false }) {
  const info = SOURCES[source] || { label: 'Direct', color: '#78716c' };
  return (
    <span className="source-badge" title={info.label}>
      <Icon name={SOURCE_ICONS[source] || 'sparkles'} size={13} strokeWidth={2.1} className="source-badge-icon" style={{ color: info.color }} />
      {!compact && <span>{info.label}</span>}
    </span>
  );
}

export function Pill({ color = '#78716c', children }) {
  return (
    <span className="pill" style={{ '--pill': color }}>
      <i aria-hidden="true" />
      {children}
    </span>
  );
}

export function LeadStatusPill({ status }) {
  const info = LEAD_STATUS[status];
  return <Pill color={info?.color}>{info?.label || status}</Pill>;
}

export function OrderStatusPill({ status, fulfilment }) {
  const info = ORDER_STATUS[status];
  return <Pill color={info?.color}>{orderStepLabel({ fulfilment }, status)}</Pill>;
}

export function PaymentPill({ status }) {
  const info = PAYMENT_STATUS[status] || PAYMENT_STATUS.unpaid;
  return <Pill color={info.color}>{info.label}</Pill>;
}

const AVATAR_COLOURS = ['#8a1c3f', '#1d4ed8', '#0f766e', '#7c3aed', '#b45309', '#be185d', '#0e7490'];

export function Avatar({ name, size = 32 }) {
  const colour = AVATAR_COLOURS[(name || '').length % AVATAR_COLOURS.length];
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: Math.max(10, size * 0.38), '--av': colour }}>
      {initials(name)}
    </span>
  );
}

// Variants: primary, secondary, ghost, danger, ghost-danger.
const VARIANT_ALIAS = { soft: 'secondary', wa: 'secondary', glass: 'secondary' };

export function Button({ variant = 'primary', icon, children, className = '', busy = false, size, ...rest }) {
  const v = VARIANT_ALIAS[variant] || variant;
  return (
    <button
      type="button"
      className={`btn btn-${v} ${size ? `btn-${size}` : ''} ${className}`}
      disabled={busy || rest.disabled}
      {...rest}
    >
      {busy ? <span className="spinner" aria-hidden="true" /> : icon && <Icon name={icon} size={16} />}
      {children && <span>{children}</span>}
    </button>
  );
}

export function IconButton({ icon, label, className = '', ...rest }) {
  return (
    <button type="button" className={`icon-btn ${className}`} aria-label={label} title={label} {...rest}>
      <Icon name={icon} size={17} />
    </button>
  );
}

export function LinkButton({ href, icon, children, variant = 'secondary', className = '', iconColor }) {
  if (!href) return null;
  const v = VARIANT_ALIAS[variant] || variant;
  const external = /^https?:/.test(href);
  return (
    <a
      className={`btn btn-${v} ${className}`}
      href={href}
      target={external ? '_blank' : undefined}
      rel={external ? 'noreferrer' : undefined}
    >
      {icon && (
        <span style={iconColor ? { color: iconColor, display: 'inline-flex' } : undefined}>
          <Icon name={icon} size={16} />
        </span>
      )}
      <span>{children}</span>
    </a>
  );
}

function useEscape(onClose, active = true) {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') ref.current?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);
}

// Modals and drawers render on <body>: pages animate in with a transform, which would
// otherwise pin "position: fixed" overlays to the page instead of the window.
export function Modal({ title, subtitle, onClose, children, footer, size = 'md' }) {
  useEscape(onClose);
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <IconButton icon="x" label="Close" onClick={onClose} />
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>,
    document.body
  );
}

export function Drawer({ onClose, children, wide = false }) {
  useEscape(onClose);
  return createPortal(
    <div className="overlay overlay-drawer" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <aside className={`drawer ${wide ? 'drawer-wide' : ''}`} role="dialog" aria-modal="true">
        <IconButton icon="x" label="Close" onClick={onClose} className="drawer-close" />
        {children}
      </aside>
    </div>,
    document.body
  );
}

export function Field({ label, hint, children, wide = false, required = false }) {
  return (
    <label className={`field ${wide ? 'field-wide' : ''}`}>
      <span className="field-label">
        {label}
        {required && <em aria-hidden="true"> *</em>}
      </span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Toggle({ checked, onChange, label, icon }) {
  return (
    <label className={`toggle ${checked ? 'on' : ''}`}>
      <input type="checkbox" checked={Boolean(checked)} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden="true">
        <span className="toggle-thumb" />
      </span>
      {icon && <Icon name={icon} size={15} />}
      <span>{label}</span>
    </label>
  );
}

export function Segmented({ value, onChange, options }) {
  return (
    <div className="segmented" role="tablist">
      {options.map((option) => (
        <button
          type="button"
          key={option.value}
          role="tab"
          aria-selected={value === option.value}
          className={value === option.value ? 'active' : ''}
          onClick={() => onChange(option.value)}
        >
          {option.icon && <Icon name={option.icon} size={15} />}
          <span>{option.label}</span>
        </button>
      ))}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder = 'Search' }) {
  return (
    <label className="search-box">
      <Icon name="search" size={16} />
      <input type="search" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function EmptyState({ title, text, action, icon = 'cake' }) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon name={icon} size={22} />
      </span>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function Loading({ text = 'Loading…' }) {
  return (
    <div className="loading" role="status">
      <span className="spinner dark" aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}

export function ErrorNote({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="error-note" role="alert">
      <Icon name="alert" size={16} />
      <span>{error.message || String(error)}</span>
      {onRetry && (
        <button type="button" className="link" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Card({ title, subtitle, action, children, className = '', padded = true }) {
  return (
    <section className={`card ${padded ? '' : 'card-flush'} ${className}`}>
      {(title || action) && (
        <header className="card-head">
          <div>
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children && <div className="page-actions">{children}</div>}
    </div>
  );
}

export function CopyField({ value, label, onCopy, mono = true }) {
  return (
    <div className="copy-field">
      <code className={mono ? '' : 'plain'} title={value}>
        {value}
      </code>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => onCopy(value, label)}>
        <Icon name="copy" size={14} />
        <span>Copy</span>
      </button>
    </div>
  );
}
