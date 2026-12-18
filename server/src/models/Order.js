import mongoose from 'mongoose';
import { CAKE_SHAPES, LEAD_SOURCES, OCCASIONS, ORDER_STAGES, ORDER_STATUSES, PAYMENT_METHODS, RATINGS } from '../constants.js';

const { ObjectId } = mongoose.Schema.Types;

const itemSchema = new mongoose.Schema(
  {
    product: { type: ObjectId, ref: 'Product' },
    name: { type: String, required: [true, 'Each cake needs a name.'], trim: true, maxlength: 120 },
    flavour: { type: String, trim: true, maxlength: 60 },
    weightKg: { type: Number, min: 0, max: 100 },
    shape: { type: String, enum: CAKE_SHAPES, default: 'round' },
    // Which number, letter or other shape.
    shapeNote: { type: String, trim: true, maxlength: 80 },
    // Fresh cream, fondant… and regular, designer, photo cake… as picked on the website.
    cakeType: { type: String, trim: true, maxlength: 60 },
    cakeCategory: { type: String, trim: true, maxlength: 60 },
    // The design the customer asked for. They see it on their order; `notes` below are for the kitchen only.
    designNote: { type: String, trim: true, maxlength: 200 },
    tiers: { type: Number, min: 1, max: 6, default: 1 },
    eggless: { type: Boolean, default: false },
    quantity: { type: Number, min: [1, 'Quantity must be at least 1.'], max: 1000, default: 1 },
    unitPrice: { type: Number, min: [0, 'Price cannot be negative.'], default: 0 },
    messageOnCake: { type: String, trim: true, maxlength: 120 },
    notes: { type: String, trim: true, maxlength: 500 },
  },
  { _id: true }
);

const paymentSchema = new mongoose.Schema(
  {
    amount: { type: Number, required: true, min: [1, 'Payment must be more than zero.'] },
    method: { type: String, enum: PAYMENT_METHODS, default: 'upi' },
    note: { type: String, trim: true, maxlength: 200 },
    at: { type: Date, default: Date.now },
    by: { type: ObjectId, ref: 'User' },
    byName: String,
    // The payment request it came from (PAY-1001), so one payment is never added twice.
    ref: { type: String, maxlength: 40 },
  },
  { _id: true }
);

const orderSchema = new mongoose.Schema(
  {
    orderNo: { type: String, required: true, unique: true },
    customer: { type: ObjectId, ref: 'Customer', required: [true, 'Pick a customer.'], index: true },
    customerName: { type: String, trim: true },
    phone: { type: String, trim: true },
    items: {
      type: [itemSchema],
      validate: [(list) => list.length > 0, 'Add at least one cake to the order.'],
    },
    occasion: { type: String, enum: OCCASIONS, default: 'birthday' },
    fulfilment: { type: String, enum: ['delivery', 'pickup'], default: 'pickup' },
    dueAt: { type: Date, required: [true, 'Pick when the order is due.'], index: true },
    address: { type: String, trim: true, maxlength: 400 },
    deliveryCharge: { type: Number, min: 0, default: 0 },
    discount: { type: Number, min: 0, default: 0 },
    subtotal: { type: Number, default: 0 },
    taxAmount: { type: Number, min: 0, default: 0 },
    total: { type: Number, default: 0 },
    payments: [paymentSchema],
    amountPaid: { type: Number, default: 0 },
    paymentStatus: { type: String, enum: ['unpaid', 'partial', 'paid'], default: 'unpaid', index: true },
    status: { type: String, enum: ORDER_STATUSES, default: 'accepted', index: true },
    statusHistory: [
      {
        status: { type: String, enum: ORDER_STATUSES },
        at: { type: Date, default: Date.now },
        by: { type: ObjectId, ref: 'User' },
        byName: String,
        _id: false,
      },
    ],
    designNotes: { type: String, trim: true, maxlength: 2000 },
    remarks: { type: String, trim: true, maxlength: 2000 },
    customerAttachments: [{ file: { type: ObjectId, ref: 'MediaFile', required: true }, kind: { type: String, enum: ['image', 'audio'] }, fileName: String, mimeType: String, at: Date, _id: false }],
    referenceImage: {
      type: String,
      trim: true,
      maxlength: 1000,
      match: [/^https?:\/\//i, 'The reference image must be a web link starting with http.'],
    },
    source: { type: String, enum: [...LEAD_SOURCES, 'other'], default: 'other' },
    lead: { type: ObjectId, ref: 'Lead' },
    // Website login that placed the order, if the customer was logged in.
    account: { type: ObjectId, ref: 'WebAccount', index: true },
    createdBy: { type: ObjectId, ref: 'User' },
    isDemo: { type: Boolean, default: false },

    // --- Production, pickup and delivery. Older orders simply leave these empty. ---
    // One order for one accepted quotation, whatever arrives twice.
    quotation: { type: ObjectId, ref: 'Quotation', index: { unique: true, sparse: true } },
    enquiryId: String,
    stage: { type: String, enum: Object.keys(ORDER_STAGES) },
    stageHistory: [
      {
        stage: String,
        label: String,
        at: { type: Date, default: Date.now },
        by: { type: ObjectId, ref: 'User' },
        byName: String,
        note: { type: String, maxlength: 500 },
        _id: false,
      },
    ],
    store: { type: ObjectId, ref: 'Store' },
    chef: { type: ObjectId, ref: 'User' },
    deliveryPerson: { type: ObjectId, ref: 'User' },
    salesperson: { type: ObjectId, ref: 'User' },
    location: { lat: Number, lng: Number, text: { type: String, maxlength: 500 } },
    receiverName: { type: String, trim: true, maxlength: 120 },
    receiverPhone: { type: String, trim: true, maxlength: 30 },
    images: [{ file: { type: ObjectId, ref: 'MediaFile' }, at: { type: Date, default: Date.now }, _id: false }],
    voiceNotes: [{ file: { type: ObjectId, ref: 'MediaFile' }, at: { type: Date, default: Date.now }, byName: String, _id: false }],
    feedback: { rating: { type: String, enum: Object.keys(RATINGS) }, comment: { type: String, maxlength: 1000 }, at: Date },
    milestones: { type: mongoose.Schema.Types.Mixed, default: {} },
    // The order details sent to the customer on WhatsApp after a website order, and how that went.
    whatsapp: {
      state: { type: String, enum: ['waiting', 'sent', 'delivered', 'read', 'not_sent'] },
      at: Date,
      note: { type: String, maxlength: 300 },
      message: { type: String, maxlength: 40 },
      mediaNote: { type: String, maxlength: 300 },
    },
  },
  { timestamps: true, minimize: false }
);

const money = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Totals are always worked out here, never trusted from the browser.
orderSchema.pre('validate', function computeTotals() {
  this.subtotal = money(this.items.reduce((sum, item) => sum + (item.quantity || 0) * (item.unitPrice || 0), 0));
  this.total = money(Math.max(0, this.subtotal + (this.deliveryCharge || 0) + (this.taxAmount || 0) - (this.discount || 0)));
  this.amountPaid = money(this.payments.reduce((sum, p) => sum + (p.amount || 0), 0));
  if (this.amountPaid <= 0) this.paymentStatus = this.total === 0 ? 'paid' : 'unpaid';
  else this.paymentStatus = this.amountPaid >= this.total ? 'paid' : 'partial';
});

export const Order = mongoose.model('Order', orderSchema);
