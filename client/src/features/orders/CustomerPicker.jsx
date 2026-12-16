import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { Avatar, Field } from '../../components/ui.jsx';
import { api, query } from '../../lib/api.js';
import { useDebounced } from '../../lib/hooks.js';

// Search an existing customer, or type a new one in place.
export default function CustomerPicker({ customer, onPick, mode, setMode, fresh, setFresh }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [openList, setOpenList] = useState(false);
  const search = useDebounced(q, 200);

  useEffect(() => {
    if (mode !== 'pick' || customer) return undefined;
    const controller = new AbortController();
    api
      .get(`/customers/lookup${query({ q: search })}`, { signal: controller.signal })
      .then(({ customers }) => setResults(customers))
      .catch(() => {});
    return () => controller.abort();
  }, [search, mode, customer]);

  if (customer) {
    return (
      <div className="picked-customer">
        <Avatar name={customer.name} size={40} />
        <div>
          <strong>{customer.name}</strong>
          <span>
            {customer.phone || 'No phone'}
            {customer.eggless ? ' · prefers eggless' : ''}
            {customer.favouriteFlavour ? ` · loves ${customer.favouriteFlavour}` : ''}
          </span>
        </div>
        <button type="button" className="link" onClick={() => onPick(null)}>
          Change
        </button>
      </div>
    );
  }

  if (mode === 'new') {
    return (
      <div className="form-grid">
        <Field label="Customer name" required>
          <input value={fresh.name} onChange={(e) => setFresh({ ...fresh, name: e.target.value })} required maxLength={120} autoFocus />
        </Field>
        <Field label="Phone / WhatsApp">
          <input value={fresh.phone} onChange={(e) => setFresh({ ...fresh, phone: e.target.value })} inputMode="tel" maxLength={30} />
        </Field>
        <button type="button" className="link field-wide" onClick={() => setMode('pick')}>
          <Icon name="search" size={14} /> Pick an existing customer instead
        </button>
      </div>
    );
  }

  return (
    <div className="customer-search">
      <label className="search-box">
        <Icon name="search" size={17} />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpenList(true);
          }}
          onFocus={() => setOpenList(true)}
          onBlur={() => setTimeout(() => setOpenList(false), 150)}
          placeholder="Search customer by name or phone"
          aria-label="Search customer"
        />
      </label>
      {openList && (
        <ul className="lookup-list">
          {results.map((c) => (
            <li key={c._id}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(c)}>
                <Avatar name={c.name} size={30} />
                <span>
                  <strong>{c.name}</strong>
                  <em>{c.phone}</em>
                </span>
              </button>
            </li>
          ))}
          {results.length === 0 && <li className="lookup-empty">No customer found</li>}
          <li>
            <button
              type="button"
              className="lookup-new"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setFresh({ name: /\d/.test(q) ? '' : q, phone: /\d/.test(q) ? q : '' });
                setMode('new');
              }}
            >
              <Icon name="plus" size={16} /> New customer{q && !/\d/.test(q) ? ` “${q}”` : ''}
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}
