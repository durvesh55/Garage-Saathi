import { useState } from 'preact/hooks';
import { api } from '../lib/api.js';
import { showPhone } from '../lib/format.js';
import { lang } from '../lib/i18n.js';
import { useDebounced, useLoad, useSession } from '../lib/hooks.js';
import { Icon } from './icons.jsx';
import { Empty, Field, Loaded, Pager } from './ui.jsx';

// These are shown for editing before they are sent, so they follow the screen language.
const hindiTemplates = (garage) => ({
  'Festival wishes': `नमस्ते {name}, ${garage} की ओर से आपको और आपके परिवार को त्योहार की हार्दिक शुभकामनाएँ। सुरक्षित चलाएँ!`,
  'Service offer': `नमस्ते {name}, ${garage} में इस महीने गाड़ी की सर्विस पर खास ऑफ़र है। विज़िट बुक करने के लिए कॉल करें।`,
  'Check-up reminder': `नमस्ते {name}, आपकी गाड़ी की जाँच का समय हो सकता है। ${garage} आपकी मदद के लिए तैयार है।`,
});

const englishTemplates = (garage) => ({
  'Festival wishes': `Hello {name}, ${garage} wishes you and your family a very happy festival. Drive safe!`,
  'Service offer': `Hello {name}, ${garage} has a special offer on vehicle servicing this month. Call us to book your visit.`,
  'Check-up reminder': `Hello {name}, it may be time for a check-up of your vehicle. ${garage} is happy to help.`,
});

/** Messages to customers, sent one at a time from the garage's own WhatsApp. */
export function Greetings() {
  const { garage } = useSession();
  const presets = (lang === 'hi' ? hindiTemplates : englishTemplates)(garage.name);
  const [message, setMessage] = useState(presets['Festival wishes']);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [opened, setOpened] = useState(() => new Set());
  const q = useDebounced(search.trim());
  const state = useLoad(() => api.get('/customers', { q, page }), [q, page]);

  const change = (text) => { setMessage(text); setOpened(new Set()); };
  const linkFor = (customer) =>
    `https://wa.me/${customer.whatsapp}?text=${encodeURIComponent(message.replaceAll('{name}', customer.name))}`;

  return (
    <>
      <section class="card pad">
        <div class="actions">
          {Object.entries(presets).map(([label, text]) => <button key={label} onClick={() => change(text)}>{label}</button>)}
        </div>
        <Field label="Message" hint="{name} becomes the customer’s name">
          <textarea rows="4" value={message} onInput={(e) => change(e.currentTarget.value)} />
        </Field>
        <p class="sub">
          WhatsApp opens with the message ready and you press send. Send only to people who are happy to hear
          from you: too many unwanted messages can get a number blocked.
        </p>
      </section>
      <div class="filters">
        <input
          type="search" aria-label="Search customers" placeholder="Name, phone or vehicle"
          value={search} onInput={(e) => { setSearch(e.currentTarget.value); setPage(1); }}
        />
      </div>
      <Loaded state={state}>
        {(data) => data.customers.length ? (
          <>
            <ul class="list card">
              {data.customers.map((customer) => (
                <li key={customer.id}>
                  <div class="grow">
                    <strong>{customer.name}</strong>
                    <div class="sub">{showPhone(customer.whatsapp)}{opened.has(customer.id) && ' · opened'}</div>
                  </div>
                  <a
                    class="button whatsapp" href={linkFor(customer)} target="_blank" rel="noopener"
                    aria-label={`Send to ${customer.name}`}
                    onClick={() => setOpened((old) => new Set(old).add(customer.id))}
                  >
                    <Icon name="send" />Send
                  </a>
                </li>
              ))}
            </ul>
            <Pager data={data} onPage={setPage} />
          </>
        ) : <Empty icon="people">No customers found.</Empty>}
      </Loaded>
    </>
  );
}
