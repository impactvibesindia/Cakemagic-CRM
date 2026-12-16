import mongoose from 'mongoose';
import { httpError } from '../lib/http.js';

// Photos customers send on WhatsApp, voice instructions, payment proofs and the UPI QR picture.
// Kept in the database and shown only to signed-in staff (routes/media.js) and the linked bot.
const mediaSchema = new mongoose.Schema(
  {
    data: { type: Buffer, required: true, select: false },
    mimeType: { type: String, required: true, maxlength: 80 },
    fileName: { type: String, trim: true, maxlength: 160 },
    size: Number,
    kind: { type: String, enum: ['image', 'audio', 'document'], default: 'image' },
    from: { type: String, enum: ['customer', 'staff'], default: 'staff' },
    // The WhatsApp file it came from, so the same photo is never stored twice.
    externalId: { type: String, index: { unique: true, sparse: true } },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

export const MediaFile = mongoose.model('MediaFile', mediaSchema);

export const MEDIA_LIMIT = 8 * 1024 * 1024;
const KINDS = {
  image: /^image\/(jpeg|png|webp|gif)$/,
  audio: /^audio\/(aac|mp4|mpeg|amr|ogg|webm|wav|x-m4a|m4a)$/,
  document: /^application\/pdf$/,
};

export async function saveMedia({ base64, mimeType, fileName, from, externalId, createdBy }) {
  const type = String(mimeType || '').split(';')[0].trim().toLowerCase();
  const kind = Object.keys(KINDS).find((key) => KINDS[key].test(type));
  if (!kind) throw httpError(400, 'Only photos, voice notes and PDF files can be kept.');
  if (externalId) {
    const known = await MediaFile.findOne({ externalId });
    if (known) return known;
  }
  const data = Buffer.from(String(base64 || '').replace(/^data:[^,]*,/, ''), 'base64');
  if (!data.length) throw httpError(400, 'The file is empty.');
  if (data.length > MEDIA_LIMIT) throw httpError(413, 'Files can be up to 8 MB.');
  try {
    return await MediaFile.create({
      data,
      mimeType: type,
      fileName: String(fileName || '').slice(0, 160) || undefined,
      size: data.length,
      kind,
      from,
      externalId: externalId || undefined,
      createdBy,
    });
  } catch (err) {
    if (err?.code === 11000 && externalId) return MediaFile.findOne({ externalId });
    throw err;
  }
}
