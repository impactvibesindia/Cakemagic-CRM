import { createHmac, timingSafeEqual } from 'node:crypto';
import { MediaFile } from '../models/MediaFile.js';
import { httpError } from './http.js';

// Explicit customer uploads only: never expose internal lead/kitchen attachments.
export async function readOrderAttachments(value, previous = []) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 8) throw httpError(400, 'Attach up to 5 reference photos and 3 recordings.');
  const ids = value.map(item => String(item?.file || '').toLowerCase());
  if (ids.some(id => !/^[a-f0-9]{24}$/i.test(id)) || new Set(ids).size !== ids.length) throw httpError(400, 'Choose each attachment once.');
  const files = await MediaFile.find({ _id: { $in: ids } }).select('kind mimeType fileName size').lean();
  if (files.length !== ids.length || files.some(f => !['image', 'audio'].includes(f.kind))) throw httpError(400, 'An attachment is missing or is not a photo or recording.');
  if (files.some(f => !f.size || f.size > 3 * 1024 * 1024)) throw httpError(400, 'Customer attachments must be non-empty and under 3 MB each.');
  if (files.some(f => f.kind === 'image' && !['image/jpeg', 'image/png'].includes(f.mimeType))) throw httpError(400, 'Reference photos must be JPG or PNG.');
  if (files.filter(f => f.kind === 'image').length > 5 || files.filter(f => f.kind === 'audio').length > 3) throw httpError(400, 'Attach up to 5 reference photos and 3 recordings.');
  return ids.map(id => {
    const file = files.find(f => String(f._id) === id);
    return { file: file._id, kind: file.kind, fileName: file.fileName, mimeType: file.mimeType, at: previous.find(p => String(p.file) === id)?.at || new Date() };
  });
}

const signature = (order, file, expires) => {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error('AUTH_SECRET is required to sign order attachments.');
  return createHmac('sha256', secret).update(`order-media:${order}:${file}:${expires}`).digest('hex');
};
export function orderMediaUrl(order, file, now = Date.now()) {
  // Stable within an hour, so order polling does not interrupt audio playback.
  const expires = Math.ceil(now / 3600000) * 3600000 + 7 * 86400000;
  return `/api/public/order-media/${order}/${file}?expires=${expires}&token=${signature(order, file, expires)}`;
}
export function validOrderMediaToken(order, file, expires, token, now = Date.now()) {
  if (!/^[a-f0-9]{24}$/i.test(order) || !/^[a-f0-9]{24}$/i.test(file) || !/^\d{13}$/.test(String(expires)) || Number(expires) < now || !/^[a-f0-9]{64}$/.test(String(token))) return false;
  return timingSafeEqual(Buffer.from(token, 'hex'), Buffer.from(signature(order, file, expires), 'hex'));
}

export function serveOrderMedia(req, res, file) {
  const data = Buffer.from(file.data);
  res.set({ 'Content-Type': file.mimeType, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Accept-Ranges': 'bytes', 'Content-Security-Policy': "default-src 'none'; sandbox" });
  if (!req.headers.range) return res.send(data);
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
  let start, end;
  if (range && (range[1] || range[2])) {
    start = range[1] ? Number(range[1]) : Math.max(0, data.length - Number(range[2]));
    end = range[1] && range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= data.length) return res.status(416).set('Content-Range', `bytes */${data.length}`).end();
  return res.status(206).set('Content-Range', `bytes ${start}-${end}/${data.length}`).send(data.subarray(start, end + 1));
}
