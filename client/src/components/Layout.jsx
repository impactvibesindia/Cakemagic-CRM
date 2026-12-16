import { useEffect, useRef, useState } from 'react';
import { useApp } from '../lib/appContext.js';
import Bell from './Bell.jsx';
import { Wordmark } from './Brand.jsx';
import { Icon } from './Icon.jsx';
import { Avatar } from './ui.jsx';

const NAV = [
  {
    title: 'Sales',
    items: [
      { route: 'dashboard', label: 'Dashboard', icon: 'board' },
      { route: 'leads', label: 'Leads', icon: 'sparkles' },
      { route: 'orders', label: 'Orders', icon: 'receipt' },
      { route: 'customers', label: 'Customers', icon: 'users' },
      { route: 'care', label: 'Customer care', icon: 'heart' },
    ],
  },
  {
    title: 'Bakery',
    items: [
      { route: 'menu', label: 'Cake menu', icon: 'cake' },
      { route: 'website', label: 'Website', icon: 'store', admin: true },
      { route: 'sources', label: 'Lead sources', icon: 'globe' },
    ],
  },
  {
    title: 'Admin',
    items: [
      { route: 'team', label: 'Team', icon: 'users', admin: true },
      { route: 'settings', label: 'Settings', icon: 'settings' },
    ],
  },
];

const TITLES = Object.fromEntries(NAV.flatMap((g) => g.items.map((i) => [i.route, i.label])));

function CreateMenu() {
  const { newOrder, newLead, newCustomer } = useApp();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (!ref.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (fn) => {
    setOpen(false);
    fn();
  };

  return (
    <div className="create-menu" ref={ref}>
      <button type="button" className="btn btn-primary" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Icon name="plus" size={16} />
        <span>Create</span>
        <Icon name="chevronDown" size={14} />
      </button>
      {open && (
        <div className="menu-pop" role="menu">
          <button type="button" role="menuitem" onClick={() => pick(() => newOrder())}>
            <Icon name="receipt" size={16} />
            <span>
              New order <small>Take a cake order</small>
            </span>
          </button>
          <button type="button" role="menuitem" onClick={() => pick(() => newLead())}>
            <Icon name="sparkles" size={16} />
            <span>
              New lead <small>Log an enquiry</small>
            </span>
          </button>
          <button type="button" role="menuitem" onClick={() => pick(() => newCustomer())}>
            <Icon name="user" size={16} />
            <span>
              New customer <small>Add someone to your list</small>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}

export default function Layout({ children, fresh }) {
  const { route, navigate, user, isAdmin, logout, settings, newOrders } = useApp();
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [route]);

  return (
    <div className={`shell ${fresh ? 'shell-enter' : ''}`}>
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <Wordmark name={settings.bakeryName || 'Cake Magic'} size={30} />
        </div>

        <nav className="nav">
          {NAV.map((group) => {
            const items = group.items.filter((item) => !item.admin || isAdmin);
            if (!items.length) return null;
            return (
              <div key={group.title} className="nav-group">
                <span className="nav-title">{group.title}</span>
                {items.map((item) => (
                  <a
                    key={item.route}
                    href={`#/${item.route}`}
                    className={route === item.route ? 'active' : ''}
                    aria-current={route === item.route ? 'page' : undefined}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(item.route);
                    }}
                  >
                    <Icon name={item.icon} size={17} />
                    <span>{item.label}</span>
                    {item.route === 'orders' && newOrders > 0 && (
                      <b className="nav-badge" title={`${newOrders} new order${newOrders === 1 ? '' : 's'} to accept`}>
                        {newOrders}
                      </b>
                    )}
                  </a>
                ))}
              </div>
            );
          })}
        </nav>

        <div className="sidebar-user">
          <Avatar name={user.name} size={32} />
          <div>
            <strong>{user.name}</strong>
            <span>{user.role === 'admin' ? 'Administrator' : 'Team member'}</span>
          </div>
          <button type="button" className="icon-btn on-dark" onClick={logout} aria-label="Sign out" title="Sign out">
            <Icon name="logout" size={17} />
          </button>
        </div>
      </aside>
      {open && <div className="sidebar-scrim" onClick={() => setOpen(false)} />}

      <div className="main">
        <header className="topbar">
          <button type="button" className="icon-btn menu-btn" onClick={() => setOpen(true)} aria-label="Open menu">
            <Icon name="menu" size={19} />
          </button>
          <div className="topbar-title">{TITLES[route] || 'Dashboard'}</div>
          <span className="topbar-date">
            {new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
          </span>
          <Bell />
          <CreateMenu />
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}
