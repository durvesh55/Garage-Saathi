import { useEffect, useState } from 'preact/hooks';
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

/** Installs the app, or says how to where the browser gives no button of its own. */
export function InstallButton({ class: className }) {
  const [prompt, setPrompt] = useState(offer);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    listeners.add(setPrompt);
    return () => listeners.delete(setPrompt);
  }, []);
  if (installed()) return null;

  async function install() {
    if (!prompt) return setHelp(true);
    await prompt.prompt();
    keep(null); // one offer can be used only once
  }
  return (
    <>
      <button type="button" class={className} onClick={install}><Icon name="download" />Install app</button>
      {help && (
        <Dialog title="Install the app" onClose={() => setHelp(false)}>
          <ul class="steps-help">
            <li><strong>Android (Chrome):</strong> tap ⋮ at the top, then “Install app” or “Add to Home screen”.</li>
            <li><strong>iPhone (Safari):</strong> tap the Share button, then “Add to Home Screen”.</li>
            <li><strong>Computer (Chrome or Edge):</strong> click the install icon at the right of the address bar.</li>
          </ul>
        </Dialog>
      )}
    </>
  );
}
