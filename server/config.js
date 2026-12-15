function integer(env, key, fallback) {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(raw)) throw new Error(`${key} must be a whole number, got "${raw}"`);
  return Number(raw);
}

// "0,5,12,18,28" percent -> [0, 500, 1200, 1800, 2800] basis points
function gstRates(text) {
  return text.split(',').map((part) => {
    const percent = Number(part);
    if (part.trim() === '' || !(percent >= 0 && percent <= 100)) {
      throw new Error(`GST_RATES has an invalid rate: "${part}"`);
    }
    return Math.round(percent * 100);
  });
}

// Bill links are built by joining paths to this, so it has no trailing slash.
function baseUrl(text) {
  if (!text) return null;
  if (!URL.canParse(text) || !/^https?:$/.test(new URL(text).protocol)) {
    throw new Error(`PUBLIC_BASE_URL must be a full web address, got "${text}"`);
  }
  return text.replace(/\/+$/, '');
}

// Reset links must never be built from a request's Host header, which the
// sender controls, so email needs the public address to be set.
function mailSettings(env) {
  if (!env.SMTP_URL) return null;
  for (const name of ['MAIL_FROM', 'PUBLIC_BASE_URL']) {
    if (!env[name]) throw new Error(`SMTP_URL also needs ${name}`);
  }
  return { smtpUrl: env.SMTP_URL, from: env.MAIL_FROM };
}

export function loadConfig(env = process.env) {
  return {
    production: env.NODE_ENV === 'production',
    port: integer(env, 'PORT', 3000),
    databaseUrl: env.DATABASE_URL || './data/garage.sqlite',
    allowSignup: env.ALLOW_SIGNUP !== 'false',
    sessionDays: integer(env, 'SESSION_DAYS', 14),
    trustProxy: integer(env, 'TRUST_PROXY', 0),
    gstRates: gstRates(env.GST_RATES || '0,5,12,18,28'),
    publicBaseUrl: baseUrl(env.PUBLIC_BASE_URL),
    mail: mailSettings(env),
    aiHelper: env.AI_HELPER === 'true',
    demo: env.DEMO_MODE === 'true',
    whatsapp: {
      provider: env.WHATSAPP_PROVIDER || 'link',
      cloud: {
        accessToken: env.WHATSAPP_CLOUD_ACCESS_TOKEN,
        phoneNumberId: env.WHATSAPP_CLOUD_PHONE_NUMBER_ID,
        apiVersion: env.WHATSAPP_CLOUD_API_VERSION,
      },
    },
    bcryptRounds: 12,
    loginAttemptsPer15Min: 20,
    resetRequestsPer15Min: 5,
    publicRequestsPer15Min: 200,
    aiRequestsPer15Min: 40,
  };
}
