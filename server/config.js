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

// Signing in with a WhatsApp code needs all three, or none.
function otpSettings(env) {
  const names = ['OTP_SERVICE_URL', 'OTP_APP', 'OTP_API_KEY'];
  const given = names.filter((name) => env[name]);
  if (!given.length) return null;
  if (given.length < names.length) {
    throw new Error(`WhatsApp codes need all of ${names.join(', ')}. Missing: ${names.filter((n) => !env[n]).join(', ')}`);
  }
  const url = env.OTP_SERVICE_URL;
  if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) {
    throw new Error(`OTP_SERVICE_URL must be a full web address, got "${url}"`);
  }
  return { url: url.replace(/\/+$/, ''), app: env.OTP_APP, apiKey: env.OTP_API_KEY };
}

// Cookies are marked Secure only in production. Running an https site without that would
// send sign-in cookies over plain http without any sign of a problem, so refuse to start.
function assertProductionForHttps(env) {
  if (env.PUBLIC_BASE_URL?.startsWith('https:') && env.NODE_ENV !== 'production') {
    throw new Error('PUBLIC_BASE_URL is https, so also set NODE_ENV=production. Otherwise sign-in cookies are not marked Secure.');
  }
}

export function loadConfig(env = process.env) {
  assertProductionForHttps(env);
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
    otp: otpSettings(env),
    aiHelper: env.AI_HELPER === 'true',
    demo: env.DEMO_MODE === 'true',
    publicLinkDays: integer(env, 'PUBLIC_LINK_DAYS', 0), // 0 means customer links never expire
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
    signupsPerHour: 10,
    apiRequestsPerMinute: 300, // for each signed-in person
    heavyRequestsPerMinute: 30, // reports, exports and PDFs
    accountLockAfter: 5, // failed sign-ins in a row
    accountLockMinutes: 15,
  };
}

/**
 * The settings for the Vercel demo. Demo mode creates accounts with a public password, so it
 * is only ever allowed with the temporary database, never with a real one.
 */
export function loadDemoConfig(env) {
  if (env.DATABASE_URL && env.DEMO_MODE === 'true') {
    throw new Error('DEMO_MODE loads accounts with a public password, so it cannot be used with DATABASE_URL.');
  }
  const site = env.VERCEL_PROJECT_PRODUCTION_URL;
  return loadConfig({
    TRUST_PROXY: '1', // Vercel sits in front, and rate limits need the visitor's address
    PUBLIC_BASE_URL: site ? `https://${site}` : '',
    ...env,
    DEMO_MODE: env.DATABASE_URL ? 'false' : 'true',
    DATABASE_URL: env.DATABASE_URL || env.DEMO_DB || '/tmp/garage-demo.sqlite',
  });
}
