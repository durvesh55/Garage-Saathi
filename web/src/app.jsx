import { useEffect, useState } from 'preact/hooks';
import { BranchDialog } from './components/branches.jsx';
import { Icon, Logo } from './components/icons.jsx';
import { Dialog, Empty, ErrorBox, Page, Toast } from './components/ui.jsx';
import { api, setSignedOutHandler } from './lib/api.js';
import { Session } from './lib/hooks.js';
import { navigate, setLeaveGuard, useRoute } from './lib/router.js';
import { useTheme } from './lib/theme.js';
import { BillDetail } from './screens/bill-detail.jsx';
import { BillEditor } from './screens/bill-editor.jsx';
import { Bills } from './screens/bills.jsx';
import { CustomerDetail } from './screens/customer-detail.jsx';
import { Customers } from './screens/customers.jsx';
import { Dashboard } from './screens/dashboard.jsx';
import { JobDetail } from './screens/job-detail.jsx';
import { JobEditor } from './screens/job-editor.jsx';
import { Jobs } from './screens/jobs.jsx';
import { Login } from './screens/login.jsx';
import { PriceBook } from './screens/price-book.jsx';
import { PublicBill, PublicEstimate } from './screens/public.jsx';
import { Reports } from './screens/reports.jsx';
import { ResetPassword } from './screens/reset.jsx';
import { Settings } from './screens/settings.jsx';

// section, label, icon, and who may see it
const NAV = [
  ['dashboard', 'Home', 'home', 'canManage'],
  ['jobs', 'Jobs', 'wrench'],
  ['bills', 'Bills', 'bill'],
  ['customers', 'Customers', 'people'],
  ['items', 'Price book', 'tag'],
  ['reports', 'Reports', 'chart', 'canManage'],
  ['settings', 'Settings', 'gear', 'isOwner'],
];
const ON_BOTTOM_BAR = 4; // the rest go under "More" on phones

function screenFor({ parts: [section, id, action], query }, session) {
  const allowed = NAV.find(([name]) => name === section);
  if (!allowed || (allowed[3] && !session[allowed[3]])) return <NotFound />;
  const customerId = query.get('customer');
  if (section === 'jobs') {
    if (id === 'new') return <JobEditor key="new" customerId={customerId} />;
    if (id && action === 'edit') return <JobEditor key={id} id={id} />;
    return id ? <JobDetail key={id} id={id} /> : <Jobs view={query.get('view')} stage={query.get('stage')} />;
  }
  if (section === 'bills') {
    if (id === 'new') return <BillEditor key="new" customerId={customerId} />;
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
  <Page title="Page not found"><Empty><a href="#/jobs">Go to jobs</a></Empty></Page>
);

export function App() {
  const route = useRoute();
  const [section, token = ''] = route.parts;
  // Customers open these from WhatsApp and have no account.
  if (section === 'estimate') return <PublicEstimate key={token} token={token} />;
  if (section === 'bill') return <PublicBill key={token} token={token} />;
  return <StaffApp route={route} />;
}

function StaffApp({ route }) {
  const [session, setSession] = useState(undefined); // undefined while checking
  const [error, setError] = useState(null);

  async function load() {
    setError(null);
    try {
      const { user } = await api.get('/auth/me');
      const { branch_id, settings, gst_rates, ai_helper } = await api.get('/settings');
      setSession({ user, branchId: branch_id, garage: settings, gstRates: gst_rates, aiHelper: ai_helper });
    } catch (problem) {
      if (problem.status === 401) setSession(null);
      else setError(problem);
    }
  }
  useEffect(() => {
    setSignedOutHandler(() => { setLeaveGuard(null); setSession(null); });
    load();
  }, []);

  const home = session && (session.user.role === 'technician' ? '/jobs' : '/dashboard');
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
      <Shell route={route} session={value}>
        {/* Switching branch starts every screen afresh. */}
        <div key={session.branchId}>{route.parts.length > 0 && screenFor(route, value)}</div>
      </Shell>
      <Toast />
    </Session.Provider>
  );
}

function Shell({ route: { parts: [section, id, action] }, session, children }) {
  const [theme, toggleTheme] = useTheme();
  const [dialog, setDialog] = useState(null);
  useEffect(() => setDialog(null), [section, id]);

  const links = NAV.filter(([, , , need]) => !need || session[need]);
  const rest = links.slice(ON_BOTTOM_BAR);
  const link = ([name, label, icon]) => (
    <a key={name} href={`#/${name}`} aria-current={section === name ? 'page' : undefined}><Icon name={icon} />{label}</a>
  );
  const branch = session.isOwner ? (
    <button class="branch" aria-label={`Branch: ${session.garage.name}. Switch or add`} onClick={() => setDialog('branches')}>
      <span>{session.garage.name}</span><Icon name="swap" />
    </button>
  ) : <span class="branch"><span>{session.garage.name}</span></span>;
  const themeButton = (
    <button class="plain" onClick={toggleTheme}>
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} />{theme === 'dark' ? 'Light colours' : 'Dark colours'}
    </button>
  );
  const signOut = <button class="plain" onClick={session.signOut}><Icon name="out" />Sign out</button>;
  // Editors have their own bar at the bottom, with the total and save button.
  const editing = id === 'new' || action === 'edit';

  return (
    <div class="shell">
      <aside class="side">
        <div class="brand"><Logo />Garage Saathi</div>
        {branch}
        <nav aria-label="Main">{links.map(link)}</nav>
        <div class="who">{session.user.name}</div>
        {themeButton}
        {signOut}
      </aside>
      <div class={editing ? undefined : 'with-nav'}>
        <header class="topbar"><Logo />{branch}</header>
        {children}
      </div>
      {!editing && (
        <nav class="bottom-nav" aria-label="Main">
          {links.slice(0, ON_BOTTOM_BAR).map(link)}
          <button
            aria-current={rest.some(([name]) => name === section) ? 'page' : undefined}
            onClick={() => setDialog('more')}
          >
            <Icon name="more" />More
          </button>
        </nav>
      )}
      {dialog === 'branches' && <BranchDialog onClose={() => setDialog(null)} />}
      {dialog === 'more' && (
        <Dialog title={session.user.name} onClose={() => setDialog(null)}>
          <div class="menu">
            {rest.map(([name, label, icon]) => (
              <a key={name} class="button plain" href={`#/${name}`} onClick={() => setDialog(null)}><Icon name={icon} />{label}</a>
            ))}
            {themeButton}
            {signOut}
          </div>
        </Dialog>
      )}
    </div>
  );
}
