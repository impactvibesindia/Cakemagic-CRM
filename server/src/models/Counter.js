import mongoose from 'mongoose';

const counterSchema = new mongoose.Schema({
  _id: String,
  seq: { type: Number, default: 0 },
});

export const Counter = mongoose.model('Counter', counterSchema);

export async function nextOrderNo() {
  const counter = await Counter.findByIdAndUpdate('order', { $inc: { seq: 1 } }, { returnDocument: 'after', upsert: true });
  return `CM-${1000 + counter.seq}`;
}

// Enquiry, quotation and payment numbers: CME-1001, Q-1001, PAY-1001.
const PREFIX = { enquiry: 'CME', quotation: 'Q', payment: 'PAY' };
export async function nextNumber(kind) {
  const counter = await Counter.findByIdAndUpdate(kind, { $inc: { seq: 1 } }, { returnDocument: 'after', upsert: true });
  return `${PREFIX[kind]}-${1000 + counter.seq}`;
}
