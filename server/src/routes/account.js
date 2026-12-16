import crypto from 'node:crypto';
import { Router } from 'express';
import mongoose from 'mongoose';
import { config } from '../config.js';
import { accountView, customerToken, requireAccount } from '../lib/customerAuth.js';
import { httpError, phoneKey } from '../lib/http.js';
import { textValue } from '../lib/input.js';
import { createLimiter } from '../lib/rateLimit.js';
import { safeEqual, signToken, verifyToken } from '../lib/security.js';
import { otpShownOnScreen, sendOtpSms } from '../lib/sms.js';
import { publicOrder } from '../lib/storefront.js';
import { Customer } from '../models/Customer.js';
import { Order } from '../models/Order.js';
import { OtpCode } from '../models/OtpCode.js';
import { ensureSettings } from '../models/Setting.js';
import { WebAccount } from '../models/WebAccount.js';

// Website customers log in with their mobile number and a one-time code (OTP) sent by SMS.
// A number logging in for the first time is asked for a name, which creates the account.
const router = Router();

const CODE_TTL_SECONDS = 5 * 60;
const RESEND_AFTER_SECONDS = 30;
const MAX_TRIES = 5;
const sendIpLimiter = createLimiter({ max: 15, windowMs: 60 * 60 * 1000 });
const sendPhoneLimiter = createLimiter({ max: 5, windowMs: 60 * 60 * 1000 });
const verifyIpLimiter = createLimiter({ max: 40, windowMs: 15 * 60 * 1000 });

const SIGNUP_SECRET = `${config.authSecret}:website-signup`;
const codeHash = (key, code) => crypto.createHmac('sha256', `${config.authSecret}:otp`).update(`${key}:${code}`).digest('base64url');

function mobile(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (!/^[6-9]\d{9}$/.test(digits)) throw httpError(400, 'Enter a valid 10-digit mobile number.');
  return digits;
}

function email(value) {
  const text = textValue(value)?.toLowerCase().slice(0, 160);
  if (!text) return text;
  if (!/^\S+@\S+\.\S+$/.test(text)) throw httpError(400, 'That email address does not look right.');
  return text;
}

async function accountsOpen() {
  const settings = await ensureSettings();
  if (settings.website?.accountsEnabled === false) throw httpError(403, 'Login is switched off right now.');
}

const session = (account) => ({ token: customerToken(account), account: accountView(account) });

router.post('/otp/send', async (req, res) => {
  await accountsOpen();
  const phone = mobile(req.body?.phone);
  const key = phoneKey(phone);

  const ipWait = sendIpLimiter.blockedFor(req.ip);
  if (ipWait) throw httpError(429, `Too many codes requested from here. Please try again in ${Math.ceil(ipWait / 60)} minutes.`);
  const phoneWait = sendPhoneLimiter.blockedFor(key);
  if (phoneWait) throw httpError(429, `Too many codes for this number. Please try again in ${Math.ceil(phoneWait / 60)} minutes.`);

  const existing = await OtpCode.findOne({ phoneKey: key });
  const since = existing ? (Date.now() - existing.sentAt.getTime()) / 1000 : Infinity;
  if (since < RESEND_AFTER_SECONDS) {
    throw httpError(429, `Please wait ${Math.ceil(RESEND_AFTER_SECONDS - since)} seconds before asking for a new code.`);
  }

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await OtpCode.findOneAndUpdate(
    { phoneKey: key },
    { codeHash: codeHash(key, code), attempts: 0, sentAt: new Date(), expiresAt: new Date(Date.now() + CODE_TTL_SECONDS * 1000) },
    { upsert: true }
  );
  sendIpLimiter.hit(req.ip);
  sendPhoneLimiter.hit(key);

  try {
    await sendOtpSms(phone, code);
  } catch (err) {
    await OtpCode.deleteOne({ phoneKey: key });
    console.error(`[otp] SMS to ${phone} failed: ${err.message}`);
    throw httpError(502, 'We could not send the code right now. Please try again in a minute, or call us to order.');
  }

  res.json({
    sent: true,
    phone,
    expiresIn: CODE_TTL_SECONDS,
    resendIn: RESEND_AFTER_SECONDS,
    isNew: !(await WebAccount.exists({ phoneKey: key })),
    // Test mode only (OTP_PROVIDER=console on a local server): no SMS is sent, so the code is shown.
    ...(otpShownOnScreen() ? { testCode: code } : {}),
  });
});

router.post('/otp/verify', async (req, res) => {
  await accountsOpen();
  const ipWait = verifyIpLimiter.blockedFor(req.ip);
  if (ipWait) throw httpError(429, `Too many tries. Please wait ${Math.ceil(ipWait / 60)} minutes.`);
  verifyIpLimiter.hit(req.ip);

  const phone = mobile(req.body?.phone);
  const key = phoneKey(phone);
  const code = String(req.body?.code || '').replace(/\D/g, '');
  if (code.length !== 6) throw httpError(400, 'Enter the 6-digit code.');

  const otp = await OtpCode.findOne({ phoneKey: key });
  if (!otp || otp.expiresAt.getTime() < Date.now()) throw httpError(400, 'This code has expired. Please ask for a new one.');
  if (otp.attempts >= MAX_TRIES) {
    await OtpCode.deleteOne({ _id: otp._id });
    throw httpError(429, 'Too many wrong codes. Please ask for a new one.');
  }
  if (!safeEqual(otp.codeHash, codeHash(key, code))) {
    otp.attempts += 1;
    await otp.save();
    const left = MAX_TRIES - otp.attempts;
    throw httpError(400, left > 0 ? `That code is not right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong codes. Please ask for a new one.');
  }
  await OtpCode.deleteOne({ _id: otp._id });

  const account = await WebAccount.findOne({ phoneKey: key });
  if (account) {
    if (!account.active) throw httpError(403, 'This account is blocked. Please call the bakery.');
    account.lastLoginAt = new Date();
    await account.save();
    return res.json(session(account));
  }
  // New number: it is verified, now we only need a name. The token proves the OTP was right.
  res.json({ isNew: true, phone, signupToken: signToken({ pk: key, phone }, SIGNUP_SECRET, 15 * 60) });
});

router.post('/register', async (req, res) => {
  await accountsOpen();
  const proof = verifyToken(req.body?.signupToken, SIGNUP_SECRET);
  if (!proof?.pk) throw httpError(400, 'Your code has expired. Please log in again.');
  const name = textValue(req.body?.name)?.slice(0, 120) || '';
  if (name.length < 2) throw httpError(400, 'Please enter your name.');
  const mail = email(req.body?.email);

  // Signed up in another tab already: just log in.
  const existing = await WebAccount.findOne({ phoneKey: proof.pk });
  if (existing) {
    if (!existing.active) throw httpError(403, 'This account is blocked. Please call the bakery.');
    return res.json(session(existing));
  }

  // Link to the bakery's customer record for this number, or start one.
  let customer = await Customer.findOne({ phoneKey: proof.pk });
  if (!customer) customer = await Customer.create({ name, phone: proof.phone, email: mail || undefined, source: 'website' });
  else if (!customer.email && mail) await Customer.updateOne({ _id: customer._id }, { email: mail });

  const account = await WebAccount.create({ name, phone: proof.phone, email: mail || undefined, customer: customer._id, lastLoginAt: new Date() });
  res.status(201).json(session(account));
});

router.get('/me', requireAccount, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ account: accountView(req.account) });
});

router.patch('/me', requireAccount, async (req, res) => {
  const body = req.body || {};
  const account = req.account;
  if (body.name !== undefined) {
    const name = textValue(body.name).slice(0, 120);
    if (name.length < 2) throw httpError(400, 'Please enter your name.');
    account.name = name;
  }
  if (body.email !== undefined) account.email = email(body.email) || undefined;
  if (body.addresses !== undefined) {
    if (!Array.isArray(body.addresses)) throw httpError(400, 'Addresses are not valid.');
    if (body.addresses.length > 5) throw httpError(400, 'You can save up to 5 addresses.');
    account.addresses = body.addresses.map((a) => {
      const line = textValue(a?.line)?.slice(0, 400) || '';
      if (line.length < 10) throw httpError(400, 'Please enter the full address, with area and landmark.');
      const id = mongoose.isValidObjectId(a?.id) ? a.id : undefined;
      return { _id: id, label: textValue(a?.label)?.slice(0, 30) || 'Home', line };
    });
  }
  await account.save();
  res.json({ account: accountView(account) });
});

// Logs the account out on every device.
router.post('/logout-all', requireAccount, async (req, res) => {
  await WebAccount.updateOne({ _id: req.account._id }, { $inc: { tokenVersion: 1 } });
  res.json({ ok: true });
});

router.get('/orders', requireAccount, async (req, res) => {
  const orders = await Order.find({ account: req.account._id }).sort({ createdAt: -1 }).limit(50);
  res.set('Cache-Control', 'no-store');
  res.json({ orders: orders.map(publicOrder) });
});

export default router;
