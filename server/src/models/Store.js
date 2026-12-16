import mongoose from 'mongoose';
import { Setting } from './Setting.js';

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

// A shop customers can pick up from, with the address, hours and map link Vera shares.
const storeSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Store name is required.'], trim: true, maxlength: 60 },
    address: { type: String, trim: true, maxlength: 400 },
    mapUrl: { type: String, trim: true, maxlength: 1000, match: [/^https?:\/\//i, 'The map link must start with http.'] },
    phone: { type: String, trim: true, maxlength: 30 },
    lat: { type: Number, min: -90, max: 90 },
    lng: { type: Number, min: -180, max: 180 },
    opensAt: { type: String, match: [CLOCK, 'Opening time looks like 09:00.'], default: '09:00' },
    closesAt: { type: String, match: [CLOCK, 'Closing time looks like 22:00.'], default: '22:00' },
    // 0 = Sunday … 6 = Saturday.
    days: { type: [Number], default: [0, 1, 2, 3, 4, 5, 6] },
    // Holidays, as 2026-12-25.
    closedDates: { type: [String], default: [] },
    manager: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    active: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const Store = mongoose.model('Store', storeSchema);

// The first store is made from the bakery's own saved address, so nothing has to be typed twice.
export async function ensureStore() {
  if (await Store.exists({})) return;
  const s = await Setting.findById('bakery').lean();
  await Store.create({
    name: (s?.bakeryName || 'Cake Magic').slice(0, 60),
    address: s?.address || undefined,
    phone: s?.phone || undefined,
    mapUrl: s?.website?.mapUrl || undefined,
  });
}
