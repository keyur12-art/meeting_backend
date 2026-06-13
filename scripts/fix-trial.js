require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../db/db');
const User = require('../collections/User');

async function run() {
  await connectDB();
  const trialEndsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const result = await User.updateMany(
    { trialEndsAt: { $exists: false } },
    { $set: { trialEndsAt, subscriptionStatus: 'trial' } }
  );
  console.log(`✅ Updated ${result.modifiedCount} users with 7-day trial`);
  await mongoose.disconnect();
}

run().catch((err) => { console.error(err); process.exit(1); });
