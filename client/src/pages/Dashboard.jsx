import { OrderThumb } from '../components/Brand.jsx';
import { DayBars, Donut, StageBars } from '../components/Charts.jsx';
import { Icon } from '../components/Icon.jsx';
import { Button, Card, EmptyState, ErrorNote, Loading, OrderStatusPill, PaymentPill, SourceIcon } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import SalesResults from '../features/dashboard/SalesResults.jsx';
import { useApp } from '../lib/appContext.js';
import { OCCASIONS, SOURCE_KEYS, SOURCES } from '../lib/constants.js';
import { dayFromUtc, formatTime, greeting, itemSummary, pluralize, relativeDay, startOfDay, whatsappLink } from '../lib/format.js';
import { useData } from '../lib/hooks.js';

function Kpi({ icon, label, value, sub, onClick, tone }) {
  return (
    <button type="button" className={`kpi ${tone ? `kpi-${tone}` : ''}`} onClick={onClick}>
      <span className="kpi-top">
        <span className="kpi-label">{label}</span>
        <span className="kpi-icon">
          <Icon name={icon} size={16} />
        </span>
      </span>
      <strong className="kpi-value">{value}</strong>
      {sub && <span className="kpi-sub">{sub}</span>}
    </button>
  );
}

export default function Dashboard() {
  const { version, money, user, open, newOrder, newLead, navigate, settings, products } = useApp();
  const { data, error, loading } = useData((signal) => api.get('/dashboard', { signal }), [version]);

  if (!data && loading) return <Loading />;
  if (!data) return <ErrorNote error={error} />;

  const d = data;
  const ready = d.today.orders.filter((o) => o.status === 'ready').length;
  const closed = d.leads.won30 + d.leads.lost30;
  const winRate = closed ? Math.round((d.leads.won30 / closed) * 100) : null;
  const sources = SOURCE_KEYS.map((key) => ({ key, label: SOURCES[key].label, value: d.leads.bySource[key] || 0, color: SOURCES[key].color }));
  const sourceTotal = sources.reduce((s, x) => s + x.value, 0);
  const today = startOfDay();

  return (
    <div className="page dashboard">
      <div className="page-header">
        <div>
          <h1>
            {greeting()}, {user.name.split(' ')[0]}
          </h1>
          <p>
            {d.today.count ? `${pluralize(d.today.count, 'order')} due today, ${ready} ready to go.` : 'No orders due today.'}{' '}
            {d.followUps.length ? `${pluralize(d.followUps.length, 'lead')} waiting for a follow-up.` : 'All leads are followed up.'}
          </p>
        </div>
        <div className="page-actions">
          <Button variant="secondary" icon="sparkles" onClick={() => newLead()}>
            New lead
          </Button>
          <Button icon="plus" onClick={() => newOrder()}>
            New order
          </Button>
        </div>
      </div>

      <div className="kpis">
        <Kpi
          icon="receipt"
          label="Orders due today"
          value={d.today.count}
          sub={d.today.count ? `${ready} ready · ${d.today.count - ready} in progress` : 'Kitchen is free'}
          onClick={() => navigate('orders')}
        />
        <Kpi
          icon="trend"
          label={`Sales in ${new Date().toLocaleDateString('en-IN', { month: 'long' })}`}
          value={money(d.month.revenue)}
          sub={`${money(d.month.collected)} collected · ${pluralize(d.month.orders, 'order')}`}
          onClick={() => navigate('orders')}
        />
        <Kpi
          icon="sparkles"
          label="New leads, last 7 days"
          value={d.leads.new7}
          sub={winRate === null ? 'No closed leads yet' : `${winRate}% win rate, last 30 days`}
          onClick={() => navigate('leads')}
        />
        <Kpi
          icon="wallet"
          label="Balance to collect"
          value={money(d.balance.amount)}
          sub={`${pluralize(d.balance.orders, 'order')} not fully paid`}
          tone={d.balance.amount > 0 ? 'warn' : undefined}
          onClick={() => navigate('orders')}
        />
      </div>

      <div className="grid grid-3">
        <Card
          title="Lead sources"
          subtitle="Last 30 days"
          action={
            <button type="button" className="link" onClick={() => navigate('sources')}>
              Manage <Icon name="chevronRight" size={14} />
            </button>
          }
        >
          <div className="donut-wrap">
            <Donut data={sources} caption="leads" />
            <ul className="legend">
              {sources.map((s) => (
                <li key={s.key}>
                  <i style={{ background: s.color }} />
                  <span>{s.label}</span>
                  <strong>{s.value}</strong>
                  <em>{sourceTotal ? Math.round((s.value / sourceTotal) * 100) : 0}%</em>
                </li>
              ))}
            </ul>
          </div>
        </Card>

        <Card title="Pipeline" subtitle={winRate === null ? 'Leads by stage' : `Leads by stage · ${winRate}% won in 30 days`}>
          <StageBars byStatus={d.leads.byStatus} />
        </Card>

        <Card title="Top flavours" subtitle="Cakes ordered, last 90 days">
          {d.topFlavours.length === 0 ? (
            <p className="muted small">Flavours appear here once orders come in.</p>
          ) : (
            <ul className="rank-list">
              {d.topFlavours.map((f) => {
                const max = d.topFlavours[0].count || 1;
                return (
                  <li key={f.flavour}>
                    <span className="rank-name">{f.flavour}</span>
                    <span className="rank-track">
                      <i style={{ width: `${(f.count / max) * 100}%` }} />
                    </span>
                    <strong>{f.count}</strong>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid grid-2-1">
        <Card
          title="Today’s orders"
          subtitle="Due for pickup or delivery today"
          padded={false}
          action={
            <button type="button" className="link" onClick={() => navigate('orders')}>
              All orders <Icon name="chevronRight" size={14} />
            </button>
          }
        >
          {d.today.orders.length === 0 ? (
            <EmptyState icon="receipt" title="Nothing due today" text="Orders due today will show up here." />
          ) : (
            <ul className="row-list">
              {d.today.orders.map((o) => (
                <li key={o._id}>
                  <button type="button" onClick={() => open('order', o._id)}>
                    <span className="row-time">{formatTime(o.dueAt)}</span>
                    <OrderThumb order={o} products={products} size={36} />
                    <span className="row-main">
                      <strong>{o.customerName}</strong>
                      <span>{o.items.map(itemSummary).join(', ')}</span>
                    </span>
                    <span className="row-meta">
                      <span className="row-fulfil">
                        <Icon name={o.fulfilment === 'delivery' ? 'scooter' : 'bag'} size={14} />
                        {o.fulfilment === 'delivery' ? 'Delivery' : 'Pickup'}
                      </span>
                      <PaymentPill status={o.paymentStatus} />
                      <OrderStatusPill status={o.status} fulfilment={o.fulfilment} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card
          title="Follow-ups due"
          subtitle="Leads waiting for a reply"
          padded={false}
          action={
            <button type="button" className="link" onClick={() => navigate('leads')}>
              Leads <Icon name="chevronRight" size={14} />
            </button>
          }
        >
          {d.followUps.length === 0 ? (
            <EmptyState icon="checkCircle" title="All caught up" text="No follow-ups are due." />
          ) : (
            <ul className="row-list">
              {d.followUps.map((lead) => {
                const due = dayFromUtc(lead.followUpAt) || new Date(lead.followUpAt);
                const overdue = due < today;
                return (
                  <li key={lead._id}>
                    <button type="button" onClick={() => open('lead', lead._id)}>
                      <SourceIcon source={lead.source} size={13} />
                      <span className="row-main">
                        <strong>{lead.name}</strong>
                        <span>
                          {OCCASIONS[lead.occasion]}
                          {lead.eventDate ? ` · ${relativeDay(dayFromUtc(lead.eventDate))}` : ''}
                        </span>
                      </span>
                      <span className={`tag ${overdue ? 'tag-danger' : 'tag-warn'}`}>{overdue ? 'Overdue' : 'Today'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <SalesResults />

      <div className="grid grid-2-1">
        <Card title="Next 7 days" subtitle="Orders due each day against your daily capacity">
          <DayBars days={d.week} capacity={d.capacity || settings.dailyCapacity} onSelect={() => navigate('orders')} />
        </Card>

        <Card title="Upcoming celebrations" subtitle="Customer birthdays and anniversaries, next 14 days" padded={false}>
          {d.celebrations.length === 0 ? (
            <EmptyState icon="gift" title="None coming up" text="Add birthdays and anniversaries to customers to see them here." />
          ) : (
            <ul className="row-list">
              {d.celebrations.map((c) => {
                const first = c.name.split(' ')[0];
                const text =
                  c.type === 'birthday'
                    ? `Hi ${first}! Happy birthday in advance from ${settings.bakeryName}. Shall we bake your celebration cake this year?`
                    : `Hi ${first}! Your anniversary is coming up. ${settings.bakeryName} would love to bake something special for you.`;
                const wa = whatsappLink(c.phone, settings.countryCode, text);
                return (
                  <li key={`${c._id}-${c.type}`}>
                    <button type="button" onClick={() => open('customer', c._id)}>
                      <span className="row-icon">
                        <Icon name={c.type === 'birthday' ? 'gift' : 'heart'} size={15} />
                      </span>
                      <span className="row-main">
                        <strong>{c.name}</strong>
                        <span>
                          {c.type === 'birthday' ? 'Birthday' : 'Anniversary'} ·{' '}
                          {c.inDays === 0 ? 'today' : c.inDays === 1 ? 'tomorrow' : `in ${c.inDays} days`}
                        </span>
                      </span>
                    </button>
                    {wa && (
                      <a className="icon-btn" href={wa} target="_blank" rel="noreferrer" title="Send wishes on WhatsApp" aria-label="Send wishes on WhatsApp">
                        <Icon name="whatsapp" size={17} style={{ color: '#1fa855' }} />
                      </a>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
