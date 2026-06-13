const mongoose = require('mongoose');

const LeadOptionSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['source', 'priority'],
      required: true,
      index: true,
    },
    value: { type: String, required: true, trim: true },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

LeadOptionSchema.index(
  { organization: 1, type: 1, value: 1 },
  { unique: true, collation: { locale: 'en', strength: 2 } }
);

module.exports = mongoose.model('LeadOption', LeadOptionSchema);
