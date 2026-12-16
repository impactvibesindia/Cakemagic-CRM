import { config } from '../config.js';

// Sends the website login code (OTP) by SMS. Pick the service with OTP_PROVIDER in server/.env:
//   console   local testing only: the code is printed in this terminal and shown on screen
//   fast2sms  Fast2SMS OTP API (FAST2SMS_API_KEY, FAST2SMS_OTP_ID)
//   http      any SMS service with a web link (OTP_HTTP_URL and friends, see .env.example)
const env = (key) => (process.env[key] || '').trim();

export function otpProvider() {
  const chosen = env('OTP_PROVIDER').toLowerCase();
  if (chosen) return chosen;
  return config.isProd ? '' : 'console';
}

// The code may be shown on screen only while testing on this computer.
export const otpShownOnScreen = () => otpProvider() === 'console' && !config.isProd;

export function otpSetupProblem() {
  const provider = otpProvider();
  if (!provider) return 'No SMS service is set up for login codes (OTP_PROVIDER in server/.env).';
  if (provider === 'console') return config.isProd ? 'OTP_PROVIDER=console only works for local testing. Set up an SMS service.' : '';
  if (provider === 'fast2sms') return env('FAST2SMS_API_KEY') && env('FAST2SMS_OTP_ID') ? '' : 'FAST2SMS_API_KEY and FAST2SMS_OTP_ID must be set.';
  if (provider === 'http') return env('OTP_HTTP_URL') ? '' : 'OTP_HTTP_URL must be set.';
  return `OTP_PROVIDER "${provider}" is not one of: console, fast2sms, http.`;
}

async function call(url, init = {}) {
  let res;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(10000) });
  } catch (err) {
    throw new Error(`could not reach the SMS service (${err.message})`);
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`the SMS service answered ${res.status}: ${text.slice(0, 200)}`);
  return text;
}

const fill = (template, values) => template.replace(/\{(phone91|phone|otp)\}/g, (_, key) => values[key]);

/** phone: 10-digit Indian mobile number. code: the OTP. Throws with a reason when the SMS was not accepted. */
export async function sendOtpSms(phone, code) {
  const problem = otpSetupProblem();
  if (problem) throw new Error(problem);
  const provider = otpProvider();

  if (provider === 'console') {
    console.log(`[otp] Login code for ${phone}: ${code}  (test mode, no SMS sent)`);
    return;
  }

  if (provider === 'fast2sms') {
    // https://docs.fast2sms.com/reference/send-otp
    const text = await call('https://www.fast2sms.com/dev/otp/send', {
      method: 'POST',
      headers: { Authorization: env('FAST2SMS_API_KEY'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: phone, otp_id: env('FAST2SMS_OTP_ID'), otp: code }),
    });
    if (!/"return"\s*:\s*true/.test(text)) throw new Error(`Fast2SMS did not send it: ${text.slice(0, 200)}`);
    return;
  }

  // provider === 'http'
  const values = { phone, phone91: `91${phone}`, otp: code };
  const method = (env('OTP_HTTP_METHOD') || 'GET').toUpperCase();
  let headers = {};
  if (env('OTP_HTTP_HEADERS')) {
    try {
      headers = JSON.parse(env('OTP_HTTP_HEADERS'));
    } catch {
      throw new Error('OTP_HTTP_HEADERS is not valid JSON.');
    }
  }
  const body = env('OTP_HTTP_BODY') ? fill(env('OTP_HTTP_BODY'), values) : undefined;
  const text = await call(fill(env('OTP_HTTP_URL'), values), { method, headers, body: method === 'GET' ? undefined : body });
  const ok = env('OTP_HTTP_OK');
  if (ok && !text.includes(ok)) throw new Error(`the SMS service did not confirm it: ${text.slice(0, 200)}`);
}
