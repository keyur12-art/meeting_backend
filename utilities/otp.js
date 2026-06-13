const crypto = require('crypto');

// Numeric OTP, zero-padded so leading zeros are preserved.
function generateOtp(length = 6) {
  const max = 10 ** length;
  return String(crypto.randomInt(0, max)).padStart(length, '0');
}

module.exports = { generateOtp };
