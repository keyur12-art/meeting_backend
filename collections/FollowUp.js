const mongoose = require('mongoose');

// One outcome log entry on a follow-up (Called / Emailed / Messaged / Met /
// Voicemail / Rescheduled / No response / Next meeting / Create meeting /
// Converted / free note).
const LogSchema = new mongoose.Schema(
  {
    kind: {
      type: String,
      enum: [
        'called', 'emailed', 'messaged', 'met', 'voicemail',
        'rescheduled', 'no_response', 'next_meeting', 'create_meeting',
        'converted', 'note',
      ],
      required: true,
    },
    text: { type: String, trim: true },
    at: { type: Date, default: Date.now },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: true }
);

const FollowUpSchema = new mongoose.Schema(
  {
    title: { type: String, trim: true },

    // Optional links to the records this follow-up belongs to.
    client: { type: mongoose.Schema.Types.ObjectId, ref: 'Client' },
    lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead' },
    meeting: { type: mongoose.Schema.Types.ObjectId, ref: 'Meeting' },

    // Denormalised contact info so the list renders without extra lookups.
    contactName: { type: String, trim: true },
    contactPhone: { type: String, trim: true },
    company: { type: String, trim: true },

    // When the follow-up is due, and how it should be done.
    scheduledAt: { type: Date, index: true },
    mode: {
      type: String,
      enum: ['call', 'email', 'sms', 'meeting', 'whatsapp', 'online', 'offline', 'other'],
      default: 'call',
    },
    notes: { type: String },

    status: {
      type: String,
      enum: ['pending', 'completed', 'cancelled'],
      default: 'pending',
      index: true,
    },
    completedAt: { type: Date },

    logs: { type: [LogSchema], default: [] },

    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

FollowUpSchema.index({ organization: 1, status: 1, scheduledAt: 1 });

module.exports = mongoose.model('FollowUp', FollowUpSchema);
