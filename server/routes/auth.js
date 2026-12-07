const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { authenticateToken, optionalAuth } = require('../middleware/auth');

// Routes publiques & gestion session/CSRF
router.get('/csrf', authController.getCsrf);
router.get('/session', authController.getSession);
router.post('/register', authController.register);
router.post('/login', authController.login);
router.post('/refresh', authController.refreshSession);
router.post('/logout', authController.logout);

// Routes utilisateur : /me tolère les visiteurs (200 user: null) et renvoie 401 si cookie/jeton expiré
router.get('/me', optionalAuth, authController.getMe);
router.put('/profile', authenticateToken, authController.updateProfile);
router.put('/change-password', authenticateToken, authController.changePassword);

module.exports = router;
