import { useEffect, useState } from 'preact/hooks';
import { BranchDialog } from './components/branches.jsx';
import { PhoneDialog } from './components/phone-dialog.jsx';
import { Icon } from './components/icons.jsx';
import { InstallButton } from './components/install-button.jsx';
import { LanguageButton } from './components/language-button.jsx';
import { Logo } from './components/logo.jsx';
import { Dialog, Empty, ErrorBox, notify, Page, Toast } from './components/ui.jsx';
import { offline, setSignedOutHandler } from './lib/api.js';
import { Session, useOffline } from './lib/hooks.js';
import { t } from './lib/i18n.js';
import { navigate, setLeaveGuard, useRoute } from './lib/router.js';
import { hideSplash } from './lib/splash.js';
import { useTheme } from './lib/theme.js';
import { CashBook } from './screens/cashbook.jsx';
import { BillDetail } from './screens/bill-detail.jsx';
import { BillEditor } from './screens/bill-editor.jsx';
import { Bills } from './screens/bills.jsx';
import { CustomerDetail } from './screens/customer-detail.jsx';
import { Customers } from './screens/customers.jsx';
import { Dashboard } from './screens/dashboard.jsx';
import { JobDetail } from './screens/job-detail.jsx';
import { JobEditor } from './screens/job-editor.jsx';
import { Jobs } from './screens/jobs.jsx';
import { Landing } from './screens/landing.jsx';
import { Login } from './screens/login.jsx';
import { PriceBook } from './screens/price-book.jsx';
import { Appointments } from './screens/appointments.jsx';
import { PublicBill, PublicEstimate } from './screens/public.jsx';
import { PublicBook, PublicTrack } from './screens/public-visit.jsx';
import { Reminders } from './screens/reminders.jsx';
import { Reports } from './screens/reports.jsx';
import { ResetPassword } from './screens/reset.jsx';
import { Settings } from './screens/settings.jsx';
import { Waiting } from './screens/waiting.jsx';

// section, label, icon, and who may see it
const NAV = [
  ['dashboard', 'Home', 'home', 'canManage'],
  ['jobs', 'Jobs', 'wrench'],
  ['bills', 'Bills', 'bill'],
  ['customers', 'Customers', 'people'],
  ['money', 'Cash book', 'wallet', 'canManage'],
  ['reminders', 'Reminders', 'bell', 'canManage'],
  ['items', 'Price book', 'tag'],
  ['reports', 'Reports', 'chart', 'canManage'],
  ['settings', 'Settings', 'gear', 'isOwner'],
];
const ON_BOTTOM_BAR = 4; // the rest go under "More" on phones

function screenFor({ parts: [section, id, action], query }, session) {
  // Opened from the Jobs page, so it has no entry of its own in the menu.
  if (section === 'appointments') return <Appointments />;
  if (section === 'waiting') return <Waiting />;
  // Not uploaded yet, so there is no full page for it. It can still be edited.
  if (id?.startsWith('-') && action !== 'edit') return <Waiting key={id} section={section} id={Number(id)} />;
  const allowed = NAV.find(([name]) => name === section);
  if (!allowed || (allowed[3] && !session[allowed[3]])) return <NotFound />;
  const customerId = query.get('customer');
  if (section === 'jobs') {
    if (id === 'new') return <JobEditor key="new" customerId={customerId} />;
    if (id && action === 'edit') return <JobEditor key={id} id={id} />;
    return id ? <JobDetail key={id} id={id} /> : <Jobs status={query.get('status') ?? ''} view={query.get('view')} />;
  }
  if (section === 'bills') {
    if (id === 'new') return <BillEditor key="new" customerId={customerId} />;
    if (id && action === 'edit') return <BillEditor key={id} id={id} />;
    return id ? <BillDetail key={id} id={id} /> : <Bills status={query.get('status') ?? ''} />;
  }
  if (section === 'customers') return id ? <CustomerDetail key={id} id={id} /> : <Customers />;
  if (section === 'items') return <PriceBook />;
  if (section === 'money') return <CashBook show={query.get('show')} />;
  if (section === 'reminders') return <Reminders show={query.get('show')} />;
  if (section === 'reports') return <Reports show={query.get('show')} />;
  if (section === 'settings') return <Settings />;
  return <Dashboard show={query.get('show')} />;
}

const NotFound = () => (
  <Page title="Page not found"><Empty><a href="#/jobs">Go to jobs</a></Empty></Page>
);

export function App() {
  const route = useRoute();
  const [section, token = ''] = route.parts;
  const isPublic = ['estimate', 'bill', 'track', 'book', 'welcome'].includes(section);
  useEffect(() => { if (isPublic) hideSplash(); }, [isPublic]);
  // Customers open these from WhatsApp and have no account.
  if (section === 'estimate') return <PublicEstimate key={token} token={token} />;
  if (section === 'bill') return <PublicBill key={token} token={token} />;
  if (section === 'track') return <PublicTrack key={token} token={token} />;
  if (section === 'book') return <PublicBook key={token} token={token} />;
  if (section === 'welcome') return <Landing />;
  return <StaffApp route={route} />;
}

function StaffApp({ route }) {
  const [session, setSession] = useState(undefined); // undefined while checking
  const [error, setError] = useState(null);

  async function load() {
    setError(null);
    try {
      const { user, settings: found } = await offline.loadSession();
      const { branch_id, settings, gst_rates, ai_helper, demo, whatsapp_login } = found;
      setSession({
        user, branchId: branch_id, garage: settings, gstRates: gst_rates, aiHelper: ai_helper, demo,
        whatsappLogin: whatsapp_login,
      });
    } catch (problem) {
      if (problem.status === 401) setSession(null);
      else setError(problem);
    }
  }
  useEffect(() => {
    setSignedOutHandler(() => { setLeaveGuard(null); setSession(null); });
    load();
    return offline.onUploaded((count) => notify(`${count} ${count === 1 ? 'entry' : 'entries'} uploaded`));
  }, []);

  // The opening screen lifts once the first real screen can be shown.
  const ready = session !== undefined || Boolean(error) || route.parts[0] === 'reset';
  useEffect(() => { if (ready) hideSplash(); }, [ready]);

  const home = session && (session.user.role === 'technician' ? '/jobs' : '/dashboard');
  useEffect(() => {
    if (home && [undefined, 'login', 'register'].includes(route.parts[0])) navigate(home, { replace: true });
  }, [home, route]);

  if (route.parts[0] === 'reset') {
    const leave = () => { navigate('/', { replace: true }); load(); };
    return <ResetPassword token={route.parts[1] ?? ''} onDone={leave} />;
  }
  // If the server cannot be reached, the front page can still be shown.
  if (error && !route.parts.length) return <Landing />;
  if (error) return <Empty><ErrorBox error={error} /><button onClick={load}>Try again</button></Empty>;
  if (session === undefined) return <Empty>Loading…</Empty>;
  if (!session) {
    const [page] = route.parts;
    if (!page) return <Landing />;
    const start = page === 'register' ? 'register' : 'signin';
    return <Login key={start} start={start} onSignedIn={async () => { await offline.signedIn(); await load(); }} />;
  }

  const value = {
    ...session,
    canManage: session.user.role !== 'technician',
    isOwner: session.user.role === 'owner',
    reloadGarage: load,
    setUser: (user) => setSession((old) => ({ ...old, user })),
    async signOut() {
      const { waiting, elsewhere } = offline.getStatus();
      if (waiting + elsewhere > 0) {
        const question = `${waiting + elsewhere} not uploaded yet. Signing out deletes them from this phone. Sign out anyway?`;
        if (!window.confirm(t(question))) return;
      }
      await offline.signOut();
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

/** Says when the server cannot be reached, and what has not uploaded yet. */
function Connection() {
  const { online, waiting, failed, elsewhere } = useOffline();
  if (online && !waiting && !elsewhere) return null;
  return (
    <div class={online && !failed ? 'connection' : 'connection warn'} role="status">
      {!online && <span>No internet. Showing what this phone last saved, which may be out of date.</span>}
      {waiting > 0 && <a href="#/waiting">{failed > 0 ? `${failed} could not be uploaded. Check them` : `${waiting} waiting to upload`}</a>}
      {elsewhere > 0 && <span>{elsewhere} waiting to upload in another branch. Switch to it to upload them.</span>}
    </div>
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
      <Icon name="shop" /><span>{session.garage.name}</span><Icon name="swap" />
    </button>
  ) : <span class="branch"><span>{session.garage.name}</span></span>;
  const themeLabel = theme === 'dark' ? 'Light colours' : 'Dark colours';
  const themeIcon = <Icon name={theme === 'dark' ? 'sun' : 'moon'} />;
  // Editors have their own bar at the bottom, with the total and save button.
  const editing = id === 'new' || action === 'edit';

  return (
    <div class={editing ? undefined : 'with-nav'}>
      {session.demo && <p class="demo-bar">Demo copy: what you add here is cleared when the server restarts.</p>}
      <header class="topbar">
        <a class="brand" href="#/" aria-label="Garage Saathi, home"><Logo size={44} /></a>
        <nav aria-label="Main">{links.map(link)}</nav>
        {branch}
        <LanguageButton class="wide-only" />
        <button class="wide-only" aria-label={themeLabel} title={themeLabel} onClick={toggleTheme}>{themeIcon}</button>
        {session.whatsappLogin && (
          <button class="wide-only" aria-label="Your WhatsApp number" title="Your WhatsApp number" onClick={() => setDialog('phone')}>
            <Icon name="send" />
          </button>
        )}
        <button class="wide-only" aria-label={`Sign out ${session.user.name}`} title={`Sign out ${session.user.name}`} onClick={session.signOut}>
          <Icon name="out" />
        </button>
      </header>
      <Connection />
      {children}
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
      {dialog === 'phone' && <PhoneDialog onClose={() => setDialog(null)} />}
      {dialog === 'more' && (
        <Dialog title={session.user.name} onClose={() => setDialog(null)}>
          <div class="menu">
            {rest.map(([name, label, icon]) => (
              <a key={name} class="button plain" href={`#/${name}`} onClick={() => setDialog(null)}><Icon name={icon} />{label}</a>
            ))}
            <InstallButton class="plain" />
            <LanguageButton class="plain" />
            <button class="plain" onClick={toggleTheme}>{themeIcon}{themeLabel}</button>
            {session.whatsappLogin && (
              <button class="plain" onClick={() => setDialog('phone')}><Icon name="send" />Your WhatsApp number</button>
            )}
            <button class="plain" onClick={session.signOut}><Icon name="out" />Sign out</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
