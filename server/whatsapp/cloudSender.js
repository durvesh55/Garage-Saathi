import { AppError } from '../lib/errors.js';

/**
 * Placeholder for the WhatsApp Business Cloud API. It checks its settings but
 * does not send anything yet.
 *
 * To finish it, POST to graph.facebook.com/{version}/{phoneNumberId}/messages
 * with the access token, then return { type: 'sent', messageId }. Messages that
 * a business sends first need a template approved by Meta, so `text` cannot
 * simply be passed through.
 */
export class WhatsAppCloudSender {
  constructor({ accessToken, phoneNumberId, apiVersion }) {
    const settings = {
      WHATSAPP_CLOUD_ACCESS_TOKEN: accessToken,
      WHATSAPP_CLOUD_PHONE_NUMBER_ID: phoneNumberId,
      WHATSAPP_CLOUD_API_VERSION: apiVersion,
    };
    const missing = Object.keys(settings).filter((name) => !settings[name]);
    if (missing.length) throw new Error(`WHATSAPP_PROVIDER=cloud also needs ${missing.join(', ')}`);
  }

  async send() {
    throw new AppError(
      501, 'not_available', 'Automatic WhatsApp sending is not available yet. Set WHATSAPP_PROVIDER=link.'
    );
  }
}
