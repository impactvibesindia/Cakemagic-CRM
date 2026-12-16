import { useState } from 'react';
import { Icon } from '../components/Icon.jsx';
import { Avatar, Button, EmptyState, ErrorNote, Loading, PageHeader, SearchBox, SourceBadge, Toggle } from '../components/ui.jsx';
import { api, query } from '../lib/api.js';
import { useApp } from '../lib/appContext.js';
import { formatDate, pluralize } from '../lib/format.js';
import { useData, useDebounced } from '../lib/hooks.js';

function occasionText(o) {
  if (!o) return null;
  const when = o.inDays === 0 ? 'today' : o.inDays === 1 ? 'tomorrow' : `in ${o.inDays} days`;
  return `${o.type === 'birthday' ? 'Birthday' : 'Anniversary'} ${when}`;
}

export default function Customers() {
  const { version, open, newCustomer, money } = useApp();
  const [q, setQ] = useState('');
  const [upcoming, setUpcoming] = useState(false);
  const search = useDebounced(q);
  const { data, error, loading } = useData(
    (signal) => api.get(`/customers${query({ q: search, upcoming: upcoming ? 1 : '' })}`, { signal }),
    [search, upcoming, version]
  );
  const customers = data?.customers || [];

  return (
    <div className="page customers-page">
      <PageHeader title="Customers" subtitle="Everyone who has ordered, with their preferences and important dates.">
        <Button icon="plus" onClick={() => newCustomer()}>
          New customer
        </Button>
      </PageHeader>

      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search name, phone, tag, flavour…" />
        <Toggle checked={upcoming} onChange={setUpcoming} label="Celebrations in the next 30 days" />
        <span className="spacer" />
        {data && <span className="list-totals">{pluralize(customers.length, 'customer')}</span>}
      </div>

      <ErrorNote error={error} />
      {!data && loading ? (
        <Loading />
      ) : customers.length === 0 ? (
        <div className="card">
        <EmptyState
          icon="users"
          title={q || upcoming ? 'Nobody matches' : 'No customers yet'}
          text={q || upcoming ? 'Try a different search.' : 'Customers are added when you place an order or win a lead.'}
          action={
            <Button icon="plus" onClick={() => newCustomer()}>
              New customer
            </Button>
          }
        />
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Phone</th>
                <th className="num">Orders</th>
                <th className="num">Spent</th>
                <th>Last order</th>
                <th>Coming up</th>
                <th>Likes</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c._id} onClick={() => open('customer', c._id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && open('customer', c._id)}>
                  <td>
                    <div className="cell-person">
                      <Avatar name={c.name} size={34} />
                      <div>
                        <strong>{c.name}</strong>
                        <span className="tag-row">
                          {c.source && c.source !== 'other' && <SourceBadge source={c.source} compact />}
                          {(c.tags || []).slice(0, 3).map((t) => (
                            <span key={t} className="tag">
                              {t}
                            </span>
                          ))}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td>{c.phone || '-'}</td>
                  <td className="num">{c.stats.orders}</td>
                  <td className="num">{money(c.stats.spent)}</td>
                  <td>{c.stats.lastOrderAt ? formatDate(c.stats.lastOrderAt) : '-'}</td>
                  <td>
                    {c.nextOccasion && c.nextOccasion.inDays <= 30 ? (
                      <span className={`occasion-chip ${c.nextOccasion.type}`}>
                        <Icon name={c.nextOccasion.type === 'birthday' ? 'cake' : 'heart'} size={13} />
                        {occasionText(c.nextOccasion)}
                      </span>
                    ) : (
                      '-'
                    )}
                  </td>
                  <td>
                    <span className="tag-row">
                      {c.eggless && (
                        <span className="tag tag-eggless">
                          <Icon name="eggless" size={12} /> Eggless
                        </span>
                      )}
                      {c.favouriteFlavour && <span className="tag tag-flavour">{c.favouriteFlavour}</span>}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
