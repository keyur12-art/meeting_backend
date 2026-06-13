const router = require('express').Router();
const asyncHandler = require('express-async-handler');
const Location = require('../collections/Location');
const { authRequired } = require('../middleware/auth');
const { ok, created, fail } = require('../utilities/response');

router.use(authRequired);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter = { $or: [{ savedBy: req.user._id }] };
    if (req.user.organization) filter.$or.push({ organization: req.user.organization });
    const list = await Location.find(filter).sort({ name: 1 });
    return ok(res, list);
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { name, address, latitude, longitude, geofenceRadiusM } = req.body;
    if (!name) return fail(res, 400, 'name required');
    const loc = await Location.create({
      name,
      address,
      latitude,
      longitude,
      geofenceRadiusM,
      savedBy: req.user._id,
      organization: req.user.organization,
    });
    return created(res, loc);
  })
);

function locScope(req) {
  const or = [{ savedBy: req.user._id }];
  if (req.user.organization) or.push({ organization: req.user.organization });
  return { $or: or };
}

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const loc = await Location.findOne({ _id: req.params.id, ...locScope(req) });
    if (!loc) return fail(res, 404, 'Location not found');
    return ok(res, loc);
  })
);

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const allowed = ['name', 'address', 'latitude', 'longitude', 'geofenceRadiusM'];
    const update = {};
    for (const k of allowed) if (req.body[k] !== undefined) update[k] = req.body[k];
    const loc = await Location.findOneAndUpdate(
      { _id: req.params.id, ...locScope(req) },
      update,
      { new: true }
    );
    if (!loc) return fail(res, 404, 'Location not found');
    return ok(res, loc);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const loc = await Location.findOneAndDelete({ _id: req.params.id, ...locScope(req) });
    if (!loc) return fail(res, 404, 'Location not found');
    return ok(res, { id: req.params.id });
  })
);

module.exports = router;
