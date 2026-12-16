import { useEffect, useState } from 'preact/hooks';
import { LanguageButton } from '../components/language-button.jsx';
import { Totals } from '../components/totals.jsx';
import { ActionForm, ErrorBox, Field, Loaded, RegNo, StatusTag } from '../components/ui.jsx';
import { UpiBox } from '../components/upi-box.jsx';
import { LineList } from '../components/work-form.jsx';
import { api } from '../lib/api.js';
import { money, showDate } from '../lib/format.js';
import { useAction, useLoad } from '../lib/hooks.js';

// What customers see from their WhatsApp links, without an account.

export function Sheet({ title, garage, children }) {
  useEffect(() => { document.title = `${title} · ${garage.name}`; }, []);
  return (
    <main class="public">
      <header class="letterhead">
        <h1>{garage.name}</h1>
        {garage.address && <p class="sub pre">{garage.address}</p>}
        {garage.phone && <p><a href={`tel:${garage.phone.replace(/[\s-]/g, '')}`}>Call {garage.phone}</a></p>}
        <LanguageButton class="on-frame" />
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
          {estimate.photos.length > 0 && (
            <section class="card pad">
              <h2>Photos from the garage</h2>
              <ul class="photos">
                {estimate.photos.map((photo) => (
                  <li key={photo.id}>
                    <a href={`/api/public/estimates/${token}/photos/${photo.id}`} target="_blank" rel="noopener">
                      <img src={`/api/public/estimates/${token}/photos/${photo.id}`} alt={photo.caption || 'Photo of your vehicle'} />
                    </a>
                    <span class="sub">{photo.caption}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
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

function Rating({ token, rating, onSaved }) {
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const action = useAction(async () => {
    if (!stars) throw new Error('Choose the number of stars');
    await api.post(`/public/bills/${token}/feedback`, { rating: stars, comment });
    onSaved();
  });
  if (rating) return <p class="verdict good" role="status">You rated this visit {rating} out of 5. Thank you!</p>;
  return (
    <ActionForm class="card pad" action={action}>
      <h2>How was your visit?</h2>
      <div class="stars" role="group" aria-label="Stars out of 5">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            type="button" key={n} class={n <= stars ? 'on' : ''} aria-pressed={n === stars}
            aria-label={`${n} ${n === 1 ? 'star' : 'stars'}`} onClick={() => { setStars(n); action.clearError(); }}
          >
            ★
          </button>
        ))}
      </div>
      <Field label="Anything to tell the garage? (optional)">
        <textarea rows="2" maxLength="500" value={comment} onInput={(e) => setComment(e.currentTarget.value)} />
      </Field>
      <ErrorBox error={action.error} />
      <button class="primary wide" disabled={action.busy}>Send rating</button>
    </ActionForm>
  );
}

export function PublicBill({ token }) {
  const state = useLoad(() => api.get(`/public/bills/${token}`), [token]);
  return (
    <Loaded state={state}>
      {({ bill, upi, rating }) => (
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
          {bill.status !== 'cancelled' && <Rating token={token} rating={rating} onSaved={state.reload} />}
        </Sheet>
      )}
    </Loaded>
  );
}
