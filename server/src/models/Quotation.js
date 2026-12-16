import mongoose from 'mongoose';
import { CAKE_SHAPES } from '../constants.js';

const { ObjectId } = mongoose.Schema.Types;
const money = (n) => Math.round((Number(n) || 0) * 100) / 100;

// The price a salesperson works out for a customised cake. Vera never fills any of this in.
const quotationSchema = new mongoose.Schema(
  {
    quoteNo: { type: String, required: true, unique: true },
    lead: { type: ObjectId, ref: 'Lead', required: true, index: true },
    design: { type: String, trim: true, maxlength: 200 },
    weightKg: { type: Number, min: 0, max: 100 },
    flavour: { type: String, trim: true, maxlength: 60 },
    eggless: { type: Boolean, default: false },
    tiers: { type: Number, min: 1, max: 6, default: 1 },
    shape: { type: String, enum: CAKE_SHAPES, default: 'round' },
    cakePrice: { type: Number, min: 0 },
    customisation: { type: Number, min: 0, default: 0 },
    deliveryCharge: { type: Number, min: 0, default: 0 },
    discount: { type: Number, min: 0, default: 0 },
    taxPercent: { type: Number, min: 0, max: 100, default: 0 },
    // The salesperson has looked at delivery, taxes and discounts (they may all be zero).
    extrasDone: { type: Boolean, default: false },
    taxAmount: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    advancePercent: { type: Number, min: 1, max: 100, default: 50 },
    requiredAdvance: { type: Number, default: 0 },
    balance: { type: Number, default: 0 },
    note: { type: String, trim: true, maxlength: 500 },
    validTill: Date,
    status: {
      type: String,
      enum: ['draft', 'generated', 'sent', 'accepted', 'changes', 'declined', 'expired'],
      default: 'draft',
      index: true,
    },
    declineReason: { type: String, trim: true, maxlength: 300 },
    history: [{ status: String, at: { type: Date, default: Date.now }, byName: String, note: String, _id: false }],
    createdBy: { type: ObjectId, ref: 'User' },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

quotationSchema.pre('validate', function computeTotals() {
  const before = Math.max(0, (this.cakePrice || 0) + (this.customisation || 0) + (this.deliveryCharge || 0) - (this.discount || 0));
  this.taxAmount = money((before * (this.taxPercent || 0)) / 100);
  this.total = money(before + this.taxAmount);
  this.requiredAdvance = Math.min(this.total, Math.ceil((this.total * (this.advancePercent || 50)) / 100));
  this.balance = money(this.total - this.requiredAdvance);
});

export const Quotation = mongoose.model('Quotation', quotationSchema);
