import mongoose from 'mongoose';
import { phoneKey } from '../lib/http.js';

const { ObjectId } = mongoose.Schema.Types;

// A customer's login on the website (mobile number + OTP). Linked to the CRM customer with the same number.
const addressSchema = new mongoose.Schema({
  label: { type: String, trim: true, maxlength: 30, default: 'Home' },
  line: { type: String, trim: true, required: [true, 'Enter the address.'], maxlength: 400 },
});

const webAccountSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Name is required.'], trim: true, maxlength: 120 },
    phone: { type: String, required: [true, 'Mobile number is required.'], trim: true, maxlength: 30 },
    phoneKey: { type: String, unique: true, index: true },
    email: { type: String, trim: true, lowercase: true, maxlength: 160 },
    // Raised on "log out everywhere" or when blocked: every older login stops working.
    tokenVersion: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
    addresses: {
      type: [addressSchema],
      validate: [(list) => list.length <= 5, 'You can save up to 5 addresses.'],
    },
    customer: { type: ObjectId, ref: 'Customer' },
    lastLoginAt: Date,
  },
  { timestamps: true }
);

webAccountSchema.pre('validate', function setPhoneKey() {
  this.phoneKey = phoneKey(this.phone);
});

export const WebAccount = mongoose.model('WebAccount', webAccountSchema);
