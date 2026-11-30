/**
 * Tests Unitaires : Moteur d'alertes (P2), Favoris sync & RBAC Recherches enregistrées
 */

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';

const realPool = require('../config/database');
const alertsService = require('../services/alertsService');
const alertsController = require('../controllers/alertsController');
const favoritesController = require('../controllers/favoritesController');

after(async () => {
  await realPool.end();
});

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe('AlertsService - Sécurité CRON_SECRET & échappement HTML', () => {
  it('valide les en-têtes X-Cron-Secret et Authorization Bearer en temps constant', () => {
    const prevSecret = process.env.CRON_SECRET;
    try {
      delete process.env.CRON_SECRET;
      assert.equal(alertsService.verifyCronSecretHeader({ headers: {} }).status, 503);

      process.env.CRON_SECRET = 'super_secret_cron_key_2026';
      assert.equal(alertsService.verifyCronSecretHeader({ headers: {} }).status, 401);
      assert.equal(
        alertsService.verifyCronSecretHeader({ headers: { 'x-cron-secret': 'wrong' } }).status,
        403
      );
      assert.equal(
        alertsService.verifyCronSecretHeader({
          headers: { 'x-cron-secret': 'super_secret_cron_key_2026' },
        }).ok,
        true
      );
      assert.equal(
        alertsService.verifyCronSecretHeader({
          headers: { authorization: 'Bearer super_secret_cron_key_2026' },
        }).ok,
        true
      );
    } finally {
      if (prevSecret === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = prevSecret;
    }
  });

  it('échappe les caractères HTML dangereux pour les e-mails d’alerte', () => {
    const escaped = alertsService.escapeHtml('<script>alert("xss")</script> & \'test\'');
    assert.equal(
      escaped,
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;test&#39;'
    );
  });
});

describe('AlertsService - Disponibilité, correspondance & déduplication', () => {
  it('exclut les biens loués, vendus, expirés ou inactifs > 90 jours', () => {
    const now = Date.parse('2026-11-28T12:00:00.000Z');
    const recentIso = '2026-11-15T12:00:00.000Z';
    const oldIso = '2026-08-01T12:00:00.000Z'; // > 90 jours

    assert.equal(
      alertsService.isPropertyAvailableForAlerts(
        { published: true, status: 'for-rent', listingStatus: 'PUBLISHED', updatedAt: recentIso },
        now
      ),
      true
    );
    assert.equal(
      alertsService.isPropertyAvailableForAlerts(
        { published: true, status: 'for-rent', listingStatus: 'RENTED', updatedAt: recentIso },
        now
      ),
      false
    );
    assert.equal(
      alertsService.isPropertyAvailableForAlerts(
        { published: true, status: 'sold', listingStatus: 'PUBLISHED', updatedAt: recentIso },
        now
      ),
      false
    );
    assert.equal(
      alertsService.isPropertyAvailableForAlerts(
        { published: true, status: 'for-rent', listingStatus: 'PUBLISHED', updatedAt: oldIso },
        now
      ),
      false
    );
  });

  it('respecte la fréquence quotidienne (~23h) sauf forceDaily', () => {
    const now = Date.parse('2026-11-28T12:00:00.000Z');
    const fiveHoursAgo = new Date(now - 5 * 60 * 60 * 1000).toISOString();
    const twentyFiveHoursAgo = new Date(now - 25 * 60 * 60 * 1000).toISOString();

    assert.equal(
      alertsService.isSearchDueForRun(
        { notify_frequency: 'daily', last_notified_at: fiveHoursAgo },
        'all',
        false,
        now
      ),
      false
    );
    assert.equal(
      alertsService.isSearchDueForRun(
        { notify_frequency: 'daily', last_notified_at: fiveHoursAgo },
        'all',
        true,
        now
      ),
      true
    );
    assert.equal(
      alertsService.isSearchDueForRun(
        { notify_frequency: 'daily', last_notified_at: twentyFiveHoursAgo },
        'daily',
        false,
        now
      ),
      true
    );
  });

  it('crée la notification in-app, envoie l’e-mail et déduplique au second passage', async () => {
    const now = Date.parse('2026-11-28T12:00:00.000Z');
    const createdSearchIso = '2026-11-28T10:00:00.000Z';
    const createdPropIso = '2026-11-28T11:00:00.000Z';

    const notificationsDb = [];
    const deliveriesDb = [];
    const sentEmails = [];

    const mockDb = {
      async query(sql, params = []) {
        if (sql.includes('CREATE TABLE IF NOT EXISTS')) {
          return [{ affectedRows: 0 }];
        }
        if (sql.includes('FROM saved_searches ss')) {
          return [[
            {
              id: 'ss_1',
              user_id: 'usr_client_1',
              user_name: 'Nadine K.',
              user_email: 'nadine@example.cd',
              title: 'Appartements Gombe <= 2000$',
              filters_json: JSON.stringify({
                status: 'for-rent',
                type: 'apartment',
                commune: 'Gombe',
                maxPrice: 2000,
              }),
              notify_frequency: 'instant',
              is_active: 1,
              last_notified_at: null,
              created_at: createdSearchIso,
            },
          ]];
        }
        if (sql.includes('FROM properties p')) {
          return [[
            {
              id: 'prop_match_1',
              title: 'Bel appartement vue fleuve',
              description: 'Lumineux 2 chambres',
              price: 1800,
              currency: 'USD',
              period: 'month',
              type: 'apartment',
              status: 'for-rent',
              commune: 'Gombe',
              quartier: 'Centre-Ville',
              bedrooms: 2,
              bathrooms: 2,
              area: 110,
              amenities: '[]',
              custom_fields: '{}',
              published: 1,
              listing_status: 'PUBLISHED',
              created_at: createdPropIso,
              updated_at: createdPropIso,
            },
            {
              id: 'prop_too_expensive',
              title: 'Penthouse luxe',
              price: 4500,
              currency: 'USD',
              type: 'apartment',
              status: 'for-rent',
              commune: 'Gombe',
              published: 1,
              listing_status: 'PUBLISHED',
              created_at: createdPropIso,
              updated_at: createdPropIso,
            },
          ]];
        }
        if (sql.includes('SELECT property_id FROM alert_deliveries WHERE saved_search_id = ?')) {
          return [deliveriesDb.filter((d) => d.saved_search_id === params[0])];
        }
        if (sql.includes('INSERT INTO in_app_notifications')) {
          notificationsDb.push({ id: params[0], user_id: params[1], saved_search_id: params[2], title: params[4] });
          return [{ affectedRows: 1 }];
        }
        if (sql.includes('INSERT IGNORE INTO alert_deliveries')) {
          const exists = deliveriesDb.some(
            (d) => d.saved_search_id === params[1] && d.property_id === params[2]
          );
          if (!exists) {
            deliveriesDb.push({
              id: params[0],
              saved_search_id: params[1],
              property_id: params[2],
              user_id: params[3],
              channel: params[4],
            });
          }
          return [{ affectedRows: exists ? 0 : 1 }];
        }
        return [[]];
      },
    };

    const emailSender = async (payload) => {
      sentEmails.push(payload);
      return { delivered: true, channel: 'smtp' };
    };

    const firstRun = await alertsService.processSavedSearchAlerts({
      db: mockDb,
      frequency: 'instant',
      emailSender,
      nowMs: now,
    });

    assert.equal(firstRun.checkedSearches, 1);
    assert.equal(firstRun.triggeredSearches, 1);
    assert.equal(firstRun.matchedListingsCount, 1);
    assert.equal(firstRun.inAppCreated, 1);
    assert.equal(firstRun.emailsSent, 1);
    assert.equal(notificationsDb.length, 1);
    assert.equal(deliveriesDb.length, 1);
    assert.equal(sentEmails[0].to, 'nadine@example.cd');
    assert.equal(sentEmails[0].properties[0].id, 'prop_match_1');

    // Deuxième passage : aucune nouvelle alerte en doublon
    const secondRun = await alertsService.processSavedSearchAlerts({
      db: mockDb,
      frequency: 'instant',
      emailSender,
      nowMs: now + 60000,
    });

    assert.equal(secondRun.checkedSearches, 1);
    assert.equal(secondRun.triggeredSearches, 0);
    assert.equal(secondRun.inAppCreated, 0);
    assert.equal(secondRun.emailsSent, 0);
    assert.equal(notificationsDb.length, 1);
  });
});

describe('AlertsController & FavoritesController - Ownership & Synchronisation invité', () => {
  it('refuse la modification d’une recherche enregistrée appartenant à un autre utilisateur (404)', async () => {
    const origExecute = realPool.execute;
    const origQuery = realPool.query;
    realPool.query = async () => [{ affectedRows: 0 }];
    realPool.execute = async (sql, params) => {
      // Vérifie que la requête filtre bien par id ET user_id
      if (sql.includes('FROM saved_searches WHERE id = ? AND user_id = ?')) {
        assert.equal(params[0], 'ss_other');
        assert.equal(params[1], 'usr_attacker');
        return [[]];
      }
      return [[]];
    };

    try {
      const req = {
        user: { id: 'usr_attacker' },
        params: { id: 'ss_other' },
        body: { title: 'Piraté' },
      };
      const res = createMockRes();
      await alertsController.updateSavedSearch(req, res, (err) => {
        throw err;
      });
      assert.equal(res.statusCode, 404);
      assert.equal(res.body.success, false);
    } finally {
      realPool.execute = origExecute;
      realPool.query = origQuery;
    }
  });

  it('fusionne les favoris locaux d’un visiteur à la connexion et retourne les statuts complets', async () => {
    const origExecute = realPool.execute;
    const savedFavs = new Set(['prop_existing_account']);

    realPool.execute = async (sql, params) => {
      if (sql.includes('SELECT id FROM properties WHERE id IN')) {
        return [[{ id: 'prop_guest_1' }, { id: 'prop_guest_sold' }]];
      }
      if (sql.includes('INSERT IGNORE INTO favorites')) {
        savedFavs.add(params[1]);
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('FROM favorites f')) {
        return [[
          {
            id: 'prop_guest_sold',
            title: 'Parcelle Limete',
            price: 90000,
            currency: 'USD',
            status: 'sold',
            listing_status: 'SOLD',
            published: 0,
            created_at: '2026-10-01T10:00:00.000Z',
            updated_at: '2026-10-02T10:00:00.000Z',
            favorited_at: '2026-11-28T10:00:00.000Z',
          },
          {
            id: 'prop_guest_1',
            title: 'Studio Bandal',
            price: 650,
            currency: 'USD',
            status: 'for-rent',
            listing_status: 'PUBLISHED',
            published: 1,
            created_at: '2026-11-20T10:00:00.000Z',
            updated_at: '2026-11-20T10:00:00.000Z',
            favorited_at: '2026-11-28T10:00:00.000Z',
          },
          {
            id: 'prop_existing_account',
            title: 'Villa Gombe',
            price: 3200,
            currency: 'USD',
            status: 'for-rent',
            listing_status: 'RENTED',
            published: 1,
            created_at: '2026-11-01T10:00:00.000Z',
            updated_at: '2026-11-01T10:00:00.000Z',
            favorited_at: '2026-11-10T10:00:00.000Z',
          },
        ]];
      }
      return [[]];
    };

    try {
      const req = {
        user: { id: 'usr_123' },
        body: { propertyIds: ['prop_guest_1', 'prop_guest_sold', 'prop_deleted'] },
      };
      const res = createMockRes();
      await favoritesController.syncFavorites(req, res, (err) => {
        throw err;
      });
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.success, true);
      assert.equal(savedFavs.has('prop_guest_1'), true);
      assert.equal(savedFavs.has('prop_guest_sold'), true);
      assert.equal(savedFavs.has('prop_deleted'), false);
      assert.equal(res.body.favorites.length, 3);
      assert.equal(res.body.favorites[0].status, 'sold');
    } finally {
      realPool.execute = origExecute;
    }
  });
});
