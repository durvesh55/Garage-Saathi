import { useEffect } from 'preact/hooks';
import { Totals } from '../components/totals.jsx';
import { ErrorBox, Loaded, RegNo, StatusTag } from '../components/ui.jsx';
import { UpiBox } from '../components/upi-box.jsx';
import { LineList } from '../components/work-form.jsx';
import { api } from '../lib/api.js';
import { money, showDate } from '../lib/format.js';
import { useAction, useLoad } from '../lib/hooks.js';

// What customers see from their WhatsApp links, without an account.

function Sheet({ title, garage, children }) {
  useEffect(() => { document.title = `${title} · ${garage.name}`; }, []);
  return (
    <main class="public">
      <header class="letterhead">
        <h1>{garage.name}</h1>
        {garage.address && <p class="sub pre">{garage.address}</p>}
        {garage.phone && <p><a href={`tel:${garage.phone.replace(/[\s-]/g, '')}`}>Call {garage.phone}</a></p>}
      </header>
      {children}
    </main>
  );
}

export function PublicEstimate({ token }) {
  const state = useLoad(() => api.get(`/public/estimates/${token}`), [token]);
  const decide = useAction(async (decision) => {
    try {
      await api.post(`/public/estimates/${token}`, { decision, version: state.data.estimate.version });
    } finally {
      state.reload();
    }
  });
  return (
    <Loaded state={state}>
      {({ estimate }) => (
        <Sheet title="Estimate" garage={estimate.garage}>
          <section class="card pad">
            <h2>Estimate for {estimate.customer_name}</h2>
            <div><RegNo regNo={estimate.vehicle_reg_no} large /></div>
            {estimate.complaint && <p class="pre sub">{estimate.complaint}</p>}
          </section>
          <LineList lines={estimate.lines} />
          <section class="card pad"><Totals bill={estimate.totals} /></section>
          <ErrorBox error={decide.error} />
          {estimate.status === 'sent' && (
            <>
              <p class="sub">Work starts after you approve. If anything changes, the garage will ask you again.</p>
              <div class="decide">
                <button disabled={decide.busy} onClick={() => decide.run('declined')}>Decline</button>
                <button class="primary" disabled={decide.busy} onClick={() => decide.run('approved')}>
                  Approve {money(estimate.totals.grand_total)}
                </button>
              </div>
            </>
          )}
          {estimate.status === 'approved' && <p class="verdict good" role="status">You approved this estimate. Thank you!</p>}
          {estimate.status === 'declined' && (
            <p class="verdict no" role="status">You declined this estimate. Call the garage if you change your mind.</p>
          )}
        </Sheet>
      )}
    </Loaded>
  );
}

export function PublicBill({ token }) {
  const state = useLoad(() => api.get(`/public/bills/${token}`), [token]);
  return (
    <Loaded state={state}>
      {({ bill, upi }) => (
        <Sheet title={`Bill ${bill.bill_no}`} garage={bill.garage}>
          <section class="card pad">
            <div class="section-head">
              <div><h2>{bill.customer_name}</h2><p class="sub">{bill.bill_no} · {showDate(bill.bill_date)}</p></div>
              <StatusTag status={bill.status} />
            </div>
            {bill.vehicle_reg_no && <div><RegNo regNo={bill.vehicle_reg_no} large /></div>}
          </section>
          <LineList lines={bill.lines} />
          <section class="card pad">
            <Totals bill={bill} />
            {bill.paid_total > 0 && bill.status !== 'cancelled' && (
              <dl class="totals">
                <div><dt>Paid</dt><dd>{money(bill.paid_total)}</dd></div>
                {bill.balance > 0 && <div class="grand"><dt>Balance due</dt><dd>{money(bill.balance)}</dd></div>}
              </dl>
            )}
          </section>
          {upi && (
            <section class="card pad">
              <UpiBox upi={upi} amount={bill.balance} />
              <a class="button primary wide narrow-only" href={upi.link}>Pay with a UPI app</a>
              <p class="sub">The garage marks the bill paid once they see the money, so this page may not change straight away.</p>
            </section>
          )}
          {bill.status === 'paid' && <p class="verdict good">Fully paid. Thank you!</p>}
          <a class="button wide" href={`/b/${token}`} target="_blank">Open PDF</a>
        </Sheet>
      )}
    </Loaded>
  );
}
