import { useState } from 'react';
import { Thumb } from '../../components/Brand.jsx';
import { Button, ErrorNote, Field, IconButton, Modal, Segmented, Toggle } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { asksOptions, kgLabel, ownFlavour, readOptions } from '../../lib/cakeOptions.js';
import { useApp } from '../../lib/appContext.js';
import { PRICE_UNITS } from '../../lib/constants.js';

const ACCENTS = ['#8a1c3f', '#5a3324', '#b4233f', '#a8641e', '#c27c0e', '#5f8a35', '#4c4fb8', '#7c3aed', '#0e7490', '#3f2a24'];

let rowKey = 0;
const sizeRow = (v = {}) => {
  rowKey += 1;
  return { key: rowKey, _id: v._id, label: v.label || '', weightKg: v.weightKg ?? '', price: v.price ?? '', mrp: v.mrp ?? '' };
};

// Reads "500 g", "1.5 kg", "1kg" into kilograms so the weight box fills itself.
function guessKg(label) {
  const m = String(label).toLowerCase().replace(',', '.').match(/([\d.]+)\s*(kg|g)\b/);
  if (!m) return '';
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return '';
  return m[2] === 'kg' ? n : n / 1000;
}

function SizesEditor({ rows, setRows, money }) {
  const update = (key, patch) =>
    setRows((list) =>
      list.map((r) => {
        if (r.key !== key) return r;
        const next = { ...r, ...patch };
        if ('label' in patch && (r.weightKg === '' || r.weightKg === guessKg(r.label))) next.weightKg = guessKg(patch.label);
        return next;
      })
    );
  return (
    <div className="sizes">
      <div className="sizes-head" aria-hidden="true">
        <span>Size or variety</span>
        <span>Weight (kg)</span>
        <span>Price</span>
        <span>MRP (optional)</span>
        <span />
      </div>
      {rows.map((r) => (
        <div className="sizes-row" key={r.key}>
          <input value={r.label} onChange={(e) => update(r.key, { label: e.target.value })} placeholder="500 g" maxLength={40} aria-label="Size name" required />
          <input type="number" min="0" step="0.05" value={r.weightKg} onChange={(e) => update(r.key, { weightKg: e.target.value })} placeholder="0.5" aria-label="Weight in kg" />
          <input type="number" min="0" step="1" value={r.price} onChange={(e) => update(r.key, { price: e.target.value })} placeholder="600" aria-label="Price" required />
          <input type="number" min="0" step="1" value={r.mrp} onChange={(e) => update(r.key, { mrp: e.target.value })} placeholder="—" aria-label="MRP" />
          <IconButton icon="trash" label="Remove size" className="danger" onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))} disabled={rows.length === 1} />
        </div>
      ))}
      <div className="sizes-foot">
        <Button variant="secondary" size="sm" icon="plus" onClick={() => setRows((list) => [...list, sizeRow()])} disabled={rows.length >= 12}>
          Add size
        </Button>
        <span className="field-hint">
          Customers pick one of these. MRP above the price shows as a struck-through price
          {rows.some((r) => Number(r.mrp) > Number(r.price)) ? ` (saves ${money(Math.max(...rows.map((r) => (Number(r.mrp) || 0) - (Number(r.price) || 0))))})` : ''}.
        </span>
      </div>
    </div>
  );
}

export default function ProductForm({ product, onClose, onSaved }) {
  const { toast, confirm, categories, money, settings } = useApp();
  const options = readOptions(settings.website?.cakeOptions);
  const editing = Boolean(product._id);
  const [mode, setMode] = useState(product.variants?.length ? 'sizes' : 'single');
  const [rows, setRows] = useState(() => (product.variants?.length ? product.variants.map(sizeRow) : [sizeRow(), sizeRow()]));
  const [form, setForm] = useState({
    name: product.name || '',
    category: product.category || categories[0]?.key || '',
    description: product.description || '',
    imageUrl: product.imageUrl || '',
    flavours: (product.flavours || []).join(', '),
    tags: (product.tags || []).join(', '),
    price: product.price ?? '',
    mrp: product.mrp ?? '',
    unit: product.unit || 'kg',
    minWeightKg: product.minWeightKg ?? 0.5,
    priceWeightKg: product.priceWeightKg ?? '',
    // Not set = the website asks for cakes and not for small sweets, going by the product type.
    askOptions: product.askOptions,
    egglessAvailable: product.egglessAvailable ?? true,
    egglessOnly: product.egglessOnly ?? false,
    egglessExtra: product.egglessExtra ?? 0,
    active: product.active ?? true,
    showOnWebsite: product.showOnWebsite ?? true,
    bestseller: product.bestseller ?? false,
    sortOrder: product.sortOrder ?? 0,
    accent: product.look?.drip || '#8a1c3f',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e?.target ? e.target.value : e }));
  const flag = (key) => (v) => setForm((f) => ({ ...f, [key]: v }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { accent, ...rest } = form;
    const body = { ...rest, look: { drip: accent } };
    if (mode === 'sizes') {
      body.variants = rows.map(({ _id, label, weightKg, price, mrp }) => ({ _id, label, weightKg, price, mrp }));
      body.unit = rows.some((r) => Number(r.weightKg) > 0) ? 'kg' : rest.unit === 'kg' ? 'piece' : rest.unit;
      delete body.price;
      delete body.mrp;
    } else {
      body.variants = [];
    }
    try {
      const { product: saved } = editing ? await api.patch(`/products/${product._id}`, body) : await api.post('/products', body);
      toast(editing ? `${saved.name} updated` : `${saved.name} added to the menu`);
      onSaved(saved);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  async function remove() {
    const ok = await confirm({
      title: `Remove ${product.name}?`,
      message: 'It disappears from the menu and the website. Past orders keep their details. To stop selling it but keep it, switch off “Available to order” instead.',
      confirmLabel: 'Remove from menu',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.del(`/products/${product._id}`);
      toast('Removed from the menu');
      onSaved(null);
    } catch (err) {
      setError(err);
    }
  }

  const asks = asksOptions(form);
  const own = ownFlavour(form, options);
  const preview = { imageUrl: /^https?:\/\//.test(form.imageUrl) ? form.imageUrl : '', look: { drip: form.accent } };
  const perUnit = mode === 'sizes' ? (rows.some((r) => Number(r.weightKg) > 0) ? 'per kg of the size' : 'per item') : PRICE_UNITS[form.unit];

  return (
    <Modal
      title={editing ? `Edit ${product.name}` : 'Add a menu item'}
      subtitle="Used by your team on orders and shown to customers on the website."
      size="lg"
      onClose={onClose}
      footer={
        <>
          {editing && (
            <Button variant="ghost-danger" icon="trash" onClick={remove}>
              Remove
            </Button>
          )}
          <span className="spacer" />
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="product-form" busy={busy}>
            {editing ? 'Save changes' : 'Add item'}
          </Button>
        </>
      }
    >
      <form id="product-form" className="form" onSubmit={submit}>
        <div className="product-form-top">
          <Thumb product={preview} name={form.name} size={96} className="thumb-lg" />
          <div className="form-grid">
            <Field label="Name" required>
              <input value={form.name} onChange={set('name')} required maxLength={120} />
            </Field>
            <Field label="Product type" hint={categories.length ? undefined : 'Add product types under Website first.'}>
              <select value={form.category} onChange={set('category')} required>
                {!categories.some((c) => c.key === form.category) && <option value={form.category}>{form.category || 'Pick a type'}</option>}
                {categories.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Photo link" wide hint="Paste a link to a photo of this cake (your website, Google Drive public link, Cloudinary).">
              <input type="url" value={form.imageUrl} onChange={set('imageUrl')} placeholder="https://" maxLength={1000} />
            </Field>
          </div>
        </div>

        <section className="form-section">
          <div className="form-section-head">
            <h4>Price</h4>
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { value: 'single', label: 'One price' },
                { value: 'sizes', label: 'Sizes / varieties' },
              ]}
            />
          </div>
          {mode === 'single' ? (
            <div className="form-grid">
              <Field label="Price" required>
                <input type="number" min="0" step="1" value={form.price} onChange={set('price')} required />
              </Field>
              <Field label="Priced">
                <select value={form.unit} onChange={set('unit')}>
                  {Object.entries(PRICE_UNITS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              {form.unit === 'kg' && (
                <Field label="Minimum size (kg)" hint="The website offers sizes from here up">
                  <input type="number" min="0" step="0.25" value={form.minWeightKg} onChange={set('minWeightKg')} />
                </Field>
              )}
              {form.unit === 'piece' && asks && (
                <Field label="Weight at this price (kg)" hint={`The website works out other weights from it. Empty = ${kgLabel(options.singlePriceKg)}.`}>
                  <input type="number" min="0.1" step="any" value={form.priceWeightKg} onChange={set('priceWeightKg')} placeholder={String(options.singlePriceKg)} />
                </Field>
              )}
              <Field label="MRP (optional)" hint="Shown struck through when higher than the price">
                <input type="number" min="0" step="1" value={form.mrp} onChange={set('mrp')} />
              </Field>
            </div>
          ) : (
            <SizesEditor rows={rows} setRows={setRows} money={money} />
          )}
        </section>

        <section className="form-section">
          <h4>Eggless</h4>
          <div className="toggle-row">
            <Toggle checked={form.egglessAvailable} onChange={flag('egglessAvailable')} label="Can be made eggless" />
            <Toggle checked={form.egglessOnly} onChange={flag('egglessOnly')} label="Always eggless (100% eggless)" />
          </div>
          {form.egglessAvailable && !form.egglessOnly && (
            <div className="form-grid">
              <Field label={`Eggless extra (${perUnit})`}>
                <input type="number" min="0" step="any" value={form.egglessExtra} onChange={set('egglessExtra')} />
              </Field>
            </div>
          )}
        </section>

        <section className="form-section">
          <h4>Details</h4>
          <div className="form-grid">
            <Field
              label="Flavours"
              hint={`Separate with commas. Customers pick one on the website.${!asks ? '' : own ? ` Empty = always ${own}.` : ' Empty = all the flavours in Website › Cake options.'}`}
              wide
            >
              <input value={form.flavours} onChange={set('flavours')} maxLength={600} placeholder="Chocolate Truffle, Dark Chocolate" />
            </Field>
            <Field label="Description" wide>
              <textarea rows={2} value={form.description} onChange={set('description')} maxLength={500} />
            </Field>
            <Field label="Tags" hint="Occasions or themes, separated with commas" wide>
              <input value={form.tags} onChange={set('tags')} maxLength={400} placeholder="Trending, Kids, Valentines" />
            </Field>
            <div className="field field-wide">
              <span className="field-label">Accent colour (used when there is no photo)</span>
              <div className="swatches">
                {ACCENTS.map((c) => (
                  <button
                    type="button"
                    key={c}
                    className={`swatch ${form.accent === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() => setForm((f) => ({ ...f, accent: c }))}
                    aria-label={`Accent ${c}`}
                  />
                ))}
                <input type="color" value={form.accent} onChange={set('accent')} aria-label="Custom colour" />
              </div>
            </div>
          </div>
        </section>

        <section className="form-section">
          <h4>Website</h4>
          <div className="toggle-row">
            <Toggle checked={form.active} onChange={flag('active')} label="Available to order" />
            <Toggle checked={form.showOnWebsite} onChange={flag('showOnWebsite')} label="Show on website" />
            <Toggle checked={form.bestseller} onChange={flag('bestseller')} label="Bestseller tag" />
            <Toggle checked={asks} onChange={flag('askOptions')} label="Ask for flavour, type, weight and shape" />
          </div>
          <div className="form-grid">
            <Field label="Position" hint="Lower numbers show first within the type">
              <input type="number" step="1" value={form.sortOrder} onChange={set('sortOrder')} />
            </Field>
          </div>
        </section>
        <ErrorNote error={error} />
      </form>
    </Modal>
  );
}
