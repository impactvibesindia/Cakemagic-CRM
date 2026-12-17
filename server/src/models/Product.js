import mongoose from 'mongoose';
import { PRICE_UNITS, SLUG_PATTERN, TOPPERS } from '../constants.js';

const colour = { type: String, trim: true, match: [/^#[0-9a-f]{6}$/i, 'Colours must look like #ffaacc.'] };

// A size or variety a customer can pick, each with its own price (for example 500 g, 1 kg, box of 6).
const variantSchema = new mongoose.Schema(
  {
    label: { type: String, required: [true, 'Each size needs a name, like 500 g.'], trim: true, maxlength: 40 },
    weightKg: { type: Number, min: 0, max: 100 },
    price: { type: Number, required: [true, 'Each size needs a price.'], min: [0, 'Price cannot be negative.'] },
    // Price before discount, shown struck through on the website.
    mrp: { type: Number, min: 0 },
  },
  { _id: true }
);

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Name is required.'], trim: true, maxlength: 120 },
    // Key of a Category (product type).
    category: {
      type: String,
      trim: true,
      lowercase: true,
      default: 'birthday',
      match: [SLUG_PATTERN, 'Pick a product type.'],
      index: true,
    },
    description: { type: String, trim: true, maxlength: 500 },
    imageUrl: {
      type: String,
      trim: true,
      maxlength: 1000,
      match: [/^https?:\/\//i, 'The picture must be a web link starting with http.'],
    },
    flavours: [{ type: String, trim: true, maxlength: 60 }],
    // With sizes, this is kept equal to the cheapest size so orders still price in one click.
    price: { type: Number, required: [true, 'Price is required.'], min: [0, 'Price cannot be negative.'] },
    mrp: { type: Number, min: 0 },
    unit: { type: String, enum: PRICE_UNITS, default: 'kg' },
    minWeightKg: { type: Number, min: 0, default: 0.5 },
    // What a cake with one price weighs at that price. Empty uses the weight in Website > Cake options.
    priceWeightKg: { type: Number, min: 0, max: 100 },
    // Ask for flavour, weight, shape and so on when it is ordered. Empty means yes for cakes, no for small sweets.
    askOptions: Boolean,
    variants: [variantSchema],
    egglessAvailable: { type: Boolean, default: true },
    egglessOnly: { type: Boolean, default: false },
    egglessExtra: { type: Number, min: 0, default: 0 },
    tags: [{ type: String, trim: true, maxlength: 30 }],

    // Website controls.
    showOnWebsite: { type: Boolean, default: true },
    bestseller: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 0 },

    // How the cake is drawn on screen.
    look: {
      sponge: { ...colour, default: '#f6d7a7' },
      frosting: { ...colour, default: '#f9b4c8' },
      drip: { ...colour, default: '#e2557f' },
      topper: { type: String, enum: TOPPERS, default: 'cherry' },
      tiers: { type: Number, min: 1, max: 3, default: 1 },
    },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

productSchema.pre('validate', function syncPrice() {
  if (this.variants?.length) this.price = Math.min(...this.variants.map((v) => v.price ?? 0));
  if (this.egglessOnly) this.egglessAvailable = true;
});

export const Product = mongoose.model('Product', productSchema);
