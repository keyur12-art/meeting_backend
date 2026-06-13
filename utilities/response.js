function ok(res, data, meta = {}) {
  return res.json({ data, meta, error: null });
}

// Create responses also return 200 (not 201) so clients that only treat 200 as
// success (e.g. the mobile app) accept them uniformly.
function created(res, data, meta = {}) {
  return res.status(200).json({ data, meta, error: null });
}

function fail(res, status, message, details) {
  return res.status(status).json({ data: null, meta: {}, error: { message, ...(details ? { details } : {}) } });
}

module.exports = { ok, created, fail };
