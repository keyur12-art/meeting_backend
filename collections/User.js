const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    phone: { type: String, trim: true },
    passwordHash: { type: String, required: true },
    emailVerified: { type: Boolean, default: false },
    role: { type: String, enum: ['admin', 'user'], default: 'user' },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization' },
    avatarUrl: { type: String },
    notificationPrefs: {
      push: { type: Boolean, default: true },
      sms: { type: Boolean, default: false },
      email: { type: Boolean, default: true },
      whatsapp: { type: Boolean, default: false },
      voice: { type: Boolean, default: false },
      alarm: { type: Boolean, default: false },
    },
    // Firebase Cloud Messaging device tokens for push notifications (one per
    // device — a user can be logged in on several).
    fcmTokens: { type: [String], default: [] },
    trialEndsAt: { type: Date },
    subscriptionStatus: {
      type: String,
      enum: ['trial', 'active', 'expired'],
      default: 'trial',
    },
    subscriptionEndsAt: { type: Date },
    activePlan: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan' },
    // Queue of purchased plans. When a user buys a plan while another is still
    // active, the new one is queued to start when the current window ends — so
    // buying 2 plans runs them back-to-back instead of overwriting.
    planSchedule: [
      {
        _id: false,
        plan: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan' },
        startsAt: { type: Date },
        endsAt: { type: Date },
      },
    ],
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', UserSchema);
