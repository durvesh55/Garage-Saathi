import { useEffect, useState } from 'preact/hooks';
import { Empty, ErrorBox, Page, Toast } from './components/ui.jsx';
import { api, setSignedOutHandler } from './lib/api.js';
import { Session } from './lib/hooks.js';
import { navigate, setLeaveGuard, useRoute } from './lib/router.js';
import { BillDetail } from './screens/bill-detail.jsx';
import { BillEditor } from './screens/bill-editor.jsx';
import { Bills } from './screens/bills.jsx';
import { CustomerDetail } from './screens/customer-detail.jsx';
import { Customers } from './screens/customers.jsx';
import { Dashboard } from './screens/dashboard.jsx';
import { Login } from './screens/login.jsx';
import { PriceBook } from './screens/price-book.jsx';
import { Reports } from './screens/reports.jsx';
import { ResetPassword } from './screens/reset.jsx';
import { Settings } from './screens/settings.jsx';

const NAV = [
  ['dashboard', 'Home', 'canManage'],
  ['bills', 'Bills'],
  ['customers', 'Customers'],
  ['items', 'Price book'],
  ['reports', 'Reports', 'canManage'],
  ['settings', 'Settings', 'isOwner'],
];

function screenFor({ parts: [section, id, action], query }, session) {
  const allowed = NAV.find(([name]) => name === section);
  if (!allowed || (allowed[2] && !session[allowed[2]])) return <NotFound />;
  if (section === 'bills') {
    if (id === 'new') return <BillEditor key="new" customerId={query.get('customer')} />;
    if (id && action === 'edit') return <BillEditor key={id} id={id} />;
    return id ? <BillDetail key={id} id={id} /> : <Bills status={query.get('status') ?? ''} />;
  }
  if (section === 'customers') return id ? <CustomerDetail key={id} id={id} /> : <Customers />;
  if (section === 'items') return <PriceBook />;
  if (section === 'reports') return <Reports />;
  if (section === 'settings') return <Settings />;
  return <Dashboard />;
}

const NotFound = () => (
  <Page title="Page not found"><Empty><a href="#/bills">Go to bills</a></Empty></Page>
);

export function App() {
  const route = useRoute();
  const [session, setSession] = useState(undefined); // undefined while checking
  const [error, setError] = useState(null);

  async function load() {
    setError(null);
    try {
      const { user } = await api.get('/auth/me');
      const { settings, gst_rates } = await api.get('/settings');
      setSession({ user, garage: settings, gstRates: gst_rates });
    } catch (problem) {
      if (problem.status === 401) setSession(null);
      else setError(problem);
    }
  }
  useEffect(() => {
    setSignedOutHandler(() => { setLeaveGuard(null); setSession(null); });
    load();
  }, []);

  const home = session && (session.user.role === 'technician' ? '/bills' : '/dashboard');
  useEffect(() => {
    if (home && !route.parts.length) navigate(home, { replace: true });
  }, [home, route]);

  if (route.parts[0] === 'reset') {
    const leave = () => { navigate('/', { replace: true }); load(); };
    return <ResetPassword token={route.parts[1] ?? ''} onDone={leave} />;
  }
  if (error) return <Empty><ErrorBox error={error} /><button onClick={load}>Try again</button></Empty>;
  if (session === undefined) return <Empty>Loading…</Empty>;
  if (!session) return <Login onSignedIn={load} />;

  const value = {
    ...session,
    canManage: session.user.role !== 'technician',
    isOwner: session.user.role === 'owner',
    reloadGarage: load,
    async signOut() {
      await api.post('/auth/logout').catch(() => {});
      setSession(null);
      navigate('/');
    },
  };
  return (
    <Session.Provider value={value}>
      <div class="shell">
        <header class="topbar">
          <span class="garage">{session.garage.name}</span>
          <span class="who">{session.user.name}</span>
          <button class="plain" onClick={value.signOut}>Sign out</button>
        </header>
        <nav class="tabs" aria-label="Main">
          {NAV.filter(([, , need]) => !need || value[need]).map(([name, label]) => (
            <a key={name} href={`#/${name}`} aria-current={route.parts[0] === name ? 'page' : undefined}>
              {label}
            </a>
          ))}
        </nav>
        {route.parts.length > 0 && screenFor(route, value)}
      </div>
      <Toast />
    </Session.Provider>
  );
}
