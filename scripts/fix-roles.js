require('dotenv').config();
const mongoose = require('mongoose');

const connectDB = require('../db/db');
const User = require('../collections/User');

// One-time fix: make EVERY user a regular 'user', then promote only the given
// admin email(s) to 'admin'. Fixes data where everyone became admin because the
// old sign-up flow set role:'admin' whenever an organization name was provided.
//
// Usage:
//   node scripts/fix-roles.js admin@test.com
//   node scripts/fix-roles.js admin@test.com,boss@test.com
async function run() {
  const arg = process.argv[2] || 'admin@test.com';
  const adminEmails = arg.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

  await connectDB();

  // 1. Everyone → user
  const demoted = await User.updateMany({}, { $set: { role: 'user' } });

  // 2. Promote the designated admin(s). Admins are never subscription-gated,
  //    so mark them 'active' too.
  const promoted = await User.updateMany(
    { email: { $in: adminEmails } },
    { $set: { role: 'admin', subscriptionStatus: 'active' } }
  );

  const found = await User.find({ email: { $in: adminEmails } }).select('email role');
  const missing = adminEmails.filter((e) => !found.some((u) => u.email === e));

  console.log(`✅ Set ${demoted.modifiedCount ?? demoted.nModified} users to "user".`);
  console.log(`✅ Promoted ${promoted.modifiedCount ?? promoted.nModified} to "admin": ${found.map((u) => u.email).join(', ') || '(none)'}`);
  if (missing.length) {
    console.warn(`⚠ These admin emails were NOT found (no account): ${missing.join(', ')}`);
    console.warn('  → Register that account first, then re-run this script.');
  }

  const counts = await User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]);
  console.log('Role counts now:', counts.map((c) => `${c._id}: ${c.count}`).join(', '));

  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error(err);
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});
