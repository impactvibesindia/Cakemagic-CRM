import { useMemo, useState } from 'react';
import { OrderThumb } from '../components/Brand.jsx';
import { Icon } from '../components/Icon.jsx';
import { Button, EmptyState, ErrorNote, Loading, OrderStatusPill, PageHeader, PaymentPill, SearchBox, Segmented } from '../components/ui.jsx';
import OrderRegister from '../features/orders/OrderRegister.jsx';
import OrderOverview from '../features/orders/OrderOverview.jsx';
import { api, query } from '../lib/api.js';
import { useApp } from '../lib/appContext.js';
import { ACTIVE_ORDER, nextOrderStatus, nextStepAction, ORDER_STATUS, ORDER_STATUSES, orderStepLabel, PAYMENT_STATUS } from '../lib/constants.js';
import { addDays, dueLabel, formatDate, formatTime, itemSummary, localDateInput, pluralize, sameDay, startOfDay } from '../lib/format.js';
import { useData, useDebounced, useLocalChoice } from '../lib/hooks.js';
import { EMPTY_ORDER_FILTERS, orderListParams } from '../lib/orderOverview.js';

const BOARD_COLUMNS = ['placed', 'accepted', 'preparing', 'ready', 'delivered'];

function isLate(order) {
  return !['delivered', 'cancelled'].includes(order.status) && new Date(order.dueAt) < new Date();
}

function useAdvance() {
  const { toast, refresh } = useApp();
  return async (order, status) => {
    try {
      await api.post(`/orders/${order._id}/status`, { status });
      toast(`${order.orderNo}: ${orderStepLabel(order, status)}`);
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
}

function OrderCard({ order, onOpen, onAdvance }) {
  const { products, money } = useApp();
  const next = nextOrderStatus(order);
  const late = isLate(order);
  return (
    <article
      className={`order-card ${late ? 'late' : ''}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', order._id);
        e.currentTarget.classList.add('dragging');
      }}
      onDragEnd={(e) => e.currentTarget.classList.remove('dragging')}
      onClick={onOpen}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      tabIndex={0}
      role="button"
      aria-label={`Open order ${order.orderNo}`}
    >
      <div className="order-card-top">
        <OrderThumb order={order} products={products} size={36} />
        <div>
          <strong>{order.customerName}</strong>
          <span className="order-no">{order.orderNo}</span>
        </div>
      </div>
      <p className="order-card-items">{order.items.map(itemSummary).join(', ')}</p>
      <p className={`due ${late ? 'overdue' : ''}`}>
        <Icon name={late ? 'alert' : 'clock'} size={13} />
        <span className="due-time">{dueLabel(order.dueAt)}</span>
        <span className="due-type">
          <Icon name={order.fulfilment === 'delivery' ? 'scooter' : 'bag'} size={13} />
          {order.fulfilment === 'delivery' ? 'Delivery' : 'Pickup'}
        </span>
      </p>
      <footer>
        <strong className="order-total">{money(order.total)}</strong>
        <PaymentPill status={order.paymentStatus} />
        {next && (
          <button
            type="button"
            className="next-btn"
            onClick={(e) => {
              e.stopPropagation();
              onAdvance(order, next);
            }}
            title={nextStepAction(order)}
          >
            <span>{nextStepAction(order)}</span>
            <Icon name="arrowRight" size={13} />
          </button>
        )}
      </footer>
    </article>
  );
}

function OrdersBoard({ search }) {
  const { version, open, money } = useApp();
  const advance = useAdvance();
  const [dropTarget, setDropTarget] = useState('');
  const { data, error, loading } = useData(
    async (signal) => {
      const since = addDays(startOfDay(), -2).toISOString();
      const [active, done] = await Promise.all([
        api.get(`/orders${query({ q: search, status: ACTIVE_ORDER.join(',') })}`, { signal }),
        api.get(`/orders${query({ q: search, status: 'delivered', from: since })}`, { signal }),
      ]);
      return [...active.orders, ...done.orders];
    },
    [search, version]
  );

  if (!data && loading) return <Loading />;
  if (!data) return <ErrorNote error={error} />;

  return (
    <div className="board board-orders">
      {BOARD_COLUMNS.map((key) => {
        const info = ORDER_STATUS[key];
        const column = data.filter((o) => o.status === key);
        const value = column.reduce((s, o) => s + o.total, 0);
        return (
          <section
            key={key}
            className={`board-col ${dropTarget === key ? 'drop' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDropTarget(key);
            }}
            onDragLeave={() => setDropTarget('')}
            onDrop={(e) => {
              e.preventDefault();
              setDropTarget('');
              const order = data.find((o) => o._id === e.dataTransfer.getData('text/plain'));
              if (order && order.status !== key) advance(order, key);
            }}
          >
            <header className="board-col-head">
              <i style={{ background: info.color }} />
              <h3>{key === 'delivered' ? 'Delivered (3 days)' : key === 'placed' ? 'New · to accept' : info.label}</h3>
              <span className="count">{column.length}</span>
              {value > 0 && <span className="col-value">{money(value)}</span>}
            </header>
            <div className="board-col-body">
              {column.map((order) => (
                <OrderCard key={order._id} order={order} onOpen={() => open('order', order._id)} onAdvance={advance} />
              ))}
              {column.length === 0 && <p className="board-empty">No orders</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function OrdersCalendar({ search }) {
  const { version, open, settings, money } = useApp();
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selected, setSelected] = useState(() => startOfDay());
  const gridStart = addDays(month, -((month.getDay() + 6) % 7));
  const gridEnd = addDays(gridStart, 42);

  const { data, error, loading } = useData(
    (signal) => api.get(`/orders${query({ q: search, from: gridStart.toISOString(), to: gridEnd.toISOString() })}`, { signal }),
    [search, month.getTime(), version]
  );

  const byDay = useMemo(() => {
    const map = new Map();
    for (const order of data?.orders || []) {
      if (order.status === 'cancelled') continue;
      const key = localDateInput(order.dueAt);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(order);
    }
    return map;
  }, [data]);

  const capacity = settings.dailyCapacity || 15;
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const selectedOrders = byDay.get(localDateInput(selected)) || [];

  return (
    <div className="calendar-wrap">
      <div className="card calendar">
        <header className="calendar-head">
          <h3>{month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h3>
          {loading && <span className="spinner dark" aria-label="Loading" />}
          <span className="spacer" />
          <button type="button" className="icon-btn bordered" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Previous month">
            <Icon name="chevronLeft" size={16} />
          </button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              const d = new Date();
              setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
              setSelected(startOfDay());
            }}
          >
            Today
          </Button>
          <button type="button" className="icon-btn bordered" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Next month">
            <Icon name="chevronRight" size={16} />
          </button>
        </header>
        <ErrorNote error={error} />
        <div className="calendar-grid">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <span key={d} className="calendar-dow">
              {d}
            </span>
          ))}
          {days.map((day) => {
            const list = byDay.get(localDateInput(day)) || [];
            const classes = [
              'calendar-day',
              day.getMonth() !== month.getMonth() ? 'other' : '',
              sameDay(day, new Date()) ? 'today' : '',
              sameDay(day, selected) ? 'selected' : '',
              list.length > capacity ? 'full' : '',
            ].join(' ');
            return (
              <button type="button" key={day.toISOString()} className={classes} onClick={() => setSelected(day)}>
                <span className="day-no">{day.getDate()}</span>
                {list.length > 0 && (
                  <>
                    <span className="day-count">{pluralize(list.length, 'order')}</span>
                    <span className="day-load">
                      <i style={{ width: `${Math.min(100, (list.length / capacity) * 100)}%` }} />
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <aside className="card day-panel">
        <h3>{formatDate(selected, { weekday: true })}</h3>
        <p className="muted small">
          {selectedOrders.length
            ? `${pluralize(selectedOrders.length, 'order')} · ${money(selectedOrders.reduce((s, o) => s + o.total, 0))}`
            : 'No orders due this day.'}
        </p>
        <ul className="row-list compact">
          {selectedOrders.map((o) => (
            <li key={o._id}>
              <button type="button" onClick={() => open('order', o._id)}>
                <span className="row-time">{formatTime(o.dueAt)}</span>
                <span className="row-main">
                  <strong>{o.customerName}</strong>
                  <span>{o.items.map(itemSummary).join(', ')}</span>
                </span>
                <OrderStatusPill status={o.status} fulfilment={o.fulfilment} />
              </button>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}

function OrdersList({ search, filters, setFilters, overview }) {
  const { version, open, money } = useApp();
  const { status, payment, from, to } = filters;
  const change = (key, value) => setFilters((current) => ({ ...current, [key]: value }));

  const { data, error, loading } = useData(
    (signal) =>
      api.get(
        `/orders${query({ ...orderListParams(search, filters), sort: 'recent' })}`,
        { signal }
      ),
    [search, status, payment, from, to, version]
  );

  const orders = data?.orders || [];
  return (
    <>
      <div className="toolbar">
        <select value={status} onChange={(e) => change('status', e.target.value)} aria-label="Status">
          <option value="">All statuses</option>
          <option value={ACTIVE_ORDER.join(',')}>Pending fulfilment</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
        <select value={payment} onChange={(e) => change('payment', e.target.value)} aria-label="Payment">
          <option value="">All payments</option>
          <option value="pending">Payment pending</option>
          {Object.entries(PAYMENT_STATUS).map(([key, info]) => (
            <option key={key} value={key}>
              {info.label}
            </option>
          ))}
        </select>
        <label className="date-filter">
          <span>Due from</span>
          <input type="date" value={from} onChange={(e) => change('from', e.target.value)} max={to || undefined} aria-label="Due from" />
        </label>
        <label className="date-filter">
          <span>to</span>
          <input type="date" value={to} onChange={(e) => change('to', e.target.value)} min={from || undefined} aria-label="Due to" />
        </label>
        <span className="spacer" />
        <span className="order-list-summary" aria-live="polite">
          {loading ? 'Loading orders...' : error ? '' : `${pluralize(orders.length, 'order')} shown${overview && overview.orders > orders.length ? ` of ${overview.orders.toLocaleString('en-IN')}` : ''}`}
        </span>
      </div>
      <ErrorNote error={error} />
      {loading ? (
        <Loading />
      ) : error ? null : orders.length === 0 ? (
        <div className="card">
          <EmptyState icon="receipt" title="No orders match" text="Try another filter or date range." />
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Due</th>
                <th>Customer</th>
                <th>Items</th>
                <th className="num">Total</th>
                <th className="num">Balance</th>
                <th>Payment</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr
                  key={o._id}
                  onClick={() => open('order', o._id)}
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && open('order', o._id)}
                  className={o.status === 'cancelled' ? 'row-muted' : ''}
                >
                  <td>
                    <strong>{o.orderNo}</strong>
                  </td>
                  <td className={isLate(o) ? 'overdue-text' : ''}>
                    {formatDate(o.dueAt, { weekday: true })}
                    <span className="cell-sub">{formatTime(o.dueAt)}</span>
                  </td>
                  <td>
                    {o.customerName}
                    <span className="cell-sub">{o.phone}</span>
                  </td>
                  <td>{o.items.map(itemSummary).join(', ')}</td>
                  <td className="num">{money(o.total)}</td>
                  <td className="num">{money(Math.max(0, o.total - o.amountPaid))}</td>
                  <td>
                    <PaymentPill status={o.paymentStatus} />
                  </td>
                  <td>
                    <OrderStatusPill status={o.status} fulfilment={o.fulfilment} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!loading && !error && overview?.orders > orders.length && <p className="order-list-limit">Showing the most recent {orders.length.toLocaleString('en-IN')} of {overview.orders.toLocaleString('en-IN')} matching orders. Narrow your search or due dates to see the remaining orders. The overview includes every match.</p>}
    </>
  );
}

export default function Orders() {
  const { newOrder, version } = useApp();
  const [view, setView] = useLocalChoice('cm.orders.view', 'board');
  const [q, setQ] = useState('');
  const search = useDebounced(q);
  const [filters, setFilters] = useState({ ...EMPTY_ORDER_FILTERS });
  const listView = view === 'list';
  const applied = listView ? filters : EMPTY_ORDER_FILTERS;
  const overviewQuery = query(orderListParams(search, applied));
  const overview = useData((signal) => api.get(`/orders/summary${overviewQuery}`, { signal }), [overviewQuery, version]);
  const chooseOverview = (status, payment) => {
    setFilters((current) => ({ ...(listView ? current : EMPTY_ORDER_FILTERS), status, payment }));
    setView('list');
  };
  const clearFilters = () => { setQ(''); setFilters({ ...EMPTY_ORDER_FILTERS }); };
  return (
    <div className="page orders-page">
      <PageHeader title="Orders" subtitle="Track every cake from confirmation to delivery.">
        <Button icon="plus" onClick={() => newOrder()}>
          New order
        </Button>
      </PageHeader>

      <OrderOverview {...overview} filtered={Boolean(search || Object.values(applied).some(Boolean))} listView={listView} filters={applied} onChoose={chooseOverview} onClear={clearFilters} />

      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search order no, customer, cake or message" />
        <span className="spacer" />
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'board', label: 'Board', icon: 'board' },
            { value: 'register', label: 'By step', icon: 'layers' },
            { value: 'calendar', label: 'Calendar', icon: 'calendar' },
            { value: 'list', label: 'List', icon: 'list' },
          ]}
        />
      </div>

      {view === 'board' && <OrdersBoard search={search} />}
      {view === 'register' && <OrderRegister search={search} />}
      {view === 'calendar' && <OrdersCalendar search={search} />}
      {view === 'list' && <OrdersList search={search} filters={filters} setFilters={setFilters} overview={!overview.loading && !overview.error ? overview.data?.summary : null} />}
    </div>
  );
}
