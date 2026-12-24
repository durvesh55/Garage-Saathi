import { AppError } from '../lib/errors.js';

const TIMEOUT_MS = 15_000;

/**
 * Talks to an OpenWA-OTP server (https://github.com/UmangSattawan/OpenWA-OTP), which makes,
 * sends and checks the codes. Its key stays on this server and never reaches a browser.
 *
 * Returns { send(phone), check(phone, code) }, or null when it is not set up. `phone` is
 * 91 and 10 digits. check() resolves to true only for the right code; a code works once.
 */
export function createOtpClient(settings, fetchImpl = fetch) {
  if (!settings) return null;
  const base = `${settings.url}/api/v1/apps/${encodeURIComponent(settings.app)}`;

  async function call(path, body) {
    let response;
    try {
      response = await fetchImpl(`${base}/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': settings.apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      throw unavailable(`could not reach it (${error.message})`);
    }
    const data = await response.json().catch(() => ({}));
    return { status: response.status, data };
  }

  return {
    async send(phone) {
      const { status, data } = await call('send-otp', { phone });
      if (status === 429) {
        const wait = Number(data.retryAfter) || 60;
        throw new AppError(429, 'code_too_soon', `A code was sent a moment ago. Wait ${wait} seconds and try again.`);
      }
      if (status >= 400 || !data.ok) throw unavailable(`send failed with ${status}: ${data.error ?? 'no reason given'}`);
    },
    async check(phone, code) {
      const { status, data } = await call('verify-otp', { phone, otp: code });
      if (status === 200 && data.ok && data.verified) return true;
      // A wrong, expired or used-up code is 400, and too many guesses is 429. Anything else
      // (a bad key, the server down) is a fault on our side, not a wrong code.
      if (status === 400 || status === 429) return false;
      throw unavailable(`check failed with ${status}: ${data.error ?? 'no reason given'}`);
    },
  };
}

function unavailable(detail) {
  console.error(`WhatsApp code service: ${detail}`);
  return new AppError(503, 'whatsapp_unavailable', 'WhatsApp codes are not working right now. Try again later, or use your password.');
}
