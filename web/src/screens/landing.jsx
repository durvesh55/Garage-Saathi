import { useEffect, useRef } from 'preact/hooks';
import { InstallButton } from '../components/install-button.jsx';
import { LanguageButton } from '../components/language-button.jsx';
import { Icon } from '../components/icons.jsx';
import { Logo, TAGLINE } from '../components/logo.jsx';
import { Browser, Phone } from '../components/screens.jsx';
import { ThemeButton } from '../components/theme-button.jsx';

// The public front page. Only list what the app really does.

const GARAGES = [
  'Multi-brand workshop', 'Two-wheeler service', 'Car service and repair', 'Tyre and alignment',
  'AC and electrical', 'Battery and EV', 'Body shop and denting', 'Detailing and car wash',
  'Auto-rickshaw garage', 'Commercial vehicles', 'Parts counter',
];

// icon, tint, title, text
const FEATURES = [
  ['wrench', '', 'Job cards', 'Note the complaint, the odometer and who is doing the work. See which vehicles are waiting, in progress or ready.'],
  ['bill', 'warm', 'GST bills', 'CGST, SGST and IGST are worked out for you. Add parts, labour and a discount, then share a clean PDF.'],
  ['people', '', 'Customers and vehicles', 'Every vehicle and every past bill under one name, so you know the history as the customer walks in.'],
  ['part', 'warm', 'Parts and stock', 'Stock goes down when you issue a bill. Low stock shows on your home screen before you run out.'],
  ['chart', '', 'Reports', 'What you billed, what you collected, the GST for the month and who still owes you.'],
  ['send', 'good', 'WhatsApp', 'Estimates, “your vehicle is ready” and bills open in WhatsApp with the message already written.'],
];

// tint, icon, title, text, points
const STEPS = [
  ['', 'car', 'Check in', 'Pick the customer and vehicle, or add them in seconds, and write down the complaint.', ['Quick search', 'Past bills']],
  ['warm', 'table', 'Get a yes', 'Send the estimate. The customer opens a link and approves it before work starts.', ['One-tap approval', 'No account needed']],
  ['violet', 'wrench', 'Do the work', 'Give the job to a technician and move it along from waiting to ready.', ['Job board', 'Technician sign-in']],
  ['good', 'wallet', 'Get paid', 'Turn the job into a bill with a UPI code for the exact amount, and record the payment.', ['UPI code', 'Part payments']],
];

// Plain facts about what is in the app.
const STATS = [['6', 'reports, with a file for Tally'], ['3', 'kinds of sign-in'], ['1 tap', 'to WhatsApp'], ['UPI', 'code on every bill']];

const ALSO = [
  'Several branches under one sign-in', 'Separate sign-ins for managers and technicians',
  'A log of every change to a bill', 'Export for Tally and your accountant',
  'Dark colours for night work', 'Discounts by rupee or percent',
];

const QUESTIONS = [
  ['Do I need a GST number?', 'No. Leave the GST number empty in Settings and your bills are made without GST. You can add your number later.'],
  ['Can customers pay from the bill?', 'The bill shows a UPI code for the exact amount, which works with Google Pay, PhonePe, Paytm and other UPI apps. The money goes straight to your own UPI ID. You check that it has arrived and mark the bill as paid.'],
  ['Does it send WhatsApp messages by itself?', 'WhatsApp opens with the message and link ready, and you press send. That way it goes from your own number.'],
  ['Can my technicians see my earnings?', 'Technicians do not see reports or the home screen totals. Those are for owners and managers. They can still open bills to do their work.'],
  ['Does it work on a phone?', 'Yes, in the phone’s browser. Every screen is laid out for phones as well as computers. You need an internet connection.'],
];

const Start = () => <a class="button dark" href="#/register">Start your garage<Icon name="arrow" /></a>;
const Ticks = ({ items }) => (
  <ul class="ticks">{items.map((text) => <li key={text}><Icon name="check" />{text}</li>)}</ul>
);

const Chat = () => (
  <div class="card chat" role="img" aria-label="Example of a bill sent to a customer on WhatsApp">
    <div class="chat-head"><span class="avatar">RK</span><div><b>Rahul K.</b><span class="sub">MH 12 AB 1234</span></div></div>
    <p>Is my car ready?</p>
    <p class="ours">Yes! Here is your bill from Demo Motors.</p>
    <div class="ours slip">
      <b>GS/26-27/0042</b>
      <span>Brake pad set <i>₹1,450.00</i></span>
      <span>Fitting <i>₹350.00</i></span>
      <span>GST 18% <i>₹324.00</i></span>
      <strong>Total <i>₹2,124.00</i></strong>
    </div>
    <p>Paid by UPI, thank you</p>
  </div>
);

export function Landing() {
  const page = useRef();
  useEffect(() => { document.title = `Garage Saathi · ${TAGLINE}`; }, []);
  // The address after "#" belongs to the app's own pages, so these scroll instead.
  const go = (id) => () => page.current.querySelector(`#${id}`).scrollIntoView();

  return (
    <div class="site" ref={page}>
      <header class="site-bar">
        <a class="brand" href="#/" aria-label="Garage Saathi, home"><Logo size={46} /></a>
        <nav aria-label="On this page">
          <button class="plain" onClick={go('features')}>Features</button>
          <button class="plain" onClick={go('steps')}>How it works</button>
          <button class="plain" onClick={go('questions')}>Questions</button>
        </nav>
        <LanguageButton class="plain" />
        <ThemeButton />
        <a class="button plain" href="#/login">Sign in</a>
        <a class="button dark from-tablet" href="#/register">Start your garage</a>
      </header>

      <main>
        <section class="hero glow">
          <p class="pill"><b>{TAGLINE}</b></p>
          <h1>Run your garage.<br /><span class="marked">Skip the paperwork.</span></h1>
          <p class="lead">Job cards, GST bills, UPI payments and spare parts in one place, on your computer and your phone.</p>
          <div class="actions"><Start /><InstallButton /><button onClick={go('steps')}>See how it works</button></div>
          <div class="devices"><Browser /><Phone show="home" /></div>
        </section>

        <section class="centre" id="garages">
          <h2>Built for every kind of garage</h2>
          <ul class="chips">{GARAGES.map((name) => <li key={name}>{name}</li>)}</ul>
        </section>

        <section class="band stats" aria-label="At a glance">
          <ul>
            {STATS.map(([figure, label]) => <li key={label}><b>{figure}</b><span>{label}</span></li>)}
          </ul>
        </section>

        <section class="dots" id="features">
          <div class="split-head">
            <div><p class="eyebrow">All in one</p><h2>Everything in one place</h2></div>
            <p class="lead">No register, no spreadsheet and no calculator. What you enter once on the job card carries through to the bill and the reports.</p>
          </div>
          <ul class="cards three">
            {FEATURES.map(([icon, tint, title, text]) => (
              <li key={title} class="card">
                <div class="named"><span class={`tile ${tint}`}><Icon name={icon} /></span><h3>{title}</h3></div>
                <p>{text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="steps" class="centre">
          <p class="eyebrow">Simple process</p>
          <h2>From key drop to drive away</h2>
          <p class="lead">Four steps, the way your garage already works.</p>
          <ol class="cards four">
            {STEPS.map(([tint, icon, title, text, points], i) => (
              <li key={title} class={`card step ${tint}`}>
                <span class="big-no" aria-hidden="true">0{i + 1}</span>
                <h3><span class="hide">Step {i + 1}: </span>{title}</h3>
                <p>{text}</p>
                <ul>{points.map((point) => <li key={point}><Icon name="check" />{point}</li>)}</ul>
              </li>
            ))}
          </ol>
        </section>

        <section class="dots">
          <div class="pair">
            <Chat />
            <div>
              <p class="eyebrow">WhatsApp first</p>
              <h2>Bills go out on WhatsApp</h2>
              <p class="lead">Your customer already uses it. They get a link to the bill, with a PDF to keep and a UPI code to pay.</p>
              <Ticks
                items={[
                  'Your garage’s name, address and GST number on the bill',
                  'The exact amount is filled in when they scan to pay',
                  'Unpaid and part-paid bills stay on your list',
                ]}
              />
            </div>
          </div>
        </section>

        <section class="band">
          <div class="pair">
            <div>
              <h2>Made for the way a workshop runs</h2>
              <ul class="arrows">{ALSO.map((text) => <li key={text}>{text}</li>)}</ul>
            </div>
            <div class="stage clear"><Phone show="home" /></div>
          </div>
        </section>

        <section>
          <div class="pair">
            <div>
              <p class="eyebrow">Made simple</p>
              <h2>If you can use a phone, you can run Garage Saathi</h2>
              <p class="lead">Plain words, big buttons, and the numbers you care about first. Update a job from beside the car.</p>
              <Ticks
                items={[
                  'Nothing to install: it opens in the browser',
                  'Each technician signs in and moves their own jobs along',
                  'The same screens on the counter computer',
                ]}
              />
              <Start />
            </div>
            <div class="stage glow"><Phone show="jobs" /></div>
          </div>
        </section>

        <section class="dots" id="questions">
          <div class="narrow">
            <p class="eyebrow">Questions</p>
            <h2>Common questions</h2>
            <div class="faq">
              {QUESTIONS.map(([question, answer], i) => (
                <details key={question} open={i === 0}><summary>{question}</summary><p>{answer}</p></details>
              ))}
            </div>
          </div>
        </section>

        <section class="band centre">
          <h2>Get started in 60 seconds</h2>
          <p class="lead">Add your garage, a few prices and your first customer.</p>
          <div class="actions"><Start /><a class="button ghost" href="#/login">Sign in</a></div>
        </section>
      </main>
      <p class="wordmark" aria-hidden="true">Garage<span>Saathi</span></p>
      <footer class="site-foot">
        <div>
          <span class="brand" role="img" aria-label="Garage Saathi"><Logo size={46} tagline /></span>
          <p class="sub">Job cards, GST bills and stock for auto garages.</p>
        </div>
        <nav aria-label="Features">
          <h3>Features</h3>
          {FEATURES.map(([, , title]) => <button key={title} class="plain" onClick={go('features')}>{title}</button>)}
        </nav>
        <nav aria-label="Garages">
          <h3>Garages</h3>
          {GARAGES.slice(0, 5).map((name) => <button key={name} class="plain" onClick={go('garages')}>{name}</button>)}
        </nav>
        <nav aria-label="Account">
          <h3>Get started</h3>
          <a href="#/login">Sign in</a>
          <a href="#/register">Start your garage</a>
        </nav>
      </footer>
    </div>
  );
}
