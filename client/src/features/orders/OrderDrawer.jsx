import { useEffect, useState } from 'react';
import { OrderThumb } from '../../components/Brand.jsx';
import { Icon } from '../../components/Icon.jsx';
import { Button, Drawer, ErrorNote, LinkButton, Loading, OrderStatusPill, PaymentPill } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useApp } from '../../lib/appContext.js';
import { nextOrderStatus, nextStepAction, OCCASIONS, ORDER_STATUS, ORDER_STAGES, orderFlow, orderStage, orderStepLabel, PAYMENT_METHODS, SOURCES } from '../../lib/constants.js';
import { dueLabel, formatDate, formatTime, itemSpecs, itemSummary, telLink, timeAgo, whatsappLink } from '../../lib/format.js';
import { useData } from '../../lib/hooks.js';
import { OrderMessage } from './OrderMessage.jsx';
import { AskBalance, OrderExtras, ProductionPanel, StageHistory } from './OrderWork.jsx';

function statusMessage(order, bakeryName) {
  const first = order.customerName?.split(' ')[0] || 'there';
  const cakes = order.items.map(itemSummary).join(', ');
  const when = `${formatDate(order.dueAt, { weekday: true })} at ${formatTime(order.dueAt)}`;
  switch (order.status) {
    case 'accepted':
      return `Hi ${first}! ${bakeryName} has accepted your order ${order.orderNo}: ${cakes}, for ${when}. Thank you!`;
    case 'preparing':
      return `Hi ${first}! We have started preparing your cake order ${order.orderNo}.`;
    case 'ready':
      return order.fulfilment === 'pickup'
        ? `Hi ${first}! Your cake order ${order.orderNo} is ready for pickup at ${bakeryName}. See you soon!`
        : `Hi ${first}! Your cake order ${order.orderNo} is ready and will be out for delivery shortly. Please keep your phone handy.`;
    case 'delivered':
      return `Hi ${first}! We hope you loved your cake from ${bakeryName}. We would love to hear how the celebration went!`;
    default:
      return `Hi ${first}! Thank you for your order ${order.orderNo} with ${bakeryName}: ${cakes}, for ${when}.`;
  }
}

function KitchenTicket({ order, settings, money }) {
  return (
    <div className="print-ticket">
      <h1>{settings.bakeryName}</h1>
      <p className="pt-meta">
        Kitchen ticket · <strong>{order.orderNo}</strong>
      </p>
      <p className="pt-due">
        {order.fulfilment === 'delivery' ? 'DELIVERY' : 'PICKUP'} · {formatDate(order.dueAt, { weekday: true, year: true })} · {formatTime(order.dueAt)}
      </p>
      <p>
        <strong>{order.customerName}</strong> {order.phone}
      </p>
      {order.fulfilment === 'delivery' && order.address && <p>{order.address}</p>}
      <hr />
      {order.items.map((item) => (
        <div key={item._id} className="pt-item">
          <p>
            <strong>
              {item.quantity} × {item.name}
            </strong>
          </p>
          {itemSpecs(item).map(([label, value]) => (
            <p key={label}>
              {label}: <strong>{value === 'Eggless' ? 'EGGLESS' : value}</strong>
            </p>
          ))}
          {item.messageOnCake && (
            <p>
              Message: <strong>“{item.messageOnCake}”</strong>
            </p>
          )}
          {item.designNote && (
            <p>
              Design: <strong>{item.designNote}</strong>
            </p>
          )}
          {item.notes && (
            <p>
              Note: <strong>{item.notes}</strong>
            </p>
          )}
        </div>
      ))}
      {order.designNotes && (
        <>
          <hr />
          <p>Design: {order.designNotes}</p>
        </>
      )}
      <hr />
      <p>
        Total {money(order.total)} · Paid {money(order.amountPaid)} · Due {money(Math.max(0, order.total - order.amountPaid))}
      </p>
    </div>
  );
}

export default function OrderDrawer({ id }) {
  const { version, close, editOrder, refresh, toast, confirm, isAdmin, settings, money, open, products } = useApp();
  const { data, error, loading } = useData((signal) => api.get(`/orders/${id}`, { signal }), [id, version]);
  const [busy, setBusy] = useState('');
  const [pay, setPay] = useState({ amount: '', method: 'upi', note: '' });

  const order = data?.order;
  const balance = order ? Math.max(0, Math.round((order.total - order.amountPaid) * 100) / 100) : 0;

  useEffect(() => {
    if (order) setPay((p) => ({ ...p, amount: balance ? String(balance) : '' }));
  }, [order?._id, balance]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const done = () => document.body.classList.remove('printing-ticket');
    window.addEventListener('afterprint', done);
    return () => window.removeEventListener('afterprint', done);
  }, []);

  async function run(label, fn) {
    setBusy(label);
    try {
      await fn();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  }

  const setStatus = (status, message) =>
    run('status', async () => {
      await api.post(`/orders/${id}/status`, { status });
      toast(message || `Moved to ${orderStepLabel(order, status)}`);
      refresh();
    });

  const returnStage = async (stage) => {
    if (!isAdmin || !data?.previousStages?.some((step) => step.key === stage)) return;
    const ok = await confirm({
      title: `Return ${order.orderNo} to ${ORDER_STAGES[stage].label}?`,
      message: 'Later kitchen and delivery steps will need to be completed again. Recorded payments and assigned people stay saved.',
      confirmLabel: 'Return to this stage',
    });
    if (ok) await run('status', async () => {
      await api.post(`/orders/${id}/previous-stage`, { stage, expectedStage: orderStage(order) });
      toast(`Returned to ${ORDER_STAGES[stage].label}`);
      refresh();
    });
  };

  const addPayment = (e) => {
    e.preventDefault();
    run('pay', async () => {
      await api.post(`/orders/${id}/payments`, { amount: pay.amount, method: pay.method, note: pay.note });
      toast(`${money(pay.amount)} received`);
      setPay((p) => ({ ...p, note: '' }));
      refresh();
    });
  };

  const removePayment = async (payment) => {
    const ok = await confirm({
      title: 'Remove this payment?',
      message: `${money(payment.amount)} by ${PAYMENT_METHODS[payment.method]} will be taken off this order.`,
      confirmLabel: 'Remove payment',
      danger: true,
    });
    if (ok) {
      run('pay', async () => {
        await api.del(`/orders/${id}/payments/${payment._id}`);
        toast('Payment removed');
        refresh();
      });
    }
  };

  const cancelOrder = async () => {
    const ok = await confirm({
      title: `Cancel order ${order.orderNo}?`,
      message: 'The order stays in your records as cancelled. You can restore it later.',
      confirmLabel: 'Cancel order',
      danger: true,
    });
    if (ok) setStatus('cancelled', 'Order cancelled');
  };

  const rejectOrder = async () => {
    const ok = await confirm({
      title: `Reject order ${order.orderNo}?`,
      message: 'The customer sees it as cancelled on the website. Call them to explain. You can restore it later.',
      confirmLabel: 'Reject order',
      danger: true,
    });
    if (ok) setStatus('cancelled', 'Order rejected');
  };

  const remove = async () => {
    const ok = await confirm({
      title: `Delete order ${order.orderNo}?`,
      message: 'The order and its payments will be removed for good. Cancelling keeps a record instead.',
      confirmLabel: 'Delete order',
      danger: true,
    });
    if (ok) {
      run('delete', async () => {
        await api.del(`/orders/${id}`);
        toast('Order deleted');
        close();
        refresh();
      });
    }
  };

  const printTicket = () => {
    document.body.classList.add('printing-ticket');
    window.print();
    setTimeout(() => document.body.classList.remove('printing-ticket'), 1000);
  };

  if (!order) {
    return <Drawer onClose={close}>{loading ? <Loading /> : <ErrorNote error={error} />}</Drawer>;
  }

  const flow = orderFlow(order);
  const stepIndex = flow.indexOf(order.status);
  const isNew = order.status === 'placed';
  const next = nextOrderStatus(order);
  const cancelled = order.status === 'cancelled';
  const overdue = !cancelled && order.status !== 'delivered' && new Date(order.dueAt) < new Date();
  const wa = whatsappLink(order.phone, settings.countryCode, statusMessage(order, settings.bakeryName));
  const customerId = order.customer?._id || order.customer;

  return (
    <Drawer onClose={close} wide>
      <div className={`drawer-hero order-hero ${cancelled ? 'is-cancelled' : ''}`}>
        <OrderThumb order={order} products={products} size={56} />
        <div>
          <span className="eyebrow">Order {order.orderNo}</span>
          <h2>
            <button type="button" className="link-strong" onClick={() => open('customer', customerId)}>
              {order.customerName}
            </button>
          </h2>
          <p className={overdue ? 'overdue-text' : ''}>
            <Icon name={order.fulfilment === 'delivery' ? 'scooter' : 'bag'} size={15} />
            {order.fulfilment === 'delivery' ? 'Delivery' : 'Pickup'} · {dueLabel(order.dueAt)}
            {overdue ? ' · running late' : ''}
          </p>
          <div className="hero-pills">
            <OrderStatusPill status={order.status} fulfilment={order.fulfilment} />
            <PaymentPill status={order.paymentStatus} />
          </div>
        </div>
      </div>

      <div className="drawer-body">
        {isNew && (
          <div className="new-order-banner">
            <div>
              <strong>
                <Icon name="bell" size={17} /> New {order.source === 'website' ? 'website ' : ''}order
              </strong>
              <span>Accept it so the customer sees it is confirmed. Reject it if you cannot make it.</span>
            </div>
            <div className="new-order-actions">
              <Button icon="check" onClick={() => setStatus('accepted', `${order.orderNo} accepted`)} busy={busy === 'status'}>
                Accept order
              </Button>
              <Button variant="secondary" icon="xCircle" onClick={() => rejectOrder()} disabled={Boolean(busy)}>
                Reject
              </Button>
            </div>
          </div>
        )}
        {!cancelled && !isNew && (
          <div className="progress">
            <ol>
              {flow.map((key, i) => {
                const info = ORDER_STATUS[key];
                const state = i < stepIndex ? 'done' : i === stepIndex ? 'current' : 'todo';
                return (
                  <li key={key} className={state} style={{ '--step': info.color }}>
                    <button type="button" onClick={() => {
                      if (key === order.status) return;
                      const earlier = { accepted: 'confirmed', preparing: 'in_preparation', ready: 'ready' }[key];
                      if (i < stepIndex && isAdmin && earlier) void returnStage(earlier);
                      else void setStatus(key);
                    }} disabled={Boolean(busy)} title={i < stepIndex && isAdmin ? `Return to ${orderStepLabel(order, key)}` : orderStepLabel(order, key)}>
                      <span className="progress-icon">
                        <Icon name={state === 'done' ? 'check' : info.icon} size={17} />
                      </span>
                      <span className="progress-label">{orderStepLabel(order, key)}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
            {next && !order.stage && (
              <Button icon="arrowRight" onClick={() => setStatus(next)} busy={busy === 'status'} className="next-step">
                {nextStepAction(order) || `Move to ${orderStepLabel(order, next)}`}
              </Button>
            )}
          </div>
        )}
        {cancelled && (
          <div className="cancel-banner">
            <Icon name="xCircle" size={20} /> This order was cancelled.
            <Button variant="soft" icon="refresh" onClick={() => setStatus('accepted', 'Order restored')} busy={busy === 'status'}>
              Restore order
            </Button>
          </div>
        )}

        {!cancelled && !isNew && <ProductionPanel order={order} balance={balance} orderActions={data.orderActions} previousStages={data.previousStages} onReturnStage={returnStage} returnBusy={busy === 'status'} />}

        <div className="contact-actions">
          <LinkButton href={wa} icon="whatsapp" iconColor="#1fa855">
            WhatsApp update
          </LinkButton>
          <LinkButton href={telLink(order.phone)} icon="phone">
            Call
          </LinkButton>
          {order.fulfilment === 'delivery' && order.address && (
            <LinkButton href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(order.address)}`} icon="pin">
              Map
            </LinkButton>
          )}
        </div>

        <OrderMessage order={order} />

        <section className="order-items">
          {order.items.map((item) => (
            <article key={item._id} className="order-item">
              <OrderThumb item={item} products={products} size={44} />
              <div>
                <h4>
                  {item.quantity > 1 && <span className="qty">{item.quantity} ×</span>} {item.name}
                </h4>
                {item.quantity > 1 && <p className="muted small">{money(item.unitPrice)} each</p>}
              </div>
              <strong className="order-item-price">{money(item.unitPrice * item.quantity)}</strong>
              <div className="item-details">
                <dl className="item-specs">
                  {itemSpecs(item).map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd className={value === 'Eggless' ? 'eggless' : undefined}>
                        {value === 'Eggless' && <Icon name="eggless" size={14} />} {value}
                      </dd>
                    </div>
                  ))}
                  {item.designNote && (
                    <div className="wide">
                      <dt>Design the customer asked for</dt>
                      <dd>{item.designNote}</dd>
                    </div>
                  )}
                  {item.notes && (
                    <div className="wide">
                      <dt>Notes for the kitchen</dt>
                      <dd>{item.notes}</dd>
                    </div>
                  )}
                </dl>
                {item.messageOnCake && (
                  <p className="cake-message">
                    <span>Message on cake</span>“{item.messageOnCake}”
                  </p>
                )}
              </div>
            </article>
          ))}
        </section>

        <dl className="facts">
          <div>
            <dt>Occasion</dt>
            <dd>{OCCASIONS[order.occasion]}</dd>
          </div>
          <div>
            <dt>Came from</dt>
            <dd>{SOURCES[order.source]?.label || 'Direct'}</dd>
          </div>
          {order.fulfilment === 'delivery' && (
            <div className="fact-wide">
              <dt>Deliver to</dt>
              <dd>{order.address || 'No address yet'}</dd>
            </div>
          )}
          {order.lead && (
            <div>
              <dt>From lead</dt>
              <dd>
                <button type="button" className="link" onClick={() => open('lead', order.lead._id)}>
                  {order.lead.name}
                </button>
              </dd>
            </div>
          )}
        </dl>

        <OrderExtras order={order} />

        {(order.designNotes || order.referenceImage) && (
          <section className="design-box">
            <h4>Design notes</h4>
            {order.designNotes && <p>{order.designNotes}</p>}
            {order.referenceImage && (
              <a href={order.referenceImage} target="_blank" rel="noreferrer" className="ref-image">
                <img src={order.referenceImage} alt="Reference shared by the customer" loading="lazy" referrerPolicy="no-referrer" />
                <span>
                  <Icon name="external" size={14} /> Open reference picture
                </span>
              </a>
            )}
          </section>
        )}

        <section className="payments">
          <h4>Payments</h4>
          <dl className="bill">
            <div>
              <dt>Cakes</dt>
              <dd>{money(order.subtotal)}</dd>
            </div>
            {order.deliveryCharge > 0 && (
              <div>
                <dt>Delivery</dt>
                <dd>{money(order.deliveryCharge)}</dd>
              </div>
            )}
            {order.discount > 0 && (
              <div>
                <dt>Discount</dt>
                <dd>- {money(order.discount)}</dd>
              </div>
            )}
            {order.taxAmount > 0 && (
              <div>
                <dt>Tax</dt>
                <dd>{money(order.taxAmount)}</dd>
              </div>
            )}
            <div className="bill-total">
              <dt>Total</dt>
              <dd>{money(order.total)}</dd>
            </div>
            <div>
              <dt>Paid</dt>
              <dd>{money(order.amountPaid)}</dd>
            </div>
            <div className={balance > 0 ? 'bill-due' : 'bill-clear'}>
              <dt>Balance</dt>
              <dd>{balance > 0 ? money(balance) : 'All paid'}</dd>
            </div>
          </dl>
          {order.payments.length > 0 && (
            <ul className="payment-list">
              {order.payments.map((p) => (
                <li key={p._id}>
                  <span className="pay-method">{PAYMENT_METHODS[p.method]}</span>
                  <span className="pay-meta">
                    {p.note ? `${p.note} · ` : ''}
                    {formatDate(p.at)} {p.byName ? `· ${p.byName}` : ''}
                  </span>
                  <strong>{money(p.amount)}</strong>
                  {isAdmin && (
                    <button type="button" className="icon-btn danger small" onClick={() => removePayment(p)} aria-label="Remove payment" title="Remove payment">
                      <Icon name="x" size={14} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {balance > 0 && !cancelled && (
            <form className="pay-form" onSubmit={addPayment}>
              <input type="number" min="1" max={balance} step="1" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} aria-label="Amount received" required />
              <select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })} aria-label="Paid by">
                {Object.entries(PAYMENT_METHODS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              <input value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} placeholder="Note (optional)" maxLength={200} aria-label="Payment note" />
              <Button type="submit" icon="plus" busy={busy === 'pay'}>
                Record payment
              </Button>
            </form>
          )}
          {balance > 0 && !cancelled && order.phone && <AskBalance order={order} />}
        </section>

        <section className="timeline">
          <h4>History</h4>
          {order.stageHistory?.length > 0 ? (
            <StageHistory order={order} />
          ) : (
            <ul>
              {[...(order.statusHistory || [])].reverse().map((h, i) => (
                <li key={i}>
                  <span className="tl-dot" style={{ background: ORDER_STATUS[h.status]?.color }} />
                  <div>
                    <p>{orderStepLabel(order, h.status)}</p>
                    <span>
                      {h.byName ? `${h.byName} · ` : ''}
                      {timeAgo(h.at)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <footer className="drawer-foot">
        {isAdmin && (
          <Button variant="ghost-danger" icon="trash" onClick={remove} busy={busy === 'delete'}>
            Delete
          </Button>
        )}
        {!cancelled && order.status !== 'delivered' && (
          <Button variant="ghost" icon="xCircle" onClick={cancelOrder}>
            Cancel order
          </Button>
        )}
        <span className="spacer" />
        <Button variant="soft" icon="print" onClick={printTicket}>
          Kitchen ticket
        </Button>
        <Button variant="soft" icon="edit" onClick={() => editOrder(order)}>
          Edit
        </Button>
      </footer>

      <KitchenTicket order={order} settings={settings} money={money} />
    </Drawer>
  );
}
