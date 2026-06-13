const mongoose = require('mongoose');

const ReminderSchema = new mongoose.Schema(
  {
    meeting: { type: mongoose.Schema.Types.ObjectId, ref: 'Meeting', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    channel: { type: String, enum: ['push', 'in_app', 'email', 'sms', 'whatsapp', 'voice'], default: 'in_app' },
    scheduledAt: { type: Date, required: true, index: true },
    sentAt: { type: Date },
    status: { type: String, enum: ['pending', 'sent', 'failed', 'cancelled'], default: 'pending', index: true },
    attempts: { type: Number, default: 0 },
    message: { type: String },
  },
  { timestamps: true }
);

ReminderSchema.index({ status: 1, scheduledAt: 1 });

module.exports = mongoose.model('Reminder', ReminderSchema);
