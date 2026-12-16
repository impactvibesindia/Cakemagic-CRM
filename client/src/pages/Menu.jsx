import { useState } from 'react';
import { readableAccent } from '../components/Brand.jsx';
import { Icon } from '../components/Icon.jsx';
import { Button, EmptyState, PageHeader } from '../components/ui.jsx';
import ProductForm from '../features/products/ProductForm.jsx';
import { useApp } from '../lib/appContext.js';
import { PRICE_UNITS } from '../lib/constants.js';

export function priceText(p, money) {
  if (p.variants?.length) {
    const prices = p.variants.map((v) => v.price);
    const lo = Math.min(...prices);
    const hi = Math.max(...prices);
    return lo === hi ? `${money(lo)} · ${p.variants[0].label}` : `${money(lo)} – ${money(hi)}`;
  }
  return `${money(p.price)} ${PRICE_UNITS[p.unit] || ''}`;
}

export default function Menu() {
  const { products, reloadProducts, isAdmin, money, categoryName } = useApp();
  const [category, setCategory] = useState('');
  const [editing, setEditing] = useState(null);
  const used = [...new Set(products.map((p) => p.category))];
  const list = products.filter((p) => !category || p.category === category);

  return (
    <div className="page menu-page">
      <PageHeader title="Cake menu" subtitle="Items, flavours and prices your team picks from when taking orders.">
        {isAdmin && (
          <Button icon="plus" onClick={() => setEditing({})}>
            Add item
          </Button>
        )}
      </PageHeader>

      <div className="filter-chips">
        <button type="button" className={!category ? 'active' : ''} onClick={() => setCategory('')}>
          All <span>{products.length}</span>
        </button>
        {used.map((key) => (
          <button type="button" key={key} className={category === key ? 'active' : ''} onClick={() => setCategory(key)}>
            {categoryName(key)} <span>{products.filter((p) => p.category === key).length}</span>
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <div className="card">
          <EmptyState
            title="No menu items yet"
            text={isAdmin ? 'Add the cakes you sell so orders can be priced in one click.' : 'Ask an admin to add cakes to the menu.'}
            action={
              isAdmin && (
                <Button icon="plus" onClick={() => setEditing({})}>
                  Add item
                </Button>
              )
            }
          />
        </div>
      ) : (
        <div className="menu-grid">
          {list.map((p) => (
            <article
              key={p._id}
              className={`menu-card ${p.active ? '' : 'inactive'} ${isAdmin ? 'clickable' : ''}`}
              onClick={isAdmin ? () => setEditing(p) : undefined}
              onKeyDown={isAdmin ? (e) => e.key === 'Enter' && setEditing(p) : undefined}
              tabIndex={isAdmin ? 0 : undefined}
              role={isAdmin ? 'button' : undefined}
            >
              <div className="menu-media" style={{ '--tint': readableAccent(p.look?.drip) }}>
                {p.imageUrl ? (
                  <img src={p.imageUrl} alt={p.name} loading="lazy" referrerPolicy="no-referrer" />
                ) : (
                  <Icon name="cake" size={40} strokeWidth={1.4} />
                )}
                {!p.active && <span className="menu-hidden">Not available</span>}
              </div>
              <div className="menu-info">
                <span className="menu-cat">{categoryName(p.category)}{p.showOnWebsite === false ? ' · hidden on website' : ''}</span>
                <h3>{p.name}</h3>
                {p.description && <p>{p.description}</p>}
                {p.flavours?.length > 0 && <p className="menu-flavours">{p.flavours.join(' · ')}</p>}
                <footer>
                  <strong className="menu-price">
                    {p.variants?.length ? priceText(p, money) : money(p.price)}
                    {!p.variants?.length && <small> {PRICE_UNITS[p.unit]}</small>}
                  </strong>
                  {p.egglessOnly ? (
                    <span className="tag tag-success">100% eggless</span>
                  ) : p.egglessAvailable ? (
                    <span className="tag tag-success">Eggless{p.egglessExtra ? ` +${money(p.egglessExtra)}` : ''}</span>
                  ) : (
                    <span className="tag">Contains egg</span>
                  )}
                </footer>
              </div>
            </article>
          ))}
        </div>
      )}

      {editing && (
        <ProductForm
          product={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reloadProducts();
          }}
        />
      )}
    </div>
  );
}
