const fs = require('fs');
const path = require('path');
const { fail } = require('../utilities/response');

// Lazy-load multer so the server boots even before `npm install multer`.
let multer = null;
try {
  multer = require('multer');
} catch (_) {
  multer = null;
}

const UPLOAD_ROOT = path.join(__dirname, '..', '..', 'uploads');
const AVATAR_DIR = path.join(UPLOAD_ROOT, 'avatars');

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

// Build a single-file multipart parser for the given field, storing to `subDir`.
function makeUploader(field, subDir) {
  if (!multer) {
    // multer not installed — respond clearly instead of crashing.
    return (req, res, _next) =>
      fail(res, 503, 'File upload is not available. Run: npm install multer');
  }

  const dest = path.join(UPLOAD_ROOT, subDir);
  ensureDir(dest);

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, dest),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
      const id = (req.user && req.user._id) || 'anon';
      cb(null, `${id}-${Date.now()}${ext}`);
    },
  });

  const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
    fileFilter: (_req, file, cb) => {
      if (/^image\/(png|jpe?g|webp|gif)$/.test(file.mimetype)) return cb(null, true);
      cb(new Error('Only image files (png, jpg, webp, gif) are allowed'));
    },
  }).single(field);

  // Wrap so multer errors become clean JSON responses.
  return (req, res, next) =>
    upload(req, res, (err) => {
      if (err) return fail(res, 400, err.message || 'Upload failed');
      next();
    });
}

// Public URL for a stored file, served from server.js static mount.
function publicUrl(req, subDir, filename) {
  return `${req.protocol}://${req.get('host')}/uploads/${subDir}/${filename}`;
}

ensureDir(AVATAR_DIR);

module.exports = {
  avatarUpload: makeUploader('avatar', 'avatars'),
  publicUrl,
  multerReady: !!multer,
};
