import mongoose from 'mongoose';
import { JOBS, ROLES } from '../constants.js';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Name is required.'], trim: true, maxlength: 80 },
    email: {
      type: String,
      required: [true, 'Email is required.'],
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: 160,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address.'],
    },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, default: 'staff' },
    active: { type: Boolean, default: true },
    jobs: { type: [{ type: String, enum: JOBS }], default: [] },
    phone: { type: String, trim: true, maxlength: 30 },
    // Off while on leave: new leads and orders skip this person.
    available: { type: Boolean, default: true },
    // Raised when the password changes or the account is switched off, which ends every open session.
    tokenVersion: { type: Number, default: 0 },
    lastLoginAt: Date,
  },
  { timestamps: true }
);

userSchema.methods.toPublic = function toPublic() {
  return {
    _id: this._id,
    name: this.name,
    email: this.email,
    role: this.role,
    active: this.active,
    jobs: [...(this.jobs || [])],
    phone: this.phone || '',
    available: this.available !== false,
    lastLoginAt: this.lastLoginAt,
    createdAt: this.createdAt,
  };
};

export const User = mongoose.model('User', userSchema);
