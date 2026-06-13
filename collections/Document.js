const mongoose = require('mongoose');

const DocumentSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    content: { type: String, default: '' },
    type: {
      type: String,
      enum: ['mom', 'agenda', 'brief', 'follow_up', 'proposal', 'custom'],
      default: 'custom',
    },
    meeting: { type: mongoose.Schema.Types.ObjectId, ref: 'Meeting' },
    client: { type: mongoose.Schema.Types.ObjectId, ref: 'Client' },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    version: { type: Number, default: 1 },
    sharedWith: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true }
);

DocumentSchema.index({ meeting: 1 });
DocumentSchema.index({ client: 1 });
DocumentSchema.index({ createdBy: 1 });
// /documents list is filtered by organization and sorted by updatedAt;
// match the actual query to avoid a collection scan.
DocumentSchema.index({ organization: 1, updatedAt: -1 });

module.exports = mongoose.model('Document', DocumentSchema);
