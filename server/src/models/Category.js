import mongoose from 'mongoose';
import { DEFAULT_CATEGORY_NAMES, SLUG_PATTERN } from '../constants.js';

// A product type (Birthday cakes, Cupcakes, Designer cakes…). Products point at it by key.
const categorySchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: 60,
      match: [SLUG_PATTERN, 'The key can only hold small letters, numbers and dashes.'],
    },
    name: { type: String, required: [true, 'Name is required.'], trim: true, maxlength: 60 },
    description: { type: String, trim: true, maxlength: 200 },
    imageUrl: {
      type: String,
      trim: true,
      maxlength: 1000,
      match: [/^https?:\/\//i, 'The picture must be a web link starting with http.'],
    },
    sortOrder: { type: Number, default: 0 },
    showOnWebsite: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const Category = mongoose.model('Category', categorySchema);

export function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

const titleCase = (key) => key.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());

// Older menus stored the type as a fixed word. Give every type that products use a record.
export async function ensureCategories() {
  const used = await mongoose.model('Product').distinct('category');
  const existing = new Set(await Category.distinct('key'));
  const missing = used.filter((key) => key && !existing.has(key));
  if (!missing.length) return;
  const count = existing.size;
  await Category.insertMany(
    missing.map((key, i) => ({ key, name: DEFAULT_CATEGORY_NAMES[key] || titleCase(key), sortOrder: (count + i) * 10 })),
    { ordered: false }
  ).catch((err) => {
    if (err?.code !== 11000) throw err;
  });
}
