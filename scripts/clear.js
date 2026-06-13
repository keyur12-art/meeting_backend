require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../db/db');

const User = require('../collections/User');
const Organization = require('../collections/Organization');
const Meeting = require('../collections/Meeting');
const Client = require('../collections/Client');
const Location = require('../collections/Location');
const Document = require('../collections/Document');
const Reminder = require('../collections/Reminder');
const Notification = require('../collections/Notification');
const ActionItem = require('../collections/ActionItem');

async function run() {
  await connectDB();

  await Promise.all([
    User.deleteMany({}),
    Organization.deleteMany({}),
    Meeting.deleteMany({}),
    Client.deleteMany({}),
    Location.deleteMany({}),
    Document.deleteMany({}),
    Reminder.deleteMany({}),
    Notification.deleteMany({}),
    ActionItem.deleteMany({}),
  ]);

  console.log('✅ Saara data clear ho gaya!');
  await mongoose.disconnect();
}

run().catch((err) => { console.error(err); process.exit(1); });
