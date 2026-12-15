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

export function loadConfig(env = process.env) {
  return {
    production: env.NODE_ENV === 'production',
    port: integer(env, 'PORT', 3000),
    databaseUrl: env.DATABASE_URL || './data/garage.sqlite',
    allowSignup: env.ALLOW_SIGNUP !== 'false',
    sessionDays: integer(env, 'SESSION_DAYS', 14),
    trustProxy: integer(env, 'TRUST_PROXY', 0),
    gstRates: gstRates(env.GST_RATES || '0,5,12,18,28'),
    bcryptRounds: 12,
    loginAttemptsPer15Min: 20,
  };
}
