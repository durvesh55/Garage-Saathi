import { api } from '../lib/api.js';
import { useAction } from '../lib/hooks.js';
import { Icon } from './icons.jsx';
import { ErrorBox, notify } from './ui.jsx';

/** Asks the server for a message at `path`, then opens WhatsApp with it. */
export function WhatsAppButton({ path, body, label, onSent, small }) {
  const action = useAction(async (tab) => {
    try {
      const result = await api.post(path, body);
      if (result.type === 'link') (tab ?? window).location.href = result.url;
      else {
        tab?.close();
        notify('Sent on WhatsApp');
      }
    } catch (error) {
      tab?.close();
      throw error;
    }
    onSent();
  });
  return (
    <>
      {/* The tab must open during the tap itself, or phones block it as a pop-up. */}
      <button class={small ? 'whatsapp' : 'whatsapp wide'} disabled={action.busy} onClick={() => action.run(window.open('', '_blank'))}>
        <Icon name="send" />{action.busy ? 'Opening…' : label}
      </button>
      <ErrorBox error={action.error} />
    </>
  );
}
