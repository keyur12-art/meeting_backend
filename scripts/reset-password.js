require('dotenv').config();
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

const connectDB = require('../db/db');
const User = require('../collections/User');

async function run() {
  const email = process.argv[2];
  const newPassword = process.argv[3];
  const roleArg = process.argv[4];

  if (!email || !newPassword) {
    console.error('Usage: node scripts/reset-password.js <email> <newPassword> [role]');
    console.error('  role (optional): admin | user');
    process.exit(1);
  }

  await connectDB();

  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    console.error(`User with email "${email}" not found.`);
    await mongoose.disconnect();
    process.exit(1);
  }

  user.passwordHash = await bcrypt.hash(newPassword, 10);
  if (roleArg) {
    const allowed = ['admin', 'user'];
    if (!allowed.includes(roleArg)) {
      console.error(`Invalid role "${roleArg}". Allowed: ${allowed.join(', ')}`);
      await mongoose.disconnect();
      process.exit(1);
    }
    user.role = roleArg;
  }
  await user.save();

  console.log(`✅ Password updated for ${user.email} (role: ${user.role})`);
  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error(err);
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});
