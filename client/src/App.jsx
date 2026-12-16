import { useEffect, useState } from 'react';
import AppShell from './components/AppShell.jsx';
import { Loading } from './components/ui.jsx';
import { api, setUnauthorizedHandler } from './lib/api.js';
import Enquiry from './pages/Enquiry.jsx';
import Login from './pages/Login.jsx';

// The public enquiry form needs no login.
const isEnquiryPage = window.location.pathname.replace(/\/+$/, '') === '/enquiry';

function Workspace() {
  const [auth, setAuth] = useState({ status: 'checking', user: null, fresh: false });

  useEffect(() => {
    setUnauthorizedHandler(() => setAuth({ status: 'out', user: null, fresh: false }));
    api
      .get('/auth/me')
      .then(({ user }) => setAuth({ status: 'in', user, fresh: false }))
      .catch(() => setAuth({ status: 'out', user: null, fresh: false }));
  }, []);

  if (auth.status === 'checking') {
    return (
      <div className="boot">
        <Loading text="Opening Cake Magic…" />
      </div>
    );
  }

  if (auth.status === 'out') {
    return <Login onEntered={(user) => setAuth({ status: 'in', user, fresh: true })} />;
  }

  return (
    <AppShell
      user={auth.user}
      fresh={auth.fresh}
      onUserChange={(user) => setAuth((a) => ({ ...a, user }))}
      onLoggedOut={() => setAuth({ status: 'out', user: null, fresh: false })}
    />
  );
}

export default function App() {
  return isEnquiryPage ? <Enquiry /> : <Workspace />;
}
