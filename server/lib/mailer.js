import nodemailer from 'nodemailer';

/** Returns { send({ to, subject, text }) }, or null when email is not set up. */
export function createMailer({ mail, production }) {
  if (!mail) return null;
  // In production, refuse to send over a connection that is not encrypted.
  const transport = nodemailer.createTransport({ url: mail.smtpUrl, requireTLS: production });
  return { send: (message) => transport.sendMail({ from: mail.from, ...message }) };
}
