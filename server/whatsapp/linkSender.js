/** Builds a wa.me link with the message filled in. Staff press send in WhatsApp. */
export class WhatsAppLinkSender {
  async send({ to, text }) {
    return { type: 'link', url: `https://wa.me/${to}?text=${encodeURIComponent(text)}` };
  }
}
