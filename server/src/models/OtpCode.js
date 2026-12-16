import mongoose from 'mongoose';

// One login code per mobile number. Only a hash of the code is kept, and MongoDB deletes it once expired.
const otpCodeSchema = new mongoose.Schema({
  phoneKey: { type: String, required: true, unique: true },
  codeHash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  sentAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
});

otpCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const OtpCode = mongoose.model('OtpCode', otpCodeSchema);
