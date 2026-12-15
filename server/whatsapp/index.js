import { WhatsAppCloudSender } from './cloudSender.js';
import { WhatsAppLinkSender } from './linkSender.js';

/**
 * Every sender has send({ to, text }), where `to` is 91 and 10 digits. It
 * resolves to { type: 'link', url } for staff to open, or
 * { type: 'sent', messageId } if the message has already gone.
 */
export function createWhatsAppSender({ provider, cloud }) {
  if (provider === 'link') return new WhatsAppLinkSender();
  if (provider === 'cloud') return new WhatsAppCloudSender(cloud);
  throw new Error(`WHATSAPP_PROVIDER must be "link" or "cloud", got "${provider}"`);
}
