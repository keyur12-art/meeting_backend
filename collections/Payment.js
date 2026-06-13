const mongoose = require('mongoose');

const PaymentSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    amount: { type: Number, required: true },
    currency: { type: String, default: 'INR' },
    status: { type: String, enum: ['pending', 'paid', 'failed', 'refunded', 'rejected'], default: 'pending', index: true },
    method: { type: String, enum: ['cash', 'bank_transfer', 'upi', 'card', 'cheque', 'other'], default: 'other' },
    meeting: { type: mongoose.Schema.Types.ObjectId, ref: 'Meeting' },
    client: { type: mongoose.Schema.Types.ObjectId, ref: 'Client' },
    plan: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan' },
    transactionRef: { type: String, trim: true },
    screenshotUrl: { type: String, trim: true },
    payerNote: { type: String },
    adminNote: { type: String },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    dueDate: { type: Date },
    paidAt: { type: Date },
    notes: { type: String },
  },
  { timestamps: true }
);

PaymentSchema.index({ organization: 1, status: 1 });
PaymentSchema.index({ createdBy: 1, plan: 1, status: 1 });

module.exports = mongoose.model('Payment', PaymentSchema);
