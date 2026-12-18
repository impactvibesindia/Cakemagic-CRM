import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon.jsx';
import { Button } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useApp } from '../../lib/appContext.js';
import { timeAgo } from '../../lib/format.js';

const WORDS = {
  waiting: 'Sending the order details to the customer on WhatsApp',
  sent: 'Order details sent to the customer on WhatsApp',
  delivered: 'Order details delivered to the customer on WhatsApp',
  read: 'The customer read the order details on WhatsApp',
  not_sent: 'The order details did not reach the customer on WhatsApp',
};

// Whether the customer got their order on WhatsApp, and sending it again.
export function OrderMessage({ order }) {
  const { settings, toast, refresh } = useApp();
  const [busy, setBusy] = useState(false);
  const [latest, setLatest] = useState(null);
  const info = latest?.id === order._id ? latest.whatsapp : order.whatsapp?.state ? order.whatsapp : null;
  const on = Boolean(settings.bot?.connectedAt) && settings.bot.orderMessages !== false;

  useEffect(() => { setLatest(null); }, [order._id, order.whatsapp?.at]);
  // Files have separate delivery callbacks; keep the open order's media result up to date.
  useEffect(() => {
    if (!['waiting', 'sent', 'delivered', 'read'].includes(info?.state)) return;
    let active = true;
    const load = () => api.get(`/orders/${order._id}/whatsapp`).then(result => { if (active && result.whatsapp?.state) setLatest({ id: order._id, whatsapp: result.whatsapp }); }).catch(() => {});
    void load();
    const timer = setInterval(load, 15000);
    return () => { active = false; clearInterval(timer); };
  }, [order._id, info?.state]);

  if (order.isDemo || !order.phone || (!info && (!on || order.status === 'cancelled' || order.status === 'delivered'))) return null;
  const bad = info?.state === 'not_sent';

  const send = async () => {
    setBusy(true);
    try {
      await api.post(`/orders/${order._id}/whatsapp`);
      toast('Sending the order details');
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`order-message ${info?.state || 'none'}`} role="status">
      <Icon name={bad ? 'alert' : 'whatsapp'} size={18} />
      <div>
        <strong>{info ? WORDS[info.state] : 'The order details were not sent to the customer on WhatsApp'}</strong>
        {bad && info.note && <span>{info.note}</span>}
        {info?.mediaNote && <span>{info.mediaNote}</span>}
        {info && !bad && <span>{timeAgo(info.at)}</span>}
      </div>
      {on && (bad || !info || (info.state !== 'waiting' && (order.customerAttachments?.length > 0 || order.remarks))) && order.status !== 'cancelled' && (
        <Button variant="secondary" size="sm" busy={busy} onClick={send}>
          {info ? 'Send again' : 'Send now'}
        </Button>
      )}
    </div>
  );
}
