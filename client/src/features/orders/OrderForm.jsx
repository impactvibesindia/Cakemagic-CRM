import { useMemo, useState } from 'react';
import { Thumb } from '../../components/Brand.jsx';
import { Icon } from '../../components/Icon.jsx';
import { Button, ErrorNote, Field, IconButton, Modal, Segmented, Toggle } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useApp } from '../../lib/appContext.js';
import { SHAPE_DETAILS, cakeInfo, cakePrice, designHint, readOptions, shopOptions } from '../../lib/cakeOptions.js';
import { OCCASIONS, PAYMENT_METHODS, SHAPES, SOURCE_KEYS, SOURCES } from '../../lib/constants.js';
import { addDays, combineLocal, localDateInput, localTimeInput } from '../../lib/format.js';
import { useFlavourOptions } from '../leads/LeadForm.jsx';
import CustomerPicker from './CustomerPicker.jsx';
import OrderAttachments from './OrderAttachments.jsx';

const TIME_SLOTS = ['10:00', '12:00', '15:00', '17:00', '19:00', '21:00'];
let itemKey = 0;

function blankItem() {
  itemKey += 1;
  return {
    key: itemKey,
    product: '',
    name: '',
    flavour: '',
    weightKg: 1,
    shape: 'round',
    shapeNote: '',
    cakeType: '',
    cakeCategory: '',
    designNote: '',
    tiers: 1,
    eggless: false,
    quantity: 1,
    unitPrice: '',
    messageOnCake: '',
    notes: '',
    priceTouched: false,
  };
}

function fromItem(item) {
  itemKey += 1;
  return {
    ...blankItem(),
    ...item,
    key: itemKey,
    product: item.product?._id || item.product || '',
    weightKg: item.weightKg ?? '',
    unitPrice: item.unitPrice ?? '',
    priceTouched: Boolean(item.unitPrice),
  };
}

// Same rule as the server: a size called just "500 g" is not repeated, the weight already shows it.
const nameWithSize = (product, size) =>
  size.weightKg && /^\s*[\d.,½]+\s*(g|gm|gms|grams?|kg|kgs?)\s*$/i.test(size.label) ? product.name : `${product.name} · ${size.label}`;

// The size on the menu, or nothing when the cake has a weight the menu does not list.
function sizeOf(item, product) {
  const sizes = product?.variants || [];
  if (item.variantId === 'other') return undefined;
  const weighed = sizes.length > 0 && sizes.every((v) => v.weightKg);
  if (weighed && Number(item.weightKg) && !sizes.some((v) => v.weightKg === Number(item.weightKg))) return undefined;
  return (
    sizes.find((v) => v._id === item.variantId) ||
    // Saved orders do not keep the size id; the size is the end of the cake name ("Design1 · 1.5 kg").
    sizes.find((v) => item.name?.endsWith(`· ${v.label}`)) ||
    sizes.find((v) => v.weightKg && Number(item.weightKg) === v.weightKg) ||
    sizes[0]
  );
}

function priceFor(item, product, options) {
  if (!product) return item.unitPrice;
  // The same price the website asks for this weight and these choices.
  const cake = cakeInfo(product, options);
  if (cake?.weights.length && Number(item.weightKg) > 0) return Math.round(cakePrice(cake, shopOptions(options), item));
  const kg = Number(item.weightKg) || 0;
  const extra = item.eggless && !product.egglessOnly ? product.egglessExtra || 0 : 0;
  const size = sizeOf(item, product);
  if (size) return Math.round(size.price + (product.unit === 'kg' && size.weightKg ? extra * size.weightKg : extra));
  if (product.unit === 'kg') return Math.round((product.price + extra) * kg);
  return product.price + extra;
}

// A saved choice stays in the list even when it has been switched off since.
const withCurrent = (list, value) => (value && !list.includes(value) ? [value, ...list] : list);

function ItemEditor({ item, index, products, flavours, options, onChange, onRemove, canRemove, money }) {
  const product = products.find((p) => p._id === item.product);
  const cake = product && cakeInfo(product, options);
  const lists = shopOptions(options);
  const size = sizeOf(item, product);
  const ask = SHAPE_DETAILS[item.shape];

  const update = (patch) => {
    const next = { ...item, ...patch };
    if (!next.priceTouched && product) next.unitPrice = priceFor(next, product, options);
    onChange(next);
  };

  const pickProduct = (id) => {
    const p = products.find((x) => x._id === id);
    if (!p) {
      onChange({ ...item, product: '' });
      return;
    }
    const next = {
      ...item,
      product: p._id,
      name: p.name,
      flavour: p.flavours?.[0] || item.flavour,
      tiers: p.look?.tiers || 1,
      shape: (p.look?.tiers || 1) > 1 ? 'tiered' : item.shape,
      weightKg: p.unit === 'kg' ? Math.max(p.minWeightKg || 0.5, Number(item.weightKg) || 1) : cakeInfo(p, options)?.weights[0] ?? '',
      eggless: p.egglessOnly ? true : p.egglessAvailable ? item.eggless : false,
      priceTouched: false,
      variantId: p.variants?.[0]?._id,
    };
    if (p.variants?.length) {
      const size = p.variants[0];
      next.name = nameWithSize(p, size);
      next.weightKg = size.weightKg ?? '';
    }
    next.unitPrice = priceFor(next, p, options);
    onChange(next);
  };

  return (
    <div className="item-card">
      <div className="item-art">
        <Thumb product={product} flavour={item.flavour} name={item.name} size={56} />
        <span className="item-no">Cake {index + 1}</span>
      </div>
      <div className="item-fields">
        <div className="form-grid form-grid-tight">
          <Field label="From the menu">
            <select value={item.product} onChange={(e) => pickProduct(e.target.value)}>
              <option value="">Custom cake</option>
              {products
                .filter((p) => p.active || p._id === item.product)
                .map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Cake name" required>
            <input value={item.name} onChange={(e) => update({ name: e.target.value })} required maxLength={120} placeholder="e.g. Unicorn birthday cake" />
          </Field>
          <Field label="Flavour">
            <input value={item.flavour} onChange={(e) => update({ flavour: e.target.value })} list={`order-flavours-${item.key}`} maxLength={60} />
          </Field>
          {product?.variants?.length > 0 && (
            <Field label="Size">
              <select
                value={size?._id || 'other'}
                onChange={(e) => {
                  const picked = product.variants.find((v) => v._id === e.target.value);
                  if (picked) update({ variantId: picked._id, name: nameWithSize(product, picked), weightKg: picked.weightKg ?? '' });
                  else update({ variantId: 'other', name: product.name });
                }}
              >
                {product.variants.map((v) => (
                  <option key={v._id} value={v._id}>
                    {v.label}
                  </option>
                ))}
                {(cake?.weights.length > 0 || !size) && <option value="other">Other weight</option>}
              </select>
            </Field>
          )}
          {(!product || !size) && (!product || product.unit === 'kg' || cake?.weights.length > 0) && (
            <Field label="Weight (kg)">
              <input type="number" min="0" step="any" value={item.weightKg} onChange={(e) => update({ weightKg: e.target.value })} />
            </Field>
          )}
          <Field label="Shape">
            <select value={item.shape} onChange={(e) => update({ shape: e.target.value, shapeNote: '' })}>
              {Object.entries(SHAPES).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          {ask && (
            <Field label={ask.label}>
              <input value={item.shapeNote} onChange={(e) => update({ shapeNote: e.target.value })} maxLength={ask.max} placeholder={ask.placeholder} />
            </Field>
          )}
          <Field label="Cake type">
            <select value={item.cakeType} onChange={(e) => update({ cakeType: e.target.value })}>
              <option value="">Not set</option>
              {withCurrent(lists.types.map((t) => t.name), item.cakeType).map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </Field>
          <Field label="Cake category">
            <select value={item.cakeCategory} onChange={(e) => update({ cakeCategory: e.target.value })}>
              <option value="">Not set</option>
              {withCurrent(lists.categories.map((c) => c.name), item.cakeCategory).map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </Field>
          <Field label="Tiers">
            <input type="number" min="1" max="6" value={item.tiers} onChange={(e) => update({ tiers: e.target.value })} />
          </Field>
          <Field label="Quantity">
            <input type="number" min="1" max="1000" value={item.quantity} onChange={(e) => update({ quantity: e.target.value })} />
          </Field>
          <Field label="Price each" hint={product && !item.priceTouched ? 'Worked out from the menu' : undefined}>
            <input
              type="number"
              min="0"
              step="any"
              value={item.unitPrice}
              onChange={(e) => onChange({ ...item, unitPrice: e.target.value, priceTouched: true })}
            />
          </Field>
          <Field label="Message on the cake" wide>
            <input value={item.messageOnCake} onChange={(e) => update({ messageOnCake: e.target.value })} maxLength={120} placeholder="Happy Birthday Aanya!" />
          </Field>
          {(item.designNote || designHint(item.cakeCategory)) && (
            <Field label="Design the customer asked for" wide hint="The customer sees this on their order.">
              <input value={item.designNote} onChange={(e) => update({ designNote: e.target.value })} maxLength={200} placeholder={designHint(item.cakeCategory)} />
            </Field>
          )}
          <Field label="Notes for the kitchen" wide>
            <input value={item.notes} onChange={(e) => update({ notes: e.target.value })} maxLength={500} placeholder="Less sugar, extra fruit…" />
          </Field>
        </div>
        <div className="item-foot">
          {(!product || product.egglessAvailable) && (
            <Toggle checked={item.eggless} onChange={(v) => update({ eggless: v })} label="Eggless" icon="eggless" />
          )}
          <span className="item-total">
            {money((Number(item.unitPrice) || 0) * (Number(item.quantity) || 0))}
          </span>
          {canRemove && <IconButton icon="trash" label="Remove this cake" onClick={onRemove} className="danger" />}
        </div>
      </div>
      <datalist id={`order-flavours-${item.key}`}>
        {[...new Set([...(product?.flavours || []), ...flavours])].map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
    </div>
  );
}

export default function OrderForm({ initial = {}, editing, onClose, onSaved }) {
  const { products, settings, toast, money } = useApp();
  const flavours = useFlavourOptions();
  const options = useMemo(() => readOptions(settings.website?.cakeOptions), [settings.website?.cakeOptions]);
  const defaultDue = initial.dueAt ? new Date(initial.dueAt) : (() => {
    const d = addDays(new Date(), 1);
    d.setHours(17, 0, 0, 0);
    return d;
  })();

  const [customer, setCustomer] = useState(initial.customer?._id ? initial.customer : null);
  const [mode, setMode] = useState('pick');
  const [fresh, setFresh] = useState({ name: '', phone: '' });
  const [items, setItems] = useState(() => (initial.items?.length ? initial.items.map(fromItem) : [blankItem()]));
  const [form, setForm] = useState({
    occasion: initial.occasion || 'birthday',
    fulfilment: initial.fulfilment || 'pickup',
    dueDate: localDateInput(defaultDue),
    dueTime: localTimeInput(defaultDue),
    address: initial.address || '',
    deliveryCharge: initial.deliveryCharge ?? '',
    discount: initial.discount ?? '',
    designNotes: initial.designNotes || '',
    remarks: initial.remarks || '',
    referenceImage: initial.referenceImage || '',
    source: initial.source || initial.customer?.source || 'other',
    advance: '',
    advanceMethod: 'upi',
  });
  const [busy, setBusy] = useState(false);
  const [attachments, setAttachments] = useState(initial.customerAttachments || []);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [error, setError] = useState(null);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e?.target ? e.target.value : e }));
  const subtotal = items.reduce((sum, i) => sum + (Number(i.unitPrice) || 0) * (Number(i.quantity) || 0), 0);
  const delivery = form.fulfilment === 'delivery' ? Number(form.deliveryCharge) || 0 : 0;
  const total = Math.max(0, subtotal + delivery - (Number(form.discount) || 0));
  const paid = editing ? initial.amountPaid || 0 : Number(form.advance) || 0;

  const pickCustomer = (c) => {
    setCustomer(c);
    if (c?.eggless) {
      setItems((list) =>
        list.map((i) => {
          const product = products.find((p) => p._id === i.product);
          if (product && !product.egglessAvailable) return i;
          const next = { ...i, eggless: true };
          if (product && !next.priceTouched) next.unitPrice = priceFor(next, product, options);
          return next;
        })
      );
    }
    if (c?.address && !form.address) setForm((f) => ({ ...f, address: c.address }));
  };

  async function submit(e) {
    e.preventDefault();
    if (busy || mediaBusy) return;
    setError(null);
    if (!customer && !(mode === 'new' && fresh.name.trim())) {
      setError(new Error('Pick a customer, or add a new one.'));
      return;
    }
    const dueAt = combineLocal(form.dueDate, form.dueTime);
    if (!dueAt) {
      setError(new Error('Pick the date the cake is due.'));
      return;
    }
    setBusy(true);
    const body = {
      customer: customer?._id,
      newCustomer: !customer && mode === 'new' ? { ...fresh, address: form.address } : undefined,
      items: items.map((i) => ({
        product: i.product || undefined,
        name: i.name,
        flavour: i.flavour,
        weightKg: i.weightKg === '' ? undefined : i.weightKg,
        shape: i.shape,
        shapeNote: i.shapeNote,
        cakeType: i.cakeType,
        cakeCategory: i.cakeCategory,
        designNote: i.designNote,
        tiers: i.tiers || 1,
        eggless: i.eggless,
        quantity: i.quantity || 1,
        unitPrice: i.unitPrice === '' ? 0 : i.unitPrice,
        messageOnCake: i.messageOnCake,
        notes: i.notes,
      })),
      occasion: form.occasion,
      fulfilment: form.fulfilment,
      dueAt: dueAt.toISOString(),
      address: form.fulfilment === 'delivery' ? form.address : '',
      deliveryCharge: form.fulfilment === 'delivery' ? form.deliveryCharge : 0,
      discount: form.discount,
      designNotes: form.designNotes,
      remarks: form.remarks,
      customerAttachments: attachments.map(({ file }) => ({ file })),
      referenceImage: form.referenceImage,
      source: form.source,
    };
    if (!editing) {
      body.lead = initial.lead || undefined;
      body.advance = form.advance;
      body.advanceMethod = form.advanceMethod;
    }
    try {
      const { order } = editing ? await api.patch(`/orders/${initial._id}`, body) : await api.post('/orders', body);
      toast(editing ? `Order ${order.orderNo} updated` : `Order ${order.orderNo} is in! Time to bake.`);
      onSaved(order);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={editing ? `Edit order ${initial.orderNo}` : 'New order'}
      subtitle={editing ? 'Change items, timing or price' : 'Customer, cakes, timing and payment in one place'}
      icon="receipt"
      size="xl"
      onClose={onClose}
      footer={
        <>
          <div className="order-sum">
            <span>Total</span>
            <strong>{money(total)}</strong>
            {paid > 0 && <em>{money(Math.max(0, total - paid))} still due</em>}
          </div>
          <span className="spacer" />
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="order-form" icon="check" busy={busy} disabled={mediaBusy}>
            {editing ? 'Save order' : 'Place order'}
          </Button>
        </>
      }
    >
      <form id="order-form" className="form" onSubmit={submit}>
        <div className="form-section">
          <h4>
            <span className="step-no">1</span> Customer
          </h4>
          <CustomerPicker customer={customer} onPick={pickCustomer} mode={mode} setMode={setMode} fresh={fresh} setFresh={setFresh} />
        </div>

        <div className="form-section">
          <h4>
            <span className="step-no">2</span> Cakes
          </h4>
          <div className="items">
            {items.map((item, index) => (
              <ItemEditor
                key={item.key}
                item={item}
                index={index}
                products={products}
                flavours={flavours}
                options={options}
                money={money}
                canRemove={items.length > 1}
                onChange={(next) => setItems((list) => list.map((i) => (i.key === item.key ? next : i)))}
                onRemove={() => setItems((list) => list.filter((i) => i.key !== item.key))}
              />
            ))}
          </div>
          <Button variant="soft" icon="plus" onClick={() => setItems((list) => [...list, blankItem()])}>
            Add another cake
          </Button>
        </div>

        <div className="form-section">
          <h4>
            <span className="step-no">3</span> When & how
          </h4>
          <div className="form-grid">
            <Field label="Occasion">
              <select value={form.occasion} onChange={set('occasion')}>
                {Object.entries(OCCASIONS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Delivery or pickup">
              <Segmented
                value={form.fulfilment}
                onChange={set('fulfilment')}
                options={[
                  { value: 'pickup', label: 'Pickup', icon: 'bag' },
                  { value: 'delivery', label: 'Delivery', icon: 'scooter' },
                ]}
              />
            </Field>
            <Field label="Due date" required>
              <input type="date" value={form.dueDate} onChange={set('dueDate')} required />
            </Field>
            <Field label="Time">
              <input type="time" value={form.dueTime} onChange={set('dueTime')} />
            </Field>
            <div className="field field-wide">
              <span className="field-label">Quick time</span>
              <div className="chip-row">
                {TIME_SLOTS.map((t) => (
                  <button type="button" key={t} className={`chip ${form.dueTime === t ? 'active' : ''}`} onClick={() => setForm((f) => ({ ...f, dueTime: t }))}>
                    {new Date(`2000-01-01T${t}`).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}
                  </button>
                ))}
              </div>
            </div>
            {form.fulfilment === 'delivery' && (
              <>
                <Field label="Delivery address" wide>
                  <textarea rows={2} value={form.address} onChange={set('address')} maxLength={400} />
                </Field>
                <Field label="Delivery charge">
                  <input type="number" min="0" step="any" value={form.deliveryCharge} onChange={set('deliveryCharge')} />
                </Field>
              </>
            )}
            <Field label="Order came from">
              <select value={form.source} onChange={set('source')}>
                <option value="other">Other / direct</option>
                {SOURCE_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {SOURCES[key].label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </div>

        <div className="form-section">
          <h4>
            <span className="step-no">4</span> Design
          </h4>
          <div className="form-grid">
            <Field label="Design notes (internal)" wide>
              <textarea rows={3} value={form.designNotes} onChange={set('designNotes')} maxLength={2000} placeholder="Colours, toppers, theme, how to write the name…" />
            </Field>
            <Field label="Reference picture link" wide hint="Paste a link to the photo the customer shared (Instagram post, Google Drive…)">
              <input type="url" value={form.referenceImage} onChange={set('referenceImage')} maxLength={1000} placeholder="https://" />
            </Field>
            <OrderAttachments remarks={form.remarks} onRemarks={set('remarks')} attachments={attachments} onChange={setAttachments} onBusy={setMediaBusy} disabled={busy} />
          </div>
        </div>

        <div className="form-section">
          <h4>
            <span className="step-no">5</span> Money
          </h4>
          <div className="form-grid">
            <Field label="Discount">
              <input type="number" min="0" step="any" value={form.discount} onChange={set('discount')} />
            </Field>
            {!editing && (
              <>
                <Field label="Advance received">
                  <input type="number" min="0" step="any" value={form.advance} onChange={set('advance')} />
                </Field>
                <Field label="Paid by">
                  <select value={form.advanceMethod} onChange={set('advanceMethod')}>
                    {Object.entries(PAYMENT_METHODS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
              </>
            )}
          </div>
          <dl className="bill">
            <div>
              <dt>Cakes</dt>
              <dd>{money(subtotal)}</dd>
            </div>
            {delivery > 0 && (
              <div>
                <dt>Delivery</dt>
                <dd>{money(delivery)}</dd>
              </div>
            )}
            {Number(form.discount) > 0 && (
              <div>
                <dt>Discount</dt>
                <dd>- {money(form.discount)}</dd>
              </div>
            )}
            <div className="bill-total">
              <dt>Total</dt>
              <dd>{money(total)}</dd>
            </div>
            {paid > 0 && (
              <div>
                <dt>{editing ? 'Paid so far' : 'Advance'}</dt>
                <dd>{money(paid)}</dd>
              </div>
            )}
          </dl>
          {editing && (
            <p className="muted small">
              <Icon name="wallet" size={14} /> Record payments from the order page.
            </p>
          )}
        </div>
        <ErrorNote error={error} />
      </form>
    </Modal>
  );
}
