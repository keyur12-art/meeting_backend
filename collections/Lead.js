const mongoose = require('mongoose');

const FollowUpSchema = new mongoose.Schema(
  {
    note: { type: String, trim: true },
    scheduledAt: { type: Date },
    doneAt: { type: Date },
    callOutcome: {
      type: String,
      enum: ['answered', 'no_answer', 'busy', 'callback', 'wrong_number'],
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const LeadSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    company: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    phone: { type: String, trim: true },
    source: { type: String, trim: true },
    priority: {
      type: String,
      default: 'medium',
      index: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost', 'completed'],
      default: 'new',
      index: true,
    },
    value: { type: Number, default: 0 },
    notes: { type: String },
    nextFollowUpAt: { type: Date, index: true },
    lastContactedAt: { type: Date },
    lastCallOutcome: {
      type: String,
      enum: ['answered', 'no_answer', 'busy', 'callback', 'wrong_number'],
    },
    statusTags: {
      type: [String],
      // Must stay in sync with the frontend `StatusTag` type (types/index.ts).
      enum: ['pending', 'confirmed', 'cancelled', 'contacted', 'not_answered', 'call_back', 'interested', 'success', 'lost'],
      default: [],
    },
    followUps: { type: [FollowUpSchema], default: [] },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

LeadSchema.index({ organization: 1, status: 1, nextFollowUpAt: 1 });

// Readable India-time (IST = UTC+5:30) copies of the timestamps. Raw UTC stays.
function toIST(date) {
  if (!date) return null;
  const d = new Date(date);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  });
}
function addISTtimes(_doc, ret) {
  if (ret.createdAt) ret.createdAtIST = toIST(ret.createdAt);
  if (ret.updatedAt) ret.updatedAtIST = toIST(ret.updatedAt);
  if (ret.nextFollowUpAt) ret.nextFollowUpAtIST = toIST(ret.nextFollowUpAt);
  return ret;
}
LeadSchema.set('toJSON', { transform: addISTtimes });
LeadSchema.set('toObject', { transform: addISTtimes });

module.exports = mongoose.model('Lead', LeadSchema);
