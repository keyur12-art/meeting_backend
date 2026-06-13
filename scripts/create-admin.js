require('dotenv').config();
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

const connectDB = require('../db/db');
const User = require('../collections/User');
const Organization = require('../collections/Organization');

const DEFAULT_EMAIL = 'admin@test.com';
const DEFAULT_PASSWORD = 'Admin@12345';
const DEFAULT_NAME = 'Admin';
const DEFAULT_ORG_NAME = 'Admin Organization';

async function run() {
  const email = (process.argv[2] || DEFAULT_EMAIL).toLowerCase();
  const password = process.argv[3] || DEFAULT_PASSWORD;
  const name = process.argv[4] || DEFAULT_NAME;

  await connectDB();

  let user = await User.findOne({ email });
  const passwordHash = await bcrypt.hash(password, 10);

  if (user) {
    user.passwordHash = passwordHash;
    user.role = 'admin';
    if (!user.organization) {
      const org = await Organization.create({ name: DEFAULT_ORG_NAME });
      user.organization = org._id;
    }
    await user.save();
    console.log(`✅ Existing user upgraded to admin: ${user.email}`);
  } else {
    const org = await Organization.create({ name: DEFAULT_ORG_NAME });
    user = await User.create({
      name,
      email,
      passwordHash,
      role: 'admin',
      organization: org._id,
    });
    console.log(`✅ Admin user created: ${user.email}`);
  }

  console.log('\n---------------------------------------------');
  console.log(' Admin login credentials');
  console.log('---------------------------------------------');
  console.log(`  URL:      http://localhost:3000/admin/login`);
  console.log(`  Email:    ${email}`);
  console.log(`  Password: ${password}`);
  console.log('---------------------------------------------\n');

  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error(err);
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});
