const router = require('express').Router();
const asyncHandler = require('express-async-handler');
const User = require('../collections/User');
const { authRequired } = require('../middleware/auth');
const { ok, fail } = require('../utilities/response');
const { safeSearchRegex } = require('../utilities/regex');
const { avatarUpload, publicUrl } = require('../middleware/upload');

router.get(
  '/',
  authRequired,
  asyncHandler(async (req, res) => {
    const filter = req.user.organization ? { organization: req.user.organization } : {};
    if (req.query.q) {
      const rx = safeSearchRegex(req.query.q);
      filter.$or = [{ name: rx }, { email: rx }];
    }
    const users = await User.find(filter).select('-passwordHash').limit(100).sort({ name: 1 });
    return ok(res, users);
  })
);

// Update own profile. Accepts JSON or multipart/form-data (with optional `avatar` file).
router.put(
  '/me',
  authRequired,
  avatarUpload,
  asyncHandler(async (req, res) => {
    const allowed = ['name', 'phone', 'avatarUrl'];
    const update = {};
    for (const k of allowed) if (req.body[k] !== undefined) update[k] = req.body[k];

    // An uploaded file wins over any avatarUrl text field.
    if (req.file) update.avatarUrl = publicUrl(req, 'avatars', req.file.filename);

    const user = await User.findByIdAndUpdate(req.user._id, update, { new: true }).select('-passwordHash');
    return ok(res, user);
  })
);

// Register an FCM device token for push notifications. Idempotent — the same
// token isn't added twice ($addToSet).
router.post(
  '/fcm-token',
  authRequired,
  asyncHandler(async (req, res) => {
    const { token, fcmToken } = req.body;
    const t = (token || fcmToken || '').trim();
    if (!t) return fail(res, 400, 'token is required');
    await User.findByIdAndUpdate(req.user._id, { $addToSet: { fcmTokens: t } });
    return ok(res, { registered: true });
  })
);

// Remove an FCM device token (e.g. on logout / app uninstall).
router.delete(
  '/fcm-token',
  authRequired,
  asyncHandler(async (req, res) => {
    const { token, fcmToken } = req.body;
    const t = (token || fcmToken || '').trim();
    if (!t) return fail(res, 400, 'token is required');
    await User.findByIdAndUpdate(req.user._id, { $pull: { fcmTokens: t } });
    return ok(res, { removed: true });
  })
);

module.exports = router;
