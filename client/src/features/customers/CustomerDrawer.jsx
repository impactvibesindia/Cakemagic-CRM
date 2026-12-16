import { Icon } from '../../components/Icon.jsx';
import { Avatar, Button, Drawer, ErrorNote, LeadStatusPill, LinkButton, Loading, OrderStatusPill, SourceBadge } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useApp } from '../../lib/appContext.js';
import { formatDate, formatDay, itemSummary, telLink, whatsappLink } from '../../lib/format.js';
import { useData } from '../../lib/hooks.js';

export default function CustomerDrawer({ id }) {
  const { version, close, editCustomer, newOrder, refresh, toast, confirm, isAdmin, settings, money, open } = useApp();
  const { data, error, loading } = useData((signal) => api.get(`/customers/${id}`, { signal }), [id, version]);

  if (!data) {
    return <Drawer onClose={close}>{loading ? <Loading /> : <ErrorNote error={error} />}</Drawer>;
  }

  const { customer, orders, leads } = data;
  const counted = orders.filter((o) => o.status !== 'cancelled');
  const spent = counted.reduce((s, o) => s + o.total, 0);
  const due = counted.reduce((s, o) => s + Math.max(0, o.total - o.amountPaid), 0);
  const occasion = customer.nextOccasion;
  const first = customer.name.split(' ')[0];
  const wa = whatsappLink(customer.phone, settings.countryCode, `Hi ${first}! This is ${settings.bakeryName}.`);

  const remove = async () => {
    const ok = await confirm({
      title: `Delete ${customer.name}?`,
      message: 'Their details will be removed for good. Enquiries from them stay in Leads.',
      confirmLabel: 'Delete customer',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.del(`/customers/${id}`);
      toast('Customer deleted');
      close();
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <Drawer onClose={close} wide>
      <div className="drawer-hero">
        <Avatar name={customer.name} size={56} />
        <div>
          {customer.source && customer.source !== 'other' && <SourceBadge source={customer.source} />}
          <h2>{customer.name}</h2>
          <p>Customer since {formatDate(customer.createdAt, { year: true })}</p>
          <div className="hero-pills">
            {customer.eggless && (
              <span className="tag tag-eggless">
                <Icon name="eggless" size={12} /> Eggless
              </span>
            )}
            {(customer.tags || []).map((t) => (
              <span key={t} className="tag">
                {t}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="drawer-body">
        <div className="stat-row">
          <div>
            <strong>{counted.length}</strong>
            <span>orders</span>
          </div>
          <div>
            <strong>{money(spent)}</strong>
            <span>spent</span>
          </div>
          <div>
            <strong>{counted.length ? money(Math.round(spent / counted.length)) : '-'}</strong>
            <span>per order</span>
          </div>
          <div className={due > 0 ? 'stat-due' : ''}>
            <strong>{money(due)}</strong>
            <span>to collect</span>
          </div>
        </div>

        {occasion && occasion.inDays <= 30 && (
          <div className={`occasion-banner ${occasion.type}`}>
            <Icon name={occasion.type === 'birthday' ? 'cake' : 'heart'} size={22} />
            <div>
              <strong>
                {occasion.type === 'birthday' ? 'Birthday' : 'Anniversary'}{' '}
                {occasion.inDays === 0 ? 'is today!' : occasion.inDays === 1 ? 'is tomorrow' : `in ${occasion.inDays} days`}
              </strong>
              <span>A perfect moment to offer a celebration cake.</span>
            </div>
          </div>
        )}

        <div className="contact-actions">
          <Button icon="plus" onClick={() => newOrder({ customer })}>
            New order
          </Button>
          <LinkButton href={wa} icon="whatsapp" iconColor="#1fa855">
            WhatsApp
          </LinkButton>
          <LinkButton href={telLink(customer.phone)} icon="phone">
            Call
          </LinkButton>
          {customer.email && (
            <LinkButton href={`mailto:${customer.email}`} icon="mail">
              Email
            </LinkButton>
          )}
        </div>

        <dl className="facts">
          <div>
            <dt>Phone</dt>
            <dd>{customer.phone || '-'}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{customer.email || '-'}</dd>
          </div>
          <div>
            <dt>Birthday</dt>
            <dd>{customer.birthday ? formatDay(customer.birthday, { year: false }) : '-'}</dd>
          </div>
          <div>
            <dt>Anniversary</dt>
            <dd>{customer.anniversary ? formatDay(customer.anniversary, { year: false }) : '-'}</dd>
          </div>
          <div>
            <dt>Favourite flavour</dt>
            <dd>{customer.favouriteFlavour || '-'}</dd>
          </div>
          <div className="fact-wide">
            <dt>Address</dt>
            <dd>{customer.address || '-'}</dd>
          </div>
          {customer.notes && (
            <div className="fact-wide">
              <dt>Notes</dt>
              <dd>{customer.notes}</dd>
            </div>
          )}
        </dl>

        <section className="history">
          <h4>
            <Icon name="receipt" size={16} /> Orders
          </h4>
          {orders.length === 0 ? (
            <p className="muted small">No orders yet.</p>
          ) : (
            <ul className="mini-list">
              {orders.map((o) => (
                <li key={o._id}>
                  <button type="button" onClick={() => open('order', o._id)}>
                    <span className="mini-main">
                      <strong>
                        {o.orderNo} · {formatDate(o.dueAt, { weekday: true })}
                      </strong>
                      <span>{o.items.map(itemSummary).join(', ')}</span>
                    </span>
                    <span className="mini-right">
                      <strong>{money(o.total)}</strong>
                      <OrderStatusPill status={o.status} fulfilment={o.fulfilment} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {leads.length > 0 && (
          <section className="history">
            <h4>
              <Icon name="sparkles" size={16} /> Enquiries
            </h4>
            <ul className="mini-list">
              {leads.map((l) => (
                <li key={l._id}>
                  <button type="button" onClick={() => open('lead', l._id)}>
                    <SourceBadge source={l.source} compact />
                    <span className="mini-main">
                      <strong>{formatDate(l.createdAt)}</strong>
                      <span>{l.cake?.flavour || 'Cake enquiry'}</span>
                    </span>
                    <LeadStatusPill status={l.status} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <footer className="drawer-foot">
        {isAdmin && orders.length === 0 && (
          <Button variant="ghost-danger" icon="trash" onClick={remove}>
            Delete
          </Button>
        )}
        <span className="spacer" />
        <Button variant="soft" icon="edit" onClick={() => editCustomer(customer)}>
          Edit
        </Button>
      </footer>
    </Drawer>
  );
}
