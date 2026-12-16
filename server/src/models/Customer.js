import mongoose from 'mongoose';
import { LEAD_SOURCES } from '../constants.js';
import { phoneKey } from '../lib/http.js';

const customerSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Name is required.'], trim: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 30 },
    phoneKey: { type: String, index: true },
    email: { type: String, trim: true, lowercase: true, maxlength: 160 },
    address: { type: String, trim: true, maxlength: 400 },
    birthday: Date,
    anniversary: Date,
    eggless: { type: Boolean, default: false },
    favouriteFlavour: { type: String, trim: true, maxlength: 60 },
    tags: [{ type: String, trim: true, maxlength: 30 }],
    notes: { type: String, trim: true, maxlength: 2000 },
    source: { type: String, enum: [...LEAD_SOURCES, 'other'], default: 'other' },
    isDemo: { type: Boolean, default: false },
    // Offers and reminders go out only after the customer said yes on WhatsApp.
    marketing: { consent: Boolean, at: Date, how: String },
    occasions: [{ occasion: String, label: String, date: Date, orderNo: String, _id: false }],
    feedback: [{ rating: String, orderNo: String, at: { type: Date, default: Date.now }, _id: false }],
    reminded: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

customerSchema.pre('validate', function setPhoneKey() {
  this.phoneKey = phoneKey(this.phone);
});

export const Customer = mongoose.model('Customer', customerSchema);
