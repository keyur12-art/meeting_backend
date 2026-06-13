const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const asyncHandler = require('express-async-handler');

const User = require('../collections/User');
const Organization = require('../collections/Organization');
const OtpToken = require('../collections/OtpToken');
const { ok, created, fail } = require('../utilities/response');
const { refreshSubscription } = require('../utilities/subscription');
const { generateOtp } = require('../utilities/otp');
const { sendMail } = require('../utilities/mailer');
const { avatarUpload, publicUrl } = require('../middleware/upload');

const OTP_TTL_MIN = 10;
const OTP_MAX_ATTEMPTS = 5;

// Validate the latest unconsumed OTP for an email+purpose. With { consume: true }
// the token is marked consumed so it can never be reused; otherwise it's only
// checked (a "peek"), so a later step can still consume it.
async function checkOtp(email, otp, purpose, { consume = false } = {}) {
  const token = await OtpToken.findOne({ email, purpose, consumedAt: null }).sort({ createdAt: -1 });
  if (!token) return { ok: false, reason: 'No active OTP. Please request a new one.' };
  if (token.expiresAt < new Date()) {
    await token.deleteOne();
    return { ok: false, reason: 'OTP has expired. Please request a new one.' };
  }
  if (token.attempts >= OTP_MAX_ATTEMPTS) {
    await token.deleteOne();
    return { ok: false, reason: 'Too many incorrect attempts. Please request a new OTP.' };
  }
  const matched = await bcrypt.compare(String(otp), token.codeHash);
  if (!matched) {
    token.attempts += 1;
    await token.save();
    return { ok: false, reason: 'Invalid OTP.' };
  }
  if (consume) {
    token.consumedAt = new Date();
    await token.save();
  }
  return { ok: true, token };
}

function signToken(user) {
  return jwt.sign(
    { sub: user._id.toString(), role: user.role, org: user.organization?.toString() },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

// Resolve the organization's name (the company name) for an org id or a
// already-populated organization doc. Returns null when there's no org.
async function resolveCompanyName(organization) {
  if (!organization) return null;
  if (typeof organization === 'object' && organization.name) return organization.name;
  const org = await Organization.findById(organization).select('name');
  return org?.name || null;
}

// Standard user payload returned by register/login/adminLogin — includes the
// company (organization) name alongside the organization id.
async function buildUserPayload(user) {
  const orgId = user.organization && (user.organization._id || user.organization);
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    organization: orgId,
    companyName: await resolveCompanyName(user.organization),
  };
}

exports.register = asyncHandler(async (req, res) => {
  const { name, email, password, phone, organizationName } = req.body;
  if (!name || !email || !password) return fail(res, 400, 'name, email, password required');

  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) return fail(res, 409, 'Email already in use');

  let organization = null;
  if (organizationName) {
    organization = await Organization.create({ name: organizationName });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const trialEndsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const user = await User.create({
    name,
    email: email.toLowerCase(),
    passwordHash,
    phone,
    organization: organization?._id,
    // New sign-ups are always regular users. Admin access is granted manually
    // (via the role-fix script / DB), so providing an org name no longer makes
    // someone an admin.
    role: 'user',
    trialEndsAt,
    subscriptionStatus: 'trial',
  });

  const token = signToken(user);
  return ok(res, { token, user: await buildUserPayload(user) });
});

exports.login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return fail(res, 400, 'email and password required');

  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) return fail(res, 401, 'Invalid credentials');

  const matched = await bcrypt.compare(password, user.passwordHash);
  if (!matched) return fail(res, 401, 'Invalid credentials');

  const token = signToken(user);
  return ok(res, { token, user: await buildUserPayload(user) });
});

exports.adminLogin = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return fail(res, 400, 'email and password required');

  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) return fail(res, 401, 'Invalid credentials');
  if (user.role !== 'admin') return fail(res, 403, 'Admin access only');

  const matched = await bcrypt.compare(password, user.passwordHash);
  if (!matched) return fail(res, 401, 'Invalid credentials');

  const token = signToken(user);
  return ok(res, { token, user: await buildUserPayload(user) });
});

exports.me = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('-passwordHash');
  if (!user) return fail(res, 404, 'User not found');
  // Admins are never subject to subscription/trial expiry — keep them active.
  if (user.role === 'admin') {
    if (user.subscriptionStatus !== 'active') {
      user.subscriptionStatus = 'active';
      await user.save();
    }
  } else if (user.planSchedule && user.planSchedule.length) {
    // Re-evaluate the queued plans: the next plan auto-activates when the
    // current one's window ends, and status expires after the last window.
    const before = `${user.subscriptionStatus}|${user.activePlan}`;
    refreshSubscription(user);
    if (`${user.subscriptionStatus}|${user.activePlan}` !== before) await user.save();
  } else if (user.subscriptionStatus === 'trial' && user.trialEndsAt && new Date() > user.trialEndsAt) {
    // auto-expire trial for regular users
    user.subscriptionStatus = 'expired';
    await user.save();
  }
  return ok(res, {
    id: user._id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    avatarUrl: user.avatarUrl,
    role: user.role,
    organization: user.organization,
    companyName: await resolveCompanyName(user.organization),
    notificationPrefs: user.notificationPrefs,
    trialEndsAt: user.trialEndsAt,
    subscriptionStatus: user.subscriptionStatus,
    subscriptionEndsAt: user.subscriptionEndsAt,
    activePlan: user.activePlan,
  });
});

// Generate, store and email a fresh password-reset OTP for a normalized email.
// Replaces any previous active OTP. Returns the plaintext code (also emailed if
// SMTP is configured) so the UI can use it during development.
async function issueResetOtp(normEmail) {
  // Random 6-digit OTP (never a fixed/guessable code — a hardcoded OTP would let
  // anyone reset any account's password).
  const code = generateOtp(6);
  const codeHash = await bcrypt.hash(code, 10);

  // One active OTP per email — replace any previous one.
  await OtpToken.deleteMany({ email: normEmail, purpose: 'password_reset' });
  await OtpToken.create({
    email: normEmail,
    codeHash,
    purpose: 'password_reset',
    expiresAt: new Date(Date.now() + OTP_TTL_MIN * 60 * 1000),
  });

  // Best-effort email; the OTP is also returned to the caller.
  const subject = 'Your password reset code';
  const text = `Your OTP is ${code}. It will expire in ${OTP_TTL_MIN} minutes.\n\nIf you did not request this, please ignore this email.`;
  try {
    await sendMail({ to: normEmail, subject, text });
  } catch (_) {}

  return code;
}

// Issue a password-reset OTP for the email. The OTP is returned in the response
// (and emailed if SMTP is configured). Complete the reset via /auth/otp/verify.
exports.forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  if (!email) return fail(res, 400, 'email required');
  const normEmail = String(email).toLowerCase().trim();

  const user = await User.findOne({ email: normEmail });
  if (!user) return fail(res, 404, 'No account found with this email');

  const code = await issueResetOtp(normEmail);
  // Only expose the OTP in the response outside production (dev convenience). In
  // production it must be delivered via email only — returning it would let
  // anyone who knows an email reset that account.
  const body = process.env.NODE_ENV === 'production' ? { sent: true } : { sent: true, otp: code };
  return ok(res, body);
});

exports.logout = asyncHandler(async (req, res) => {
  return ok(res, { message: 'Logged out' });
});

exports.changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) return fail(res, 400, 'currentPassword and newPassword required');
  if (newPassword.length < 6) return fail(res, 400, 'Password must be at least 6 characters');

  const user = await User.findById(req.user._id);
  if (!user) return fail(res, 404, 'User not found');

  const matched = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!matched) return fail(res, 401, 'Current password is incorrect');

  user.passwordHash = await bcrypt.hash(newPassword, 10);
  await user.save();
  return ok(res, { message: 'Password changed successfully' });
});

// ─── OTP flows ──────────────────────────────────────────────────────────────

// Verify a password-reset OTP. Without `password` the OTP is only checked
// (peeked) so the UI can confirm the code before showing the new-password step.
// With `password` the OTP is consumed and the new password is set in one call.
exports.verifyOtp = asyncHandler(async (req, res) => {
  const { email, otp, password } = req.body;
  if (!email || !otp) return fail(res, 400, 'email and otp required');
  const settingPassword = password !== undefined;
  if (settingPassword && String(password).length < 6) {
    return fail(res, 400, 'Password must be at least 6 characters');
  }
  const normEmail = String(email).toLowerCase().trim();

  const result = await checkOtp(normEmail, otp, 'password_reset', { consume: settingPassword });
  if (!result.ok) return fail(res, 400, result.reason);

  if (!settingPassword) return ok(res, { verified: true });

  const user = await User.findOne({ email: normEmail });
  if (!user) return fail(res, 404, 'No account found with this email');

  user.passwordHash = await bcrypt.hash(String(password), 10);
  await user.save();
  return ok(res, { verified: true, message: 'Password updated successfully' });
});

// Resend a fresh password-reset OTP for the email.
exports.resendOtp = asyncHandler(async (req, res) => {
  const { email } = req.body;
  if (!email) return fail(res, 400, 'email required');
  const normEmail = String(email).toLowerCase().trim();

  const user = await User.findOne({ email: normEmail });
  if (!user) return fail(res, 404, 'No account found with this email');

  const code = await issueResetOtp(normEmail);
  // Only expose the OTP in the response outside production (dev convenience). In
  // production it must be delivered via email only — returning it would let
  // anyone who knows an email reset that account.
  const body = process.env.NODE_ENV === 'production' ? { sent: true } : { sent: true, otp: code };
  return ok(res, body);
});

// Update own profile. Accepts JSON or multipart/form-data (with optional `avatar` file).
exports.updateProfile = [
  avatarUpload,
  asyncHandler(async (req, res) => {
    const allowed = ['name', 'phone', 'avatarUrl'];
    const update = {};
    for (const k of allowed) if (req.body[k] !== undefined) update[k] = req.body[k];

    if (req.file) update.avatarUrl = publicUrl(req, 'avatars', req.file.filename);

    const user = await User.findByIdAndUpdate(req.user._id, update, { new: true }).select('-passwordHash');
    return ok(res, user);
  }),
];
