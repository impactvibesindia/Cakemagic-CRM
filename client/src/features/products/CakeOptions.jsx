import { useState } from 'react';
import { Button, Card, ErrorNote, Field, IconButton, Toggle } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useApp } from '../../lib/appContext.js';
import { ABOVE_KG, FLAVOUR_GROUPS, asksOptions, kgLabel, readOptions } from '../../lib/cakeOptions.js';

// Website > Cake options: what customers pick for a cake, and what each pick costs on top.

function OptionRow({ option, currency, onChange, onRemove }) {
  return (
    <div className={`option-row ${option.on ? '' : 'off'}`}>
      <Toggle checked={option.on} onChange={(on) => onChange({ on })} label={option.name} />
      <label className="option-extra">
        <span>+{currency}</span>
        <input
          type="number"
          min="0"
          step="any"
          value={option.extra || ''}
          placeholder="0"
          disabled={!option.on}
          onChange={(e) => onChange({ extra: e.target.value })}
          aria-label={`Extra per kg for ${option.name}`}
        />
        <span>/kg</span>
      </label>
      {onRemove && <IconButton icon="trash" label={`Remove ${option.name}`} className="danger small" onClick={onRemove} />}
    </div>
  );
}

function AddOption({ placeholder, taken, onAdd }) {
  const [name, setName] = useState('');
  const text = name.trim();
  const twice = taken.some((t) => t.toLowerCase() === text.toLowerCase());
  const add = () => {
    if (!text || twice) return;
    onAdd(text);
    setName('');
  };
  return (
    <div className="option-add">
      <input
        value={name}
        maxLength={40}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          add();
        }}
      />
      <Button variant="soft" icon="plus" onClick={add} disabled={!text || twice}>
        Add
      </Button>
      {twice && text && <span className="field-hint">{text} is already in the list.</span>}
    </div>
  );
}

export default function CakeOptions() {
  const { settings, setSettings, products, toast } = useApp();
  const [form, setForm] = useState(() => readOptions(settings.website?.cakeOptions));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const currency = settings.currency || '₹';

  const change = (key, id, value, patch) => setForm((f) => ({ ...f, [key]: f[key].map((o) => (o[id] === value ? { ...o, ...patch } : o)) }));
  const remove = (key, name) => setForm((f) => ({ ...f, [key]: f[key].filter((o) => o.name !== name) }));
  const add = (key, option) => setForm((f) => ({ ...f, [key]: [...f[key], { on: true, extra: 0, custom: true, ...option }] }));

  const rows = (key, list, id = 'name') => (
    <div className="option-grid">
      {list.map((o) => (
        <OptionRow key={o[id]} option={o} currency={currency} onChange={(patch) => change(key, id, o[id], patch)} onRemove={o.custom ? () => remove(key, o.name) : undefined} />
      ))}
    </div>
  );

  // Cakes whose menu price says nothing about their weight.
  const noWeight = products.filter((p) => p.active && asksOptions(p) && p.unit !== 'kg' && !p.variants?.length && !p.priceWeightKg);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { settings: saved } = await api.patch('/settings', { website: { cakeOptions: form } });
      setSettings(saved);
      setForm(readOptions(saved.website?.cakeOptions));
      toast('Cake options saved. The website shows them on the next page load.');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const flavourNames = form.flavours.map((f) => f.name);
  return (
    <form className="form store-form" onSubmit={save}>
      <p className="muted">
        Customers pick these for every cake on the website. Switch off what you do not make. The extra is added for each kg, on top of the price of the cake. Leave it empty for no extra.
      </p>

      <Card title="Cake flavours" subtitle="A cake named after a flavour, like Butterscotch, is always sold in that flavour.">
        {FLAVOUR_GROUPS.map((group) => (
          <div key={group} className="option-set">
            <h4>{group} flavours</h4>
            {rows('flavours', form.flavours.filter((f) => f.group === group))}
            <AddOption placeholder={`Add a ${group.toLowerCase()} flavour`} taken={flavourNames} onAdd={(name) => add('flavours', { name, group })} />
          </div>
        ))}
      </Card>

      <Card title="Cake types" subtitle="Frosting and finishing">
        {rows('types', form.types)}
        <AddOption placeholder="Add a cake type" taken={form.types.map((t) => t.name)} onAdd={(name) => add('types', { name })} />
      </Card>

      <Card title="Cake categories" subtitle="Customers can also write what they want for designer, theme, photo and other special cakes.">
        {rows('categories', form.categories)}
        <AddOption placeholder="Add a cake category" taken={form.categories.map((c) => c.name)} onAdd={(name) => add('categories', { name })} />
      </Card>

      <Card title="Cake weights" subtitle="A size on your menu costs its menu price. Other weights cost the same per kg as the nearest smaller size.">
        <div className="chip-row">
          {form.weights.map((w) => (
            <button type="button" key={w.kg} className={`chip ${w.on ? 'active' : ''}`} aria-pressed={w.on} onClick={() => change('weights', 'kg', w.kg, { on: !w.on })}>
              {kgLabel(w.kg)}
            </button>
          ))}
          <button type="button" className={`chip ${form.above ? 'active' : ''}`} aria-pressed={form.above} onClick={() => setForm((f) => ({ ...f, above: !f.above }))}>
            {ABOVE_KG} kg &amp; above
          </button>
        </div>
        <div className="form-grid">
          <Field
            label="Cakes with one price weigh (kg)"
            wide
            hint={noWeight.length ? `Used for ${noWeight.map((p) => p.name).join(', ')}. To give one cake another weight, open it under Products.` : 'Every cake on your menu has its own weight, so this is not used.'}
          >
            <input type="number" min="0.1" max="100" step="any" value={form.singlePriceKg} onChange={(e) => setForm((f) => ({ ...f, singlePriceKg: e.target.value }))} required className="input-short" />
          </Field>
        </div>
      </Card>

      <Card title="Cake shapes" subtitle="For Number, Alphabet and Custom Shape the website also asks which one.">
        {rows('shapes', form.shapes, 'key')}
      </Card>

      <ErrorNote error={error} />
      <div>
        <Button type="submit" icon="check" busy={busy}>
          Save cake options
        </Button>
      </div>
    </form>
  );
}
