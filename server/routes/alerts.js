const express = require('express');
const { authenticateToken } = require('../middleware/auth');
const { requireAdmin } = require('../middleware/roles');
const alertsController = require('../controllers/alertsController');

const savedSearchesRouter = express.Router();
savedSearchesRouter.use(authenticateToken);
savedSearchesRouter.get('/', alertsController.listSavedSearches);
savedSearchesRouter.post('/', alertsController.createSavedSearch);
savedSearchesRouter.patch('/:id', alertsController.updateSavedSearch);
savedSearchesRouter.delete('/:id', alertsController.deleteSavedSearch);

const alertsRouter = express.Router();

// Tâche externe (Cron Hostinger ou planificateur externe) protégée par clé secrète CRON_SECRET dans l'en-tête HTTP
alertsRouter.post('/process', alertsController.processAlertsCron);
alertsRouter.get('/process', alertsController.processAlertsCron);

// Routes utilisateur connecté (notifications in-app d'alertes)
alertsRouter.get('/notifications', authenticateToken, alertsController.listInAppNotifications);
alertsRouter.patch('/notifications/:id/read', authenticateToken, alertsController.markInAppNotificationRead);
alertsRouter.post('/notifications/read-all', authenticateToken, alertsController.markAllInAppNotificationsRead);
alertsRouter.delete('/notifications/:id', authenticateToken, alertsController.deleteInAppNotification);

// Supervision et test manuel réservé aux administrateurs
alertsRouter.get('/admin-stats', authenticateToken, requireAdmin, alertsController.getAdminAlertsStats);
alertsRouter.post('/admin-run', authenticateToken, requireAdmin, alertsController.adminRunAlerts);

module.exports = {
  savedSearchesRouter,
  alertsRouter,
};
