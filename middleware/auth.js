const jwt = require('jsonwebtoken');
const User = require('../collections/User');

async function authRequired(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ data: null, meta: {}, error: { message: 'No token provided' } });

    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(payload.sub).select('-passwordHash');
    if (!user) return res.status(401).json({ data: null, meta: {}, error: { message: 'User not found' } });

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ data: null, meta: {}, error: { message: 'Invalid or expired token' } });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ data: null, meta: {}, error: { message: 'Forbidden' } });
    }
    next();
  };
}

module.exports = { authRequired, requireRole };
