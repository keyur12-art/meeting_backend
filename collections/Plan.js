const mongoose = require('mongoose');

const PaymentSettingsSchema = new mongoose.Schema(
  {
    upiId: { type: String, trim: true },
    upiName: { type: String, trim: true },
    bankName: { type: String, trim: true },
    accountName: { type: String, trim: true },
    accountNumber: { type: String, trim: true },
    ifsc: { type: String, trim: true },
    qrImageUrl: { type: String, trim: true },
    instructions: { type: String },
  },
  { _id: false }
);

const PlanSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String },
    price: { type: Number, required: true },
    currency: { type: String, default: 'INR' },
    duration: { type: String, enum: ['monthly', 'quarterly', 'yearly', 'one_time'], default: 'monthly' },
    durationDays: { type: Number },
    features: [{ type: String }],
    isActive: { type: Boolean, default: true },
    paymentSettings: { type: PaymentSettingsSchema, default: () => ({}) },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Plan', PlanSchema);
