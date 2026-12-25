import { useState } from 'preact/hooks';
import { Icon } from './icons.jsx';
import { Dialog } from './ui.jsx';

// The browser offers installing once, early, so it is caught here and kept for the button.
let offer = null;
const listeners = new Set();
const keep = (next) => { offer = next; listeners.forEach((listener) => listener(next)); };
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  keep(event);
});
window.addEventListener('appinstalled', () => keep(null));

/** True when already opened from the home screen. */
const installed = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const agent = navigator.userAgent;
// Links opened inside these apps get a cut-down browser that cannot install anything.
const insideApp = /; wv\)|FBAN|FBAV|Instagram|Line\/|Snapchat/.test(agent);
const device = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1) ? 'iphone'
  : /Android/.test(agent) ? 'android' : 'computer';

/** The browser's offer can come a moment after the page, so a quick tap waits for it. */
function waitForOffer() {
  if (offer || insideApp || !('onbeforeinstallprompt' in window)) return Promise.resolve(offer);
  return new Promise((resolve) => {
    const done = (found) => { clearTimeout(timer); listeners.delete(done); resolve(found); };
    const timer = setTimeout(done, 3000, null); // longer, and the browser no longer counts the tap
    listeners.add(done);
  });
}

const STEPS = {
  android: <li><strong>Android (Chrome):</strong> tap ⋮ at the top, then “Install app” or “Add to Home screen”.</li>,
  iphone: <li><strong>iPhone (Safari):</strong> tap the Share button, then “Add to Home Screen”.</li>,
  computer: <li><strong>Computer (Chrome or Edge):</strong> click the install icon at the right of the address bar.</li>,
};

/** Installs the app, or says how to where the browser gives no button of its own. */
export function InstallButton({ class: className }) {
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(null); // "help" or "installing"
  if (installed()) return null;

  async function install() {
    setBusy(true);
    try {
      const prompt = await waitForOffer();
      if (!prompt) return setDialog('help');
      keep(null); // one offer can be used only once
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      if (outcome === 'accepted') setDialog('installing');
    } catch {
      setDialog('help');
    } finally {
      setBusy(false);
    }
  }
  const close = () => setDialog(null);
  return (
    <>
      <button type="button" class={className} disabled={busy} onClick={install}>
        <Icon name="download" />{busy ? 'Please wait…' : 'Install app'}
      </button>
      {dialog === 'installing' && (
        <Dialog title="Installing the app" onClose={close}>
          <p>This can take a minute. Then open Garage Saathi from its icon on your home screen or in your list of apps.</p>
        </Dialog>
      )}
      {dialog === 'help' && (
        <Dialog title="Install the app" onClose={close}>
          {insideApp && (
            <p>
              {device === 'iphone'
                ? 'This page is open inside another app, which cannot install it. Open it in Safari first.'
                : 'This page is open inside another app, which cannot install it. Open it in Chrome first.'}
            </p>
          )}
          <ul class="steps-help">{STEPS[device]}</ul>
          {!insideApp && <p class="sub">Already installed? Look for the Garage Saathi icon among your apps.</p>}
        </Dialog>
      )}
    </>
  );
}
