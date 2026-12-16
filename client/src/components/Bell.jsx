import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useApp } from '../lib/appContext.js';
import { timeAgo } from '../lib/format.js';
import { Icon } from './Icon.jsx';

// New leads, orders and cakes given to this person. Arrives live (AppShell) and stays until read.
export default function Bell() {
  const { notices, reloadNotices, open, navigate, user, onUserChange, toast } = useApp();
  const [shown, setShown] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!shown) return undefined;
    const close = (e) => !ref.current?.contains(e.target) && setShown(false);
    const onKey = (e) => e.key === 'Escape' && setShown(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [shown]);

  const read = (id) => api.post('/notices/read', id ? { id } : {}).then(reloadNotices).catch(() => {});
  const go = (notice) => {
    setShown(false);
    if (!notice.readAt) read(notice._id);
    if (notice.ref?.type === 'task') navigate('care');
    else if (notice.ref?.id) open(notice.ref.type, notice.ref.id);
  };
  const setAvailable = async (available) => {
    try {
      const { user: saved } = await api.patch('/users/me/available', { available });
      onUserChange({ ...user, ...saved });
      toast(available ? 'New leads come to you again' : 'New leads go to the others');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="bell" ref={ref}>
      <button type="button" className="icon-btn bordered" onClick={() => setShown((v) => !v)} aria-expanded={shown} aria-label={notices.unread ? `${notices.unread} new notifications` : 'Notifications'} title="Notifications">
        <Icon name="bell" size={18} />
        {notices.unread > 0 && <b>{notices.unread > 99 ? '99+' : notices.unread}</b>}
      </button>
      {shown && (
        <div className="bell-pop" role="dialog" aria-label="Notifications">
          <header>
            <strong>Notifications</strong>
            {notices.unread > 0 && (
              <button type="button" className="link" onClick={() => read()}>
                Mark all as read
              </button>
            )}
          </header>
          <ul>
            {notices.list.map((notice) => (
              <li key={notice._id}>
                <button type="button" className={notice.readAt ? '' : 'unread'} onClick={() => go(notice)}>
                  <strong>{notice.title}</strong>
                  {notice.body && <span>{notice.body}</span>}
                  <small>{timeAgo(notice.createdAt)}</small>
                </button>
              </li>
            ))}
            {notices.list.length === 0 && <li className="bell-empty">New leads and orders given to you show here.</li>}
          </ul>
          <footer>
            <label>
              <input type="checkbox" checked={user.available !== false} onChange={(e) => setAvailable(e.target.checked)} />
              Send me new leads
            </label>
          </footer>
        </div>
      )}
    </div>
  );
}
