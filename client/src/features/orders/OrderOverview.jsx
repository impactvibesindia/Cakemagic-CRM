import { Icon } from '../../components/Icon.jsx';
import { useApp } from '../../lib/appContext.js';
import { ACTIVE_ORDER } from '../../lib/constants.js';
import { pluralize } from '../../lib/format.js';
import '../../styles/order-overview.css';

export default function OrderOverview({ data, loading, error, filtered, listView, filters, onChoose, onClear }) {
  const { money, refresh } = useApp();
  // Do not show the previous filter's figures while a new result is loading or has failed.
  const summary = !loading && !error ? data?.summary : null;
  const number = (key) => summary ? summary[key].toLocaleString('en-IN') : '\u2014';
  const amount = (key) => summary ? money(summary[key]) : '\u2014';
  const cards = [
    { key: 'all', label: 'Total orders', value: number('orders'), icon: 'receipt', tone: 'brand',
      note: summary ? `${pluralize(summary.placed, 'new order')} to accept` : 'All matching orders',
      status: '', payment: '', selected: listView && !filters.status && !filters.payment },
    { key: 'pending', label: 'Pending fulfilment', value: number('pending'), icon: 'clock', tone: 'amber',
      note: summary ? `${summary.accepted} accepted \u00b7 ${summary.preparing} preparing \u00b7 ${summary.ready} ready` : 'New, accepted, preparing and ready',
      status: ACTIVE_ORDER.join(','), payment: '', selected: listView && filters.status === ACTIVE_ORDER.join(',') && !filters.payment },
    { key: 'completed', label: 'Delivered / picked up', value: number('completed'), icon: 'checkCircle', tone: 'green',
      note: summary ? `${summary.delivered} delivered \u00b7 ${summary.pickedUp} picked up` : 'Completed orders',
      status: 'delivered', payment: '', selected: listView && filters.status === 'delivered' && !filters.payment },
    { key: 'payment', label: 'Payment pending', value: amount('balance'), icon: 'wallet', tone: 'red',
      note: summary ? `${pluralize(summary.paymentPending, 'order')} \u00b7 ${summary.unpaid} unpaid \u00b7 ${summary.partial} part-paid` : 'Unpaid and part-paid orders',
      status: '', payment: 'pending', selected: listView && filters.payment === 'pending' && !filters.status },
  ];

  return (
    <section className="order-overview" aria-label="Order overview" aria-busy={loading}>
      <div className="order-overview-heading">
        <div><h2>Order overview</h2><span>{filtered ? 'Matching your search and list filters' : 'All orders \u00b7 all due dates'}</span></div>
        {loading ? <span className="order-overview-updating" role="status"><span className="spinner dark" /> Updating</span>
          : filtered ? <button type="button" className="link" onClick={onClear}>Clear filters <Icon name="x" size={13} /></button>
          : <span className="order-overview-hint">Select a card to view orders <Icon name="arrowRight" size={13} /></span>}
      </div>
      {error ? <div className="order-overview-error" role="alert"><Icon name="alert" size={17} /><span>Order overview could not load. {error.message}</span><button type="button" className="link" onClick={refresh}>Try again</button></div> : <>
        <div className="order-overview-cards">
          {cards.map((card) => <button type="button" key={card.key} className={`order-metric order-metric-${card.tone}${card.selected ? ' selected' : ''}`} disabled={!summary} onClick={() => onChoose(card.status, card.payment)} title={`Show ${card.label.toLowerCase()} in List view`}>
            <span className="order-metric-top"><span>{card.label}</span><span className="order-metric-icon"><Icon name={card.icon} size={19} /></span></span>
            <strong className={'order-metric-value' + (loading ? ' is-loading' : '')}>{card.value}</strong>
            <span className="order-metric-note">{card.note}</span>
          </button>)}
        </div>
        <div className="order-overview-footer">
          <div className="order-overview-money"><span>Order value <strong>{amount('orderValue')}</strong></span><span className="order-collected"><Icon name="checkCircle" size={14} /> Collected <strong>{amount('collected')}</strong></span></div>
          <div className="order-overview-flags">
            <span className={summary?.overdue ? 'has-overdue' : ''}><i />{number('overdue')} overdue</span>
            <span>{number('cancelled')} cancelled</span>
          </div>
        </div>
        <p className="order-overview-note">Pending includes new orders. Cancelled orders are excluded from payment totals.</p>
      </>}
    </section>
  );
}
