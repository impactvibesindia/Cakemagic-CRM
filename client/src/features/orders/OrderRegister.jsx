import { Icon } from '../../components/Icon.jsx';
import { EmptyState, ErrorNote, Loading, PaymentPill, Pill, SourceBadge } from '../../components/ui.jsx';
import { api, query } from '../../lib/api.js';
import { useApp } from '../../lib/appContext.js';
import { ORDER_STAGES, orderStage } from '../../lib/constants.js';
import { formatDate, formatTime, itemSummary } from '../../lib/format.js';
import { useData, useLocalChoice } from '../../lib/hooks.js';

const VIEWS = [
  ['today', "Today's orders"],
  ['tomorrow', 'Tomorrow morning'],
  ['upcoming', 'Upcoming'],
  ['production', 'In production'],
  ['ready_pickup', 'Ready for pickup'],
  ['ready_delivery', 'Ready for delivery'],
  ['out', 'Out for delivery'],
  ['completed', 'Completed'],
  ['cancelled', 'Cancelled'],
];

// Every order from WhatsApp, the website, the counter and the phone, by what has to happen next.
export default function OrderRegister({ search }) {
  const { version, open, money, user } = useApp();
  const [view, setView] = useLocalChoice('cm.orders.register', 'today');
  const [mine, setMine] = useLocalChoice('cm.orders.mine', '');
  const counts = useData((signal) => api.get('/orders/views', { signal }), [version]).data?.counts || {};
  const { data, error, loading } = useData((signal) => api.get(`/orders${query({ q: search, view, mine })}`, { signal }), [search, view, mine, version]);
  const orders = data?.orders || [];
  const jobs = user.jobs || [];

  return (
    <>
      <div className="source-tabs register-tabs" role="tablist" aria-label="Order lists">
        {VIEWS.map(([key, label]) => (
          <button type="button" role="tab" key={key} aria-selected={view === key} className={view === key ? 'active' : ''} onClick={() => setView(key)}>
            <span>{label}</span>
            <strong>{counts[key] ?? 0}</strong>
          </button>
        ))}
        {(jobs.includes('chef') || jobs.includes('delivery')) && (
          <select value={mine} onChange={(e) => setMine(e.target.value)} aria-label="Whose orders">
            <option value="">Everyone&apos;s orders</option>
            {jobs.includes('chef') && <option value="chef">My cakes</option>}
            {jobs.includes('delivery') && <option value="delivery">My deliveries</option>}
          </select>
        )}
      </div>
      <ErrorNote error={error} />
      {!data && loading ? (
        <Loading />
      ) : orders.length === 0 ? (
        <div className="card">
          <EmptyState icon="receipt" title="Nothing here now" text="Orders move into this list by themselves." />
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Due</th>
                <th>Customer</th>
                <th>Cake</th>
                <th>Came from</th>
                <th>Step</th>
                <th>Chef / delivery</th>
                <th className="num">Balance</th>
                <th>Payment</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => {
                const stage = ORDER_STAGES[orderStage(o)];
                return (
                  <tr key={o._id} tabIndex={0} onClick={() => open('order', o._id)} onKeyDown={(e) => e.key === 'Enter' && open('order', o._id)}>
                    <td>
                      <strong>{o.orderNo}</strong>
                      <span className="cell-sub">
                        <Icon name={o.fulfilment === 'delivery' ? 'scooter' : 'bag'} size={12} /> {o.fulfilment === 'delivery' ? 'Delivery' : 'Pickup'}
                      </span>
                    </td>
                    <td>
                      {formatDate(o.dueAt, { weekday: true })}
                      <span className="cell-sub">{formatTime(o.dueAt)}</span>
                    </td>
                    <td>
                      {o.customerName}
                      <span className="cell-sub">{o.phone}</span>
                    </td>
                    <td>{o.items.map(itemSummary).join(', ')}</td>
                    <td>
                      <SourceBadge source={o.source} />
                    </td>
                    <td>{stage ? <Pill color={stage.color}>{stage.label}</Pill> : 'Cancelled'}</td>
                    <td>{[o.chef?.name, o.deliveryPerson?.name].filter(Boolean).join(' / ') || '-'}</td>
                    <td className="num">{money(Math.max(0, o.total - o.amountPaid))}</td>
                    <td>
                      <PaymentPill status={o.paymentStatus} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
