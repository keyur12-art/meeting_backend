const mongoose = require('mongoose');

const LocationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    address: { type: String, trim: true },
    latitude: { type: Number },
    longitude: { type: Number },
    geofenceRadiusM: { type: Number, default: 100 },
    savedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization' },
  },
  { timestamps: true }
);

LocationSchema.index({ savedBy: 1 });
LocationSchema.index({ organization: 1 });

module.exports = mongoose.model('Location', LocationSchema);
