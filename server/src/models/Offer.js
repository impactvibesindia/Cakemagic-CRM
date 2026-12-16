import mongoose from 'mongoose';
import { OFFER_KINDS } from '../constants.js';

// A coupon customers apply at checkout on the website.
const offerSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: [true, 'A coupon code is required.'],
      unique: true,
      trim: true,
      uppercase: true,
      match: [/^[A-Z0-9]{3,20}$/, 'Codes are 3 to 20 letters or numbers, like CAKE20.'],
    },
    title: { type: String, required: [true, 'Give the offer a headline.'], trim: true, maxlength: 80 },
    description: { type: String, trim: true, maxlength: 200 },
    kind: { type: String, enum: OFFER_KINDS, default: 'percent' },
    // Percent off (1-100) or rupees off, depending on kind.
    value: { type: Number, min: 0, default: 0 },
    maxDiscount: { type: Number, min: 0 },
    minOrder: { type: Number, min: 0, default: 0 },
    startsAt: Date,
    endsAt: Date,
    usageLimit: { type: Number, min: 0 },
    usedCount: { type: Number, min: 0, default: 0 },
    active: { type: Boolean, default: true },
    showOnWebsite: { type: Boolean, default: true },
    colour: { type: String, trim: true, match: [/^#[0-9a-f]{6}$/i, 'Colours must look like #e23744.'], default: '#e23744' },
  },
  { timestamps: true }
);

offerSchema.pre('validate', function checkValue() {
  if (this.kind === 'percent' && (this.value <= 0 || this.value > 100)) {
    this.invalidate('value', 'A percent offer must be between 1 and 100.');
  }
  if (this.kind === 'flat' && this.value <= 0) this.invalidate('value', 'Enter how many rupees the offer takes off.');
  if (this.startsAt && this.endsAt && this.endsAt < this.startsAt) {
    this.invalidate('endsAt', 'The offer cannot end before it starts.');
  }
});

export const Offer = mongoose.model('Offer', offerSchema);
