const router = require('express').Router();
const ctrl = require('../controllers/auth.controller');
const { authRequired } = require('../middleware/auth');

router.post('/register', ctrl.register);
router.post('/login', ctrl.login);
router.post('/admin/login', ctrl.adminLogin);
router.post('/logout', authRequired, ctrl.logout);
router.get('/me', authRequired, ctrl.me);
router.put('/profile', authRequired, ctrl.updateProfile);
router.post('/forgot-password', ctrl.forgotPassword);
router.post('/change-password', authRequired, ctrl.changePassword);

// OTP flows
router.post('/otp/verify', ctrl.verifyOtp);
router.post('/resend-otp', ctrl.resendOtp);

module.exports = router;
