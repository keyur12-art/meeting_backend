const mongoose = require('mongoose');

const ClientSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    company: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    phone: { type: String, trim: true },
    crmRef: { type: String, trim: true },
    notes: { type: String },
    // 'lead' = contact captured from a meeting form (hidden from Clients tab).
    // 'client' = explicitly promoted via "Add client" or "Convert to client".
    status: { type: String, enum: ['lead', 'client'], default: 'lead', index: true },
    // True when this client was promoted from a 'lead' (the Interested pool) —
    // lets the Clients list mark contacts that originated as leads.
    convertedFromLead: { type: Boolean, default: false },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    customFields: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

ClientSchema.index({ organization: 1, name: 1 });

// Expose readable India-time (IST = UTC+5:30) copies of the timestamps so
// clients (web / Flutter) don't have to convert. Raw UTC fields stay as-is.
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
  return ret;
}
ClientSchema.set('toJSON', { transform: addISTtimes });
ClientSchema.set('toObject', { transform: addISTtimes });

module.exports = mongoose.model('Client', ClientSchema);
