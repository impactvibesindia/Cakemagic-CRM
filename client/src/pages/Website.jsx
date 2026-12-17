import { useEffect, useMemo, useState } from 'react';
import { Thumb } from '../components/Brand.jsx';
import { Icon } from '../components/Icon.jsx';
import {
  Button,
  Card,
  EmptyState,
  ErrorNote,
  Field,
  IconButton,
  Loading,
  Modal,
  PageHeader,
  Pill,
  SearchBox,
  Segmented,
  Toggle,
} from '../components/ui.jsx';
import CakeOptions from '../features/products/CakeOptions.jsx';
import ProductForm from '../features/products/ProductForm.jsx';
import { api } from '../lib/api.js';
import { useApp } from '../lib/appContext.js';
import { useLocalChoice } from '../lib/hooks.js';
import { formatDate } from '../lib/format.js';
import { OFFER_KINDS, PRICE_UNITS } from '../lib/constants.js';
import { priceText } from './Menu.jsx';

const TABS = [
  { value: 'products', label: 'Products', icon: 'cake' },
  { value: 'types', label: 'Product types', icon: 'layers' },
  { value: 'options', label: 'Cake options', icon: 'list' },
  { value: 'offers', label: 'Offers', icon: 'tag' },
  { value: 'store', label: 'Storefront', icon: 'store' },
  { value: 'accounts', label: 'Customer logins', icon: 'users' },
];

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

function InlinePrice({ product, onSaved }) {
  const { money, toast } = useApp();
  const [value, setValue] = useState(null);
  const [busy, setBusy] = useState(false);

  if (product.variants?.length) return <span className="nowrap">{priceText(product, money)}</span>;

  async function save() {
    const next = Number(value);
    setValue(null);
    if (value === null || value === '' || !Number.isFinite(next) || next === product.price) return;
    setBusy(true);
    try {
      const { product: saved } = await api.patch(`/products/${product._id}`, { price: next });
      toast(`${saved.name} is now ${money(saved.price)}`);
      onSaved();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  if (value !== null) {
    return (
      <input
        className="inline-price"
        type="number"
        min="0"
        autoFocus
        value={value}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') setValue(null);
        }}
        aria-label={`Price of ${product.name}`}
      />
    );
  }
  return (
    <button
      type="button"
      className="inline-price-btn"
      disabled={busy}
      title="Click to change the price"
      onClick={(e) => {
        e.stopPropagation();
        setValue(String(product.price));
      }}
    >
      {money(product.price)} <small>{PRICE_UNITS[product.unit]}</small>
      <Icon name="edit" size={13} />
    </button>
  );
}

function RowToggle({ product, field, label, onSaved }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  return (
    <span onClick={(e) => e.stopPropagation()} className={busy ? 'is-busy' : ''}>
      <Toggle
        checked={product[field] ?? (field === 'showOnWebsite')}
        label={label}
        onChange={async (v) => {
          setBusy(true);
          try {
            await api.patch(`/products/${product._id}`, { [field]: v });
            onSaved();
          } catch (err) {
            toast(err.message, 'error');
          } finally {
            setBusy(false);
          }
        }}
      />
    </span>
  );
}

function ProductsTab() {
  const { products, reloadProducts, categories, categoryName, reloadCategories } = useApp();
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [show, setShow] = useState('all');
  const [editing, setEditing] = useState(null);

  const list = useMemo(() => {
    const text = q.trim().toLowerCase();
    return products
      .filter((p) => !type || p.category === type)
      .filter((p) => show === 'all' || (show === 'live' ? p.active && p.showOnWebsite !== false : !p.active || p.showOnWebsite === false))
      .filter((p) => !text || [p.name, p.description, ...(p.tags || []), ...(p.flavours || [])].join(' ').toLowerCase().includes(text))
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || a.name.localeCompare(b.name));
  }, [products, type, q, show]);

  const live = products.filter((p) => p.active && p.showOnWebsite !== false).length;
  const saved = () => {
    reloadProducts();
    reloadCategories();
  };

  return (
    <>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search cakes, tags, flavours" />
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Product type">
          <option value="">All types</option>
          {categories.map((c) => (
            <option key={c.key} value={c.key}>
              {c.name}
            </option>
          ))}
        </select>
        <Segmented
          value={show}
          onChange={setShow}
          options={[
            { value: 'all', label: `All ${products.length}` },
            { value: 'live', label: `On website ${live}` },
            { value: 'hidden', label: `Hidden ${products.length - live}` },
          ]}
        />
        <span className="spacer" />
        <Button icon="plus" onClick={() => setEditing({ category: type || categories[0]?.key })}>
          Add product
        </Button>
      </div>

      {list.length === 0 ? (
        <div className="card">
          <EmptyState title="No products here" text="Add a cake, or clear the search and filters." />
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table web-products">
            <thead>
              <tr>
                <th>Product</th>
                <th>Type</th>
                <th>Price</th>
                <th>Available</th>
                <th>On website</th>
                <th>Bestseller</th>
                <th aria-label="Edit" />
              </tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p._id} onClick={() => setEditing(p)} className={p.active && p.showOnWebsite !== false ? '' : 'row-dim'}>
                  <td>
                    <div className="cell-product">
                      <Thumb product={p} name={p.name} size={44} />
                      <div>
                        <strong>{p.name}</strong>
                        <span>
                          {p.variants?.length ? `${p.variants.length} sizes` : PRICE_UNITS[p.unit]}
                          {p.egglessOnly ? ' · 100% eggless' : p.egglessAvailable ? ' · eggless option' : ''}
                          {p.tags?.length ? ` · ${p.tags.slice(0, 2).join(', ')}` : ''}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td>{categoryName(p.category)}</td>
                  <td>
                    <InlinePrice product={p} onSaved={saved} />
                    {p.mrp > p.price && <s className="muted small"> {p.mrp}</s>}
                  </td>
                  <td>
                    <RowToggle product={p} field="active" label="" onSaved={saved} />
                  </td>
                  <td>
                    <RowToggle product={p} field="showOnWebsite" label="" onSaved={saved} />
                  </td>
                  <td>
                    <RowToggle product={p} field="bestseller" label="" onSaved={saved} />
                  </td>
                  <td className="num">
                    <IconButton icon="edit" label={`Edit ${p.name}`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">Click a price to change it. Click a row to edit sizes, photo, eggless options and more.</p>

      {editing && (
        <ProductForm
          product={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            saved();
          }}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Product types
// ---------------------------------------------------------------------------

function TypeForm({ category, onClose, onSaved }) {
  const { toast } = useApp();
  const editing = Boolean(category._id);
  const [form, setForm] = useState({
    name: category.name || '',
    description: category.description || '',
    imageUrl: category.imageUrl || '',
    sortOrder: category.sortOrder ?? '',
    showOnWebsite: category.showOnWebsite ?? true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { ...form, sortOrder: form.sortOrder === '' ? undefined : form.sortOrder };
      const { category: saved } = editing ? await api.patch(`/categories/${category._id}`, body) : await api.post('/categories', body);
      toast(editing ? `${saved.name} updated` : `${saved.name} added`);
      onSaved();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={editing ? `Edit ${category.name}` : 'Add a product type'}
      subtitle="Types group your cakes on the website, like Birthday cakes or Cupcakes."
      onClose={onClose}
      footer={
        <>
          <span className="spacer" />
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="type-form" busy={busy}>
            {editing ? 'Save' : 'Add type'}
          </Button>
        </>
      }
    >
      <form id="type-form" className="form" onSubmit={submit}>
        <div className="product-form-top">
          <Thumb product={{ imageUrl: /^https?:\/\//.test(form.imageUrl) ? form.imageUrl : '' }} name={form.name} size={80} className="thumb-lg" />
          <div className="form-grid">
            <Field label="Name" required wide>
              <input value={form.name} onChange={set('name')} required maxLength={60} placeholder="Birthday Cakes" />
            </Field>
            <Field label="Position" hint="Lower numbers show first">
              <input type="number" step="1" value={form.sortOrder} onChange={set('sortOrder')} />
            </Field>
          </div>
        </div>
        <Field label="Short line" hint="Shown under the name on the website">
          <input value={form.description} onChange={set('description')} maxLength={200} placeholder="Timeless flavours, baked fresh" />
        </Field>
        <Field label="Photo link" hint="Round picture in the type row at the top of the website">
          <input type="url" value={form.imageUrl} onChange={set('imageUrl')} placeholder="https://" maxLength={1000} />
        </Field>
        <Toggle checked={form.showOnWebsite} onChange={(v) => setForm((f) => ({ ...f, showOnWebsite: v }))} label="Show on website" />
        <ErrorNote error={error} />
      </form>
    </Modal>
  );
}

function DeleteType({ category, onClose, onDone }) {
  const { categories, toast } = useApp();
  const others = categories.filter((c) => c.key !== category.key);
  const [moveTo, setMoveTo] = useState(others[0]?.key || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function remove() {
    setBusy(true);
    try {
      const { moved } = await api.del(`/categories/${category._id}`, category.productCount ? { moveTo } : undefined);
      toast(moved ? `${category.name} removed. ${moved} item${moved === 1 ? '' : 's'} moved.` : `${category.name} removed`);
      onDone();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Remove ${category.name}?`}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Keep it
          </Button>
          <Button variant="danger" busy={busy} onClick={remove} disabled={category.productCount > 0 && !moveTo}>
            Remove type
          </Button>
        </>
      }
    >
      <div className="form">
        {category.productCount > 0 ? (
          <Field label={`Move its ${category.productCount} item${category.productCount === 1 ? '' : 's'} to`}>
            <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
              {others.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <p className="confirm-text">No menu items use this type.</p>
        )}
        <ErrorNote error={error} />
      </div>
    </Modal>
  );
}

function TypesTab() {
  const { categories, reloadCategories, reloadProducts, toast } = useApp();
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const done = () => {
    setEditing(null);
    setDeleting(null);
    reloadCategories();
    reloadProducts();
  };

  // Swap two neighbours. Equal positions are spread out first so the order really changes.
  async function swap(a, b) {
    const x = categories[a];
    const y = categories[b];
    const xs = x.sortOrder ?? a * 10;
    let ys = y.sortOrder ?? b * 10;
    if (xs === ys) ys = xs + (b > a ? 1 : -1);
    try {
      await Promise.all([api.patch(`/categories/${x._id}`, { sortOrder: ys }), api.patch(`/categories/${y._id}`, { sortOrder: xs })]);
      reloadCategories();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function quick(c, patch) {
    try {
      await api.patch(`/categories/${c._id}`, patch);
      reloadCategories();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  return (
    <>
      <div className="toolbar">
        <p className="muted">Each product belongs to one type. Types with no visible products are left off the website.</p>
        <span className="spacer" />
        <Button icon="plus" onClick={() => setEditing({})}>
          Add type
        </Button>
      </div>
      {categories.length === 0 ? (
        <div className="card">
          <EmptyState title="No product types yet" text="Add types like Birthday Cakes, Cupcakes or Desserts." />
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Type</th>
                <th className="num">Products</th>
                <th className="num">Position</th>
                <th>On website</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {categories.map((c, i) => (
                <tr key={c._id} onClick={() => setEditing(c)} className={c.showOnWebsite ? '' : 'row-dim'}>
                  <td>
                    <div className="cell-product">
                      <Thumb product={c} name={c.name} size={40} className="thumb-round" />
                      <div>
                        <strong>{c.name}</strong>
                        <span>{c.description || c.key}</span>
                      </div>
                    </div>
                  </td>
                  <td className="num">{c.productCount}</td>
                  <td className="num" onClick={(e) => e.stopPropagation()}>
                    <span className="order-btns">
                      <IconButton icon="chevronDown" label="Move up" className="small flip" disabled={i === 0} onClick={() => swap(i, i - 1)} />
                      <IconButton icon="chevronDown" label="Move down" className="small" disabled={i === categories.length - 1} onClick={() => swap(i, i + 1)} />
                    </span>
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <Toggle checked={c.showOnWebsite} onChange={(v) => quick(c, { showOnWebsite: v })} label="" />
                  </td>
                  <td className="num" onClick={(e) => e.stopPropagation()}>
                    <IconButton icon="edit" label={`Edit ${c.name}`} onClick={() => setEditing(c)} />
                    <IconButton icon="trash" label={`Remove ${c.name}`} className="danger" onClick={() => setDeleting(c)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <TypeForm category={editing} onClose={() => setEditing(null)} onSaved={done} />}
      {deleting && <DeleteType category={deleting} onClose={() => setDeleting(null)} onDone={done} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Offers
// ---------------------------------------------------------------------------

const dateInput = (d) => {
  if (!d) return '';
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

function offerState(o) {
  const now = new Date();
  if (!o.active) return { label: 'Off', color: '#78716c' };
  if (o.startsAt && new Date(o.startsAt) > now) return { label: 'Scheduled', color: '#2563eb' };
  if (o.endsAt && new Date(o.endsAt) < now) return { label: 'Ended', color: '#78716c' };
  if (o.usageLimit && o.usedCount >= o.usageLimit) return { label: 'Used up', color: '#b45309' };
  return { label: 'Live', color: '#15803d' };
}

function offerValue(o, money) {
  if (o.kind === 'percent') return `${o.value}% off${o.maxDiscount ? ` up to ${money(o.maxDiscount)}` : ''}`;
  if (o.kind === 'flat') return `${money(o.value)} off`;
  return 'Free delivery';
}

const OFFER_COLOURS = ['#e23744', '#2563eb', '#16a34a', '#7c3aed', '#c2410c', '#0e7490', '#be185d', '#3f2a24'];

function OfferForm({ offer, onClose, onSaved }) {
  const { toast, confirm, money } = useApp();
  const editing = Boolean(offer._id);
  const [form, setForm] = useState({
    code: offer.code || '',
    title: offer.title || '',
    description: offer.description || '',
    kind: offer.kind || 'percent',
    value: offer.value ?? '',
    maxDiscount: offer.maxDiscount ?? '',
    minOrder: offer.minOrder || '',
    startsAt: dateInput(offer.startsAt),
    endsAt: dateInput(offer.endsAt),
    usageLimit: offer.usageLimit ?? '',
    active: offer.active ?? true,
    showOnWebsite: offer.showOnWebsite ?? true,
    colour: offer.colour || '#e23744',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e?.target ? e.target.value : e }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = {
      ...form,
      // Dates are whole days: from the start of the first to the end of the last.
      startsAt: form.startsAt ? new Date(`${form.startsAt}T00:00:00`).toISOString() : null,
      endsAt: form.endsAt ? new Date(`${form.endsAt}T23:59:59`).toISOString() : null,
      value: form.kind === 'free-delivery' ? 0 : form.value,
      maxDiscount: form.kind === 'percent' ? form.maxDiscount : null,
    };
    try {
      const { offer: saved } = editing ? await api.patch(`/offers/${offer._id}`, body) : await api.post('/offers', body);
      toast(editing ? `${saved.code} updated` : `${saved.code} created`);
      onSaved();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  async function remove() {
    const ok = await confirm({ title: `Delete ${offer.code}?`, message: 'Customers can no longer use this code. Orders that used it keep their discount.', confirmLabel: 'Delete offer', danger: true });
    if (!ok) return;
    try {
      await api.del(`/offers/${offer._id}`);
      toast('Offer deleted');
      onSaved();
    } catch (err) {
      setError(err);
    }
  }

  const sample = { ...form, value: Number(form.value) || 0, maxDiscount: Number(form.maxDiscount) || 0 };

  return (
    <Modal
      title={editing ? `Edit ${offer.code}` : 'Create an offer'}
      subtitle="Customers type the code at checkout on the website."
      size="lg"
      onClose={onClose}
      footer={
        <>
          {editing && (
            <Button variant="ghost-danger" icon="trash" onClick={remove}>
              Delete
            </Button>
          )}
          <span className="spacer" />
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="offer-form" busy={busy}>
            {editing ? 'Save offer' : 'Create offer'}
          </Button>
        </>
      }
    >
      <form id="offer-form" className="form" onSubmit={submit}>
        <div className="coupon-preview" style={{ '--c': form.colour }}>
          <Icon name="percent" size={22} />
          <div>
            <strong>{form.title || 'Offer headline'}</strong>
            <span>
              {offerValue(sample, money)}
              {Number(form.minOrder) ? ` · on orders above ${money(form.minOrder)}` : ''} · use <b>{form.code || 'CODE'}</b>
            </span>
          </div>
        </div>
        <div className="form-grid">
          <Field label="Coupon code" required hint="3-20 letters or numbers">
            <input value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') }))} required maxLength={20} placeholder="CAKE20" />
          </Field>
          <Field label="Headline" required>
            <input value={form.title} onChange={set('title')} required maxLength={80} placeholder="20% off on all cakes" />
          </Field>
          <Field label="Details (optional)" wide>
            <input value={form.description} onChange={set('description')} maxLength={200} placeholder="Valid on online orders only" />
          </Field>
          <Field label="Offer type" wide>
            <Segmented value={form.kind} onChange={set('kind')} options={Object.entries(OFFER_KINDS).map(([value, k]) => ({ value, label: k.label }))} />
          </Field>
          {form.kind !== 'free-delivery' && (
            <Field label={form.kind === 'percent' ? 'Percent off' : 'Amount off'} required>
              <input type="number" min="1" max={form.kind === 'percent' ? 100 : undefined} value={form.value} onChange={set('value')} required />
            </Field>
          )}
          {form.kind === 'percent' && (
            <Field label="Maximum discount" hint="Leave empty for no cap">
              <input type="number" min="0" value={form.maxDiscount} onChange={set('maxDiscount')} />
            </Field>
          )}
          <Field label="Minimum order" hint="Cake total needed to use it">
            <input type="number" min="0" value={form.minOrder} onChange={set('minOrder')} />
          </Field>
          <Field label="Starts" hint="Empty = now">
            <input type="date" value={form.startsAt} onChange={set('startsAt')} />
          </Field>
          <Field label="Ends" hint="Empty = no end">
            <input type="date" value={form.endsAt} onChange={set('endsAt')} />
          </Field>
          <Field label="Total uses allowed" hint={editing ? `Used ${offer.usedCount || 0} times so far` : 'Empty = unlimited'}>
            <input type="number" min="0" value={form.usageLimit} onChange={set('usageLimit')} />
          </Field>
          <div className="field field-wide">
            <span className="field-label">Colour on the website</span>
            <div className="swatches">
              {OFFER_COLOURS.map((c) => (
                <button type="button" key={c} className={`swatch ${form.colour === c ? 'active' : ''}`} style={{ background: c }} onClick={() => setForm((f) => ({ ...f, colour: c }))} aria-label={`Colour ${c}`} />
              ))}
            </div>
          </div>
        </div>
        <div className="toggle-row">
          <Toggle checked={form.active} onChange={set('active')} label="Offer is on" />
          <Toggle checked={form.showOnWebsite} onChange={set('showOnWebsite')} label="Show in the offers row (off = secret code)" />
        </div>
        <ErrorNote error={error} />
      </form>
    </Modal>
  );
}

function OffersTab() {
  const { money, toast } = useApp();
  const [offers, setOffers] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null);

  const load = () =>
    api
      .get('/offers')
      .then(({ offers: list }) => setOffers(list))
      .catch(setError);
  useEffect(() => {
    load();
  }, []);

  async function toggle(o, v) {
    try {
      await api.patch(`/offers/${o._id}`, { active: v });
      load();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  if (error) return <ErrorNote error={error} onRetry={load} />;
  if (!offers) return <Loading />;

  return (
    <>
      <div className="toolbar">
        <p className="muted">Coupons are checked on the server when an order is placed, so prices cannot be tampered with.</p>
        <span className="spacer" />
        <Button icon="plus" onClick={() => setEditing({})}>
          Create offer
        </Button>
      </div>
      {offers.length === 0 ? (
        <div className="card">
          <EmptyState icon="tag" title="No offers yet" text="Create a coupon like CAKE20 for 20% off, or free delivery." />
        </div>
      ) : (
        <div className="offer-grid">
          {offers.map((o) => {
            const state = offerState(o);
            return (
              <article key={o._id} className="offer-card" style={{ '--c': o.colour || '#e23744' }} onClick={() => setEditing(o)}>
                <header>
                  <span className="offer-code">{o.code}</span>
                  <Pill color={state.color}>{state.label}</Pill>
                </header>
                <h3>{o.title}</h3>
                <p>
                  {offerValue(o, money)}
                  {o.minOrder ? ` · min ${money(o.minOrder)}` : ''}
                </p>
                <p className="muted small">
                  {o.startsAt || o.endsAt
                    ? `${o.startsAt ? new Date(o.startsAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'Now'} – ${o.endsAt ? new Date(o.endsAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'no end'}`
                    : 'No end date'}
                  {' · '}
                  Used {o.usedCount || 0}
                  {o.usageLimit ? ` of ${o.usageLimit}` : ''}
                  {o.showOnWebsite ? '' : ' · secret code'}
                </p>
                <footer onClick={(e) => e.stopPropagation()}>
                  <Toggle checked={o.active} onChange={(v) => toggle(o, v)} label={o.active ? 'On' : 'Off'} />
                  <Button variant="ghost" size="sm" icon="edit" onClick={() => setEditing(o)}>
                    Edit
                  </Button>
                </footer>
              </article>
            );
          })}
        </div>
      )}
      {editing && (
        <OfferForm
          offer={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Customer logins
// ---------------------------------------------------------------------------

function AccountsTab() {
  const { toast } = useApp();
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);

  async function load(text = q) {
    try {
      setError(null);
      setData(await api.get(`/web-accounts${text.trim() ? `?q=${encodeURIComponent(text.trim())}` : ''}`));
    } catch (err) {
      setError(err);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => load(q), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  async function setActive(a, active) {
    setBusyId(a._id);
    try {
      await api.patch(`/web-accounts/${a._id}`, { active });
      toast(active ? `${a.name} can log in again.` : `${a.name} is blocked and logged out.`);
      await load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  }

  if (error && !data) return <ErrorNote error={error} onRetry={() => load()} />;
  if (!data) return <Loading />;

  return (
    <>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search name, mobile, email" />
        <span className="spacer" />
        <span className="muted small">{data.total} customer{data.total === 1 ? '' : 's'} signed up on the website</span>
      </div>
      {data.accounts.length === 0 ? (
        <div className="card">
          <EmptyState icon="users" title={q ? 'No match' : 'No sign-ups yet'} text="Customers who create an account on the website show here." />
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Mobile</th>
                <th>Orders</th>
                <th>Joined</th>
                <th>Last login</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {data.accounts.map((a) => (
                <tr key={a._id} className={a.active ? '' : 'row-dim'}>
                  <td>
                    <strong>{a.name}</strong>
                    {a.email && <div className="muted small">{a.email}</div>}
                  </td>
                  <td>{a.phone}</td>
                  <td>{a.orders}</td>
                  <td>{formatDate(a.createdAt)}</td>
                  <td>{a.lastLoginAt ? formatDate(a.lastLoginAt) : '—'}</td>
                  <td>{a.active ? <Pill color="#16a34a">Active</Pill> : <Pill color="#dc2626">Blocked</Pill>}</td>
                  <td className="num">
                    <div className="row-actions">
                      <Button variant="secondary" size="sm" icon={a.active ? 'lock' : 'check'} disabled={busyId === a._id} onClick={() => setActive(a, !a.active)}>
                        {a.active ? 'Block' : 'Unblock'}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">
        Customers log in with their mobile number and a one-time code sent by SMS, so every account is a real, verified number. Blocking an account logs it out and stops it ordering online.
      </p>

    </>
  );
}

// ---------------------------------------------------------------------------
// Storefront settings
// ---------------------------------------------------------------------------

function StoreTab() {
  const { settings, setSettings, toast, money } = useApp();
  const w = settings.website || {};
  const [form, setForm] = useState({
    ordersOpen: w.ordersOpen ?? true,
    closedMessage: w.closedMessage || '',
    announcement: w.announcement || '',
    tagline: w.tagline || '',
    bannerImage: w.bannerImage || '',
    deliveryEnabled: w.deliveryEnabled ?? true,
    pickupEnabled: w.pickupEnabled ?? true,
    deliveryFee: w.deliveryFee ?? 0,
    freeDeliveryAbove: w.freeDeliveryAbove || '',
    minOrder: w.minOrder || '',
    leadTimeHours: w.leadTimeHours ?? 4,
    deliveryNote: w.deliveryNote || '',
    accountsEnabled: w.accountsEnabled ?? true,
    hours: w.hours || '',
    mapUrl: w.mapUrl || '',
    whatsappUrl: w.whatsappUrl || '',
    instagramUrl: w.instagramUrl || '',
    facebookUrl: w.facebookUrl || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e?.target ? e.target.value : e }));

  async function save(e) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { settings: saved } = await api.patch('/settings', { website: form });
      setSettings(saved);
      toast('Storefront saved. The website shows it on the next page load.');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form store-form" onSubmit={save}>
      <Card
        title="Online orders"
        subtitle={form.ordersOpen ? 'Customers can place orders on the website.' : 'The website shows your menu but does not take orders.'}
        action={<Toggle checked={form.ordersOpen} onChange={set('ordersOpen')} label={form.ordersOpen ? 'Open' : 'Closed'} />}
      >
        {!form.ordersOpen && (
          <Field label="Message shown while closed">
            <input value={form.closedMessage} onChange={set('closedMessage')} maxLength={200} />
          </Field>
        )}
      </Card>

      <Card title="Delivery and pickup" subtitle="Fees are added on the server, so the website total always matches the order here.">
        <div className="toggle-row">
          <Toggle checked={form.deliveryEnabled} onChange={set('deliveryEnabled')} label="Home delivery" icon="scooter" />
          <Toggle checked={form.pickupEnabled} onChange={set('pickupEnabled')} label="Pickup from the shop" icon="store" />
        </div>
        <div className="form-grid">
          <Field label="Delivery fee" hint="0 = free delivery">
            <input type="number" min="0" value={form.deliveryFee} onChange={set('deliveryFee')} />
          </Field>
          <Field label="Free delivery above" hint={Number(form.freeDeliveryAbove) ? `Orders of ${money(form.freeDeliveryAbove)}+ deliver free` : 'Empty = always charge the fee'}>
            <input type="number" min="0" value={form.freeDeliveryAbove} onChange={set('freeDeliveryAbove')} />
          </Field>
          <Field label="Minimum order" hint="Empty = no minimum">
            <input type="number" min="0" value={form.minOrder} onChange={set('minOrder')} />
          </Field>
          <Field label="Hours needed to bake" hint="Earliest slot customers can pick">
            <input type="number" min="0" max="240" value={form.leadTimeHours} onChange={set('leadTimeHours')} />
          </Field>
          <Field label="Delivery line" wide hint="Shown under your name, e.g. Same-day delivery across Hyderabad">
            <input value={form.deliveryNote} onChange={set('deliveryNote')} maxLength={120} />
          </Field>
        </div>
      </Card>

      <Card title="Look and messages">
        <div className="form-grid">
          <Field label="Tagline" wide>
            <input value={form.tagline} onChange={set('tagline')} maxLength={120} placeholder="Fresh cakes, baked to order" />
          </Field>
          <Field label="Announcement bar" wide hint="A strip across the top of the website. Leave empty to hide it.">
            <input value={form.announcement} onChange={set('announcement')} maxLength={160} placeholder="Christmas plum cakes are here! Order 1 day ahead." />
          </Field>
          <Field label="Banner photo link" wide hint="Wide photo at the top of the website">
            <input type="url" value={form.bannerImage} onChange={set('bannerImage')} maxLength={1000} placeholder="https://" />
          </Field>
        </div>
        {/^https?:\/\//.test(form.bannerImage) && <img className="banner-preview" src={form.bannerImage} alt="" referrerPolicy="no-referrer" />}
        <p className="muted small">The shop name, phone and address come from Settings › Bakery details.</p>
      </Card>

      <Card title="Contact and social links" subtitle="Shown in the website header and footer. Leave a link empty to hide it.">
        <div className="form-grid">
          <Field label="Opening hours" hint="e.g. Open daily 10 am – 10 pm">
            <input value={form.hours} onChange={set('hours')} maxLength={80} />
          </Field>
          <Field label="Google Maps link" hint="Opens directions to the shop">
            <input type="url" value={form.mapUrl} onChange={set('mapUrl')} maxLength={1000} placeholder="https://maps.app.goo.gl/…" />
          </Field>
          <Field label="WhatsApp link" hint="Empty = use the bakery phone number">
            <input type="url" value={form.whatsappUrl} onChange={set('whatsappUrl')} maxLength={300} placeholder="https://wa.me/…" />
          </Field>
          <Field label="Instagram">
            <input type="url" value={form.instagramUrl} onChange={set('instagramUrl')} maxLength={300} placeholder="https://www.instagram.com/…" />
          </Field>
          <Field label="Facebook">
            <input type="url" value={form.facebookUrl} onChange={set('facebookUrl')} maxLength={300} placeholder="https://www.facebook.com/…" />
          </Field>
        </div>
      </Card>

      <Card
        title="Mobile number login (OTP)"
        subtitle={
          form.accountsEnabled
            ? 'On: customers verify their mobile number with a one-time code before ordering, and can see their orders and saved addresses.'
            : 'Off: anyone can order with a name and phone number, without logging in. Numbers are not verified.'
        }
        action={<Toggle checked={form.accountsEnabled} onChange={set('accountsEnabled')} label={form.accountsEnabled ? 'On' : 'Off'} />}
      />

      <ErrorNote error={error} />
      <div>
        <Button type="submit" icon="check" busy={busy}>
          Save storefront
        </Button>
      </div>
    </form>
  );
}

export default function Website() {
  const { isAdmin, products, settings } = useApp();
  const [tab, setTab] = useLocalChoice('cm_website_tab', 'products');
  const Tab = { products: ProductsTab, types: TypesTab, options: CakeOptions, offers: OffersTab, store: StoreTab, accounts: AccountsTab }[tab] || ProductsTab;

  if (!isAdmin) {
    return (
      <div className="page">
        <div className="card">
          <EmptyState icon="lock" title="Admins only" text="Ask an admin to change the website." />
        </div>
      </div>
    );
  }

  const open = settings.website?.ordersOpen !== false;
  return (
    <div className="page website-page">
      <PageHeader
        title="Website"
        subtitle={`${products.filter((p) => p.active && p.showOnWebsite !== false).length} products live · online orders ${open ? 'open' : 'closed'}. Changes show on the website straight away.`}
      >
        <Segmented value={tab} onChange={setTab} options={TABS} />
      </PageHeader>
      {/* These two fill their boxes from the saved settings once, so wait until those are here. */}
      {['options', 'store'].includes(tab) && !settings.website ? <Loading /> : <Tab />}
    </div>
  );
}
