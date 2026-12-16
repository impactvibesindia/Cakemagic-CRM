import mongoose from 'mongoose';
import { PAYMENT_PURPOSES } from '../constants.js';

const { ObjectId } = mongoose.Schema.Types;

// One request for money. It becomes "paid" only through the payment gateway or a staff member who
// checked that the money arrived. A screenshot from the customer is kept as a proof to look at, no more.
const paymentSchema = new mongoose.Schema(
  {
    payNo: { type: String, required: true, unique: true },
    lead: { type: ObjectId, ref: 'Lead', index: true },
    quotation: { type: ObjectId, ref: 'Quotation' },
    order: { type: ObjectId, ref: 'Order', index: true },
    purpose: { type: String, enum: Object.keys(PAYMENT_PURPOSES), required: true },
    amount: { type: Number, required: true, min: 1 },
    status: { type: String, enum: ['pending', 'paid', 'failed', 'expired', 'cancelled'], default: 'pending', index: true },
    gateway: { type: String, enum: ['razorpay', 'manual'], default: 'manual' },
    linkId: { type: String, index: { unique: true, sparse: true } },
    shortUrl: String,
    expiresAt: Date,
    // The gateway's own payment number: the same payment can never be counted twice.
    gatewayPaymentId: { type: String, index: { unique: true, sparse: true } },
    method: String,
    proofs: [{ file: { type: ObjectId, ref: 'MediaFile' }, at: { type: Date, default: Date.now }, note: String, _id: false }],
    verifiedHow: { type: String, enum: ['webhook', 'gateway-check', 'staff', 'test'] },
    verifiedBy: { type: ObjectId, ref: 'User' },
    verifiedByName: String,
    paidAt: Date,
    // Set once the money is on the order.
    appliedAt: Date,
    checkedAt: Date,
    failReason: { type: String, maxlength: 300 },
    note: { type: String, trim: true, maxlength: 300 },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const Payment = mongoose.model('Payment', paymentSchema);
