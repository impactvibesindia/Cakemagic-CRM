// All settings come from the environment (server/.env is loaded by `node --env-file`).
// Today's orders, delivery times and reminders follow the shop's clock, also on a server kept in UTC.
process.env.TZ ||= 'Asia/Kolkata';

const authSecret = process.env.AUTH_SECRET || '';

if (authSecret.length < 32) {
  throw new Error(
    'AUTH_SECRET is missing or shorter than 32 characters. Copy server/.env.example to server/.env and set it.'
  );
}

export const config = {
  port: Number(process.env.PORT) || 5010,
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/cakemagic_crm',
  authSecret,
  isProd: process.env.NODE_ENV === 'production',
  trustProxy: Number(process.env.TRUST_PROXY) || 0,
  sessionDays: 7,
  cookieName: 'cm_session',
  // Addresses of the customer website allowed to call /api/public (comma separated).
  websiteOrigins: (process.env.WEBSITE_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean),
};
