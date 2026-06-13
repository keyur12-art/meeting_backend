// Central error handler. Maps common Mongoose / DB errors to proper client
// status codes so bad input never leaks as a raw 500, and every error response
// has the same shape: { data: null, meta: {}, error: { message, details? } }.
function errorHandler(err, req, res, next) {
  let status = err.statusCode || err.status || 500;
  let message = err.message || 'Internal Server Error';
  let details;

  // Invalid ObjectId (e.g. /clients/abc, planId: "string") → 400, not a 500 cast crash.
  if (err.name === 'CastError') {
    status = 400;
    message = `Invalid ${err.path}: "${err.value}"`;
  }

  // Mongoose schema validation (required / enum / min / max …) → 400 with per-field details.
  else if (err.name === 'ValidationError' && err.errors) {
    status = 400;
    details = Object.values(err.errors).map((e) => e.message);
    message = details[0] || 'Validation failed';
  }

  // Duplicate key (unique index) → 409 Conflict.
  else if (err.code === 11000) {
    status = 409;
    const field = Object.keys(err.keyValue || {})[0];
    message = field ? `${field} already exists` : 'Duplicate value';
  }

  // Malformed JSON body → 400.
  else if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && 'body' in err)) {
    status = 400;
    message = 'Invalid JSON in request body';
  }

  // Bad JWT → 401.
  else if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    status = 401;
    message = 'Invalid or expired token';
  }

  if (status >= 500) console.error(err);

  res.status(status).json({
    data: null,
    meta: {},
    error: { message, ...((details || err.details) ? { details: details || err.details } : {}) },
  });
}

module.exports = errorHandler;
