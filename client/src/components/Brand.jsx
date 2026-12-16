import { flavourLook } from '../lib/flavours.js';
import { Icon } from './Icon.jsx';

export function LogoMark({ size = 32 }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="logo-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a3264d" />
          <stop offset="1" stopColor="#6d1532" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#logo-bg)" />
      <path
        d="M16 46h32M19 46V36a3 3 0 0 1 3-3h20a3 3 0 0 1 3 3v10M23 33v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6M32 25v-6"
        fill="none"
        stroke="#fff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M32 12c1.7 1.7 1.7 3.6 0 4.9-1.7-1.3-1.7-3.2 0-4.9z" fill="#e9c98f" />
    </svg>
  );
}

export function Wordmark({ name = 'Cake Magic', size = 32, sub = 'CRM' }) {
  return (
    <span className="wordmark">
      <LogoMark size={size} />
      <span className="wordmark-text">
        <strong>{name}</strong>
        {sub && <small>{sub}</small>}
      </span>
    </span>
  );
}

// Very pale colours disappear on a light tile, so they fall back to the brand colour.
export function readableAccent(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return '#8a1c3f';
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.72 ? '#8a1c3f' : hex;
}

// Small picture for a cake: the menu photo when there is one, otherwise a tinted tile.
export function Thumb({ product, flavour, name, size = 40, className = '' }) {
  if (product?.imageUrl) {
    return (
      <img
        className={`thumb ${className}`}
        src={product.imageUrl}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        referrerPolicy="no-referrer"
        style={{ width: size, height: size }}
      />
    );
  }
  const colour = readableAccent(product?.look?.drip || flavourLook(flavour || name).drip);
  return (
    <span
      className={`thumb thumb-tile ${className}`}
      style={{ width: size, height: size, '--tint': colour }}
      aria-hidden="true"
    >
      <Icon name="cake" size={Math.round(size * 0.5)} strokeWidth={1.7} />
    </span>
  );
}

// Thumb for an order or an order line, using the menu item when it is known.
export function OrderThumb({ order, item, products = [], size = 40 }) {
  const line = item || order?.items?.[0];
  const productId = line?.product?._id || line?.product;
  const product = productId ? products.find((p) => p._id === String(productId)) : null;
  return <Thumb product={product} flavour={line?.flavour} name={line?.name} size={size} />;
}
