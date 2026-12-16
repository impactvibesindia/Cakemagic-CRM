import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CustomerDrawer from '../features/customers/CustomerDrawer.jsx';
import CustomerForm from '../features/customers/CustomerForm.jsx';
import LeadDrawer from '../features/leads/LeadDrawer.jsx';
import LeadForm from '../features/leads/LeadForm.jsx';
import OrderDrawer from '../features/orders/OrderDrawer.jsx';
import OrderForm from '../features/orders/OrderForm.jsx';
import { api } from '../lib/api.js';
import { AppContext } from '../lib/appContext.js';
import { money } from '../lib/format.js';
import { useHashRoute } from '../lib/hooks.js';
import Care from '../pages/Care.jsx';
import Customers from '../pages/Customers.jsx';
import Dashboard from '../pages/Dashboard.jsx';
import Leads from '../pages/Leads.jsx';
import LeadSources from '../pages/LeadSources.jsx';
import Menu from '../pages/Menu.jsx';
import Orders from '../pages/Orders.jsx';
import Settings from '../pages/Settings.jsx';
import Team from '../pages/Team.jsx';
import Website from '../pages/Website.jsx';
import { Icon } from './Icon.jsx';
import Layout from './Layout.jsx';
import { Button, Modal } from './ui.jsx';

const PAGES = {
  dashboard: Dashboard,
  leads: Leads,
  orders: Orders,
  customers: Customers,
  care: Care,
  menu: Menu,
  sources: LeadSources,
  team: Team,
  website: Website,
  settings: Settings,
};

export default function AppShell({ user, fresh, onUserChange, onLoggedOut }) {
  const [route, navigate] = useHashRoute();
  const [settings, setSettings] = useState({ bakeryName: 'Cake Magic', currency: '₹', countryCode: '91', dailyCapacity: 15 });
  const [team, setTeam] = useState([]);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [version, setVersion] = useState(0);
  const [toasts, setToasts] = useState([]);
  const [confirmState, setConfirmState] = useState(null);
  const [drawer, setDrawer] = useState(null);
  const [form, setForm] = useState(null);
  const toastId = useRef(0);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  const toast = useCallback((message, tone = 'success') => {
    toastId.current += 1;
    const id = toastId.current;
    setToasts((list) => [...list, { id, message, tone }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 3800);
  }, []);

  const confirm = useCallback(
    (options) => new Promise((resolve) => setConfirmState({ ...options, resolve })),
    []
  );

  const reloadProducts = useCallback(() => {
    api.get('/products').then(({ products: list }) => setProducts(list)).catch(() => {});
  }, []);

  const reloadCategories = useCallback(() => {
    api.get('/categories').then(({ categories: list }) => setCategories(list)).catch(() => {});
  }, []);

  const reloadTeam = useCallback(() => {
    api.get('/users/options').then(({ users }) => setTeam(users)).catch(() => {});
  }, []);

  useEffect(() => {
    api.get('/settings').then(({ settings: s }) => setSettings(s)).catch(() => {});
    reloadTeam();
    reloadProducts();
    reloadCategories();
  }, [reloadProducts, reloadTeam, reloadCategories]);

  useEffect(() => {
    document.title = `${settings.bakeryName || 'Cake Magic'} CRM`;
  }, [settings.bakeryName]);

  // New website orders wait to be accepted. Check every 30 seconds and say when one arrives.
  const [newOrders, setNewOrders] = useState(0);
  const lastNewCount = useRef(null);
  useEffect(() => {
    let stopped = false;
    const check = () =>
      api
        .get('/orders?status=placed')
        .then(({ orders }) => {
          if (stopped) return;
          const count = orders.length;
          if (lastNewCount.current !== null && count > lastNewCount.current) {
            const newest = orders.reduce((a, b) => (new Date(b.createdAt) > new Date(a.createdAt) ? b : a));
            toast(count - lastNewCount.current === 1 ? `New order ${newest.orderNo} from ${newest.customerName}. Accept it in Orders.` : `${count - lastNewCount.current} new orders to accept.`);
            setVersion((v) => v + 1);
          }
          lastNewCount.current = count;
          setNewOrders(count);
        })
        .catch(() => {});
    check();
    const timer = setInterval(check, 30000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [version, toast]);

  const [notices, setNotices] = useState({ list: [], unread: 0 });
  const reloadNotices = useCallback(
    () => api.get('/notices').then(({ notices: list, unread }) => setNotices({ list, unread })).catch(() => {}),
    []
  );

  // Live updates: the server says what changed and the open screen reads it again.
  useEffect(() => {
    reloadNotices();
    let source;
    let timer;
    let retry;
    let opened = false;
    const again = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 350);
    };
    const connect = () => {
      source = new EventSource('/api/live');
      for (const type of ['lead', 'order', 'task']) source.addEventListener(type, again);
      source.addEventListener('notice', (e) => {
        reloadNotices();
        try {
          toast(JSON.parse(e.data).title, 'info');
        } catch {
          /* the bell still shows it */
        }
      });
      source.onopen = () => {
        // Back after a break: read everything once, in case something was missed.
        if (opened) {
          again();
          reloadNotices();
        }
        opened = true;
      };
      source.onerror = () => {
        if (source.readyState === EventSource.CLOSED) retry = setTimeout(connect, 10000);
      };
    };
    connect();
    return () => {
      source.close();
      clearTimeout(timer);
      clearTimeout(retry);
    };
  }, [refresh, reloadNotices, toast]);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      /* the session is dropped on this side anyway */
    }
    onLoggedOut();
  }, [onLoggedOut]);

  const value = useMemo(
    () => ({
      user,
      isAdmin: user.role === 'admin',
      settings,
      setSettings,
      team,
      reloadTeam,
      products,
      reloadProducts,
      categories,
      reloadCategories,
      categoryName: (key) => categories.find((c) => c.key === key)?.name || key,
      version,
      refresh,
      newOrders,
      notices,
      reloadNotices,
      toast,
      confirm,
      navigate,
      route,
      logout,
      onUserChange,
      money: (n) => money(n, settings.currency || '₹'),
      open: (type, id) => setDrawer({ type, id }),
      close: () => setDrawer(null),
      newLead: (initial) => setForm({ type: 'lead', initial }),
      editLead: (lead) => setForm({ type: 'lead', initial: lead, editing: true }),
      newOrder: (initial) => setForm({ type: 'order', initial }),
      editOrder: (order) => setForm({ type: 'order', initial: order, editing: true }),
      newCustomer: (initial) => setForm({ type: 'customer', initial }),
      editCustomer: (customer) => setForm({ type: 'customer', initial: customer, editing: true }),
    }),
    [user, settings, team, reloadTeam, products, reloadProducts, categories, reloadCategories, version, refresh, newOrders, notices, reloadNotices, toast, confirm, navigate, route, logout, onUserChange]
  );

  const Page = PAGES[route] || Dashboard;
  const closeForm = () => setForm(null);
  const afterSave = (type, record) => {
    setForm(null);
    refresh();
    if (record?._id) setDrawer({ type, id: record._id });
  };

  return (
    <AppContext.Provider value={value}>
      <Layout fresh={fresh}>
        <Page key={route} />
      </Layout>

      {drawer?.type === 'lead' && <LeadDrawer id={drawer.id} />}
      {drawer?.type === 'order' && <OrderDrawer id={drawer.id} />}
      {drawer?.type === 'customer' && <CustomerDrawer id={drawer.id} />}

      {form?.type === 'lead' && (
        <LeadForm initial={form.initial} editing={form.editing} onClose={closeForm} onSaved={(r) => afterSave('lead', r)} />
      )}
      {form?.type === 'order' && (
        <OrderForm initial={form.initial} editing={form.editing} onClose={closeForm} onSaved={(r) => afterSave('order', r)} />
      )}
      {form?.type === 'customer' && (
        <CustomerForm initial={form.initial} editing={form.editing} onClose={closeForm} onSaved={(r) => afterSave('customer', r)} />
      )}

      {confirmState && (
        <Modal
          title={confirmState.title}
          size="sm"
          onClose={() => {
            confirmState.resolve(false);
            setConfirmState(null);
          }}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  confirmState.resolve(false);
                  setConfirmState(null);
                }}
              >
                Keep it
              </Button>
              <Button
                variant={confirmState.danger ? 'danger' : 'primary'}
                onClick={() => {
                  confirmState.resolve(true);
                  setConfirmState(null);
                }}
              >
                {confirmState.confirmLabel || 'Yes'}
              </Button>
            </>
          }
        >
          <p className="confirm-text">{confirmState.message}</p>
        </Modal>
      )}

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.tone}`}>
            <Icon name={t.tone === 'error' ? 'alert' : t.tone === 'info' ? 'bell' : 'checkCircle'} size={18} />
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}
