const router = require('express').Router();
const asyncHandler = require('express-async-handler');
const Doc = require('../collections/Document');
const { authRequired } = require('../middleware/auth');
const { ok, created, fail } = require('../utilities/response');

router.use(authRequired);

function scopeFilter(req) {
  const f = {};
  if (req.user.organization) f.organization = req.user.organization;
  else f.createdBy = req.user._id;
  return f;
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter = scopeFilter(req);
    if (req.query.meeting) filter.meeting = req.query.meeting;
    if (req.query.client) filter.client = req.query.client;
    if (req.query.type) filter.type = req.query.type;
    const list = await Doc.find(filter).sort({ updatedAt: -1 }).limit(500);
    return ok(res, list);
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { title, content, type, meeting, client, sharedWith } = req.body;
    if (!title) return fail(res, 400, 'title required');
    const d = await Doc.create({
      title,
      content: content || '',
      type: type || 'custom',
      meeting,
      client,
      sharedWith: sharedWith || [],
      organization: req.user.organization,
      createdBy: req.user._id,
    });
    return created(res, d);
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const d = await Doc.findOne({ _id: req.params.id, ...scopeFilter(req) });
    if (!d) return fail(res, 404, 'Document not found');
    return ok(res, d);
  })
);

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const allowed = ['title', 'content', 'type', 'meeting', 'client', 'sharedWith'];
    const update = { $inc: { version: 1 } };
    update.$set = {};
    for (const k of allowed) if (req.body[k] !== undefined) update.$set[k] = req.body[k];
    const d = await Doc.findOneAndUpdate(
      { _id: req.params.id, ...scopeFilter(req) },
      update,
      { new: true }
    );
    if (!d) return fail(res, 404, 'Document not found');
    return ok(res, d);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const d = await Doc.findOneAndDelete({ _id: req.params.id, ...scopeFilter(req) });
    if (!d) return fail(res, 404, 'Document not found');
    return ok(res, { id: req.params.id });
  })
);

module.exports = router;
