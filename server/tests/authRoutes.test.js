const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

const { getRolesAndPermissions, attachRolesAndPermissions } = require('../utils/authPermissions');
const { authenticateToken } = require('../middleware/auth');
const authController = require('../controllers/authController');

function createMockRes() {
  const headers = {};
  const setCookies = [];
  return {
    statusCode: 200,
    body: null,
    headers,
    setCookies,
    status(code) {
      this.statusCode = code;
      return this;
    },
    append(name, value) {
      if (String(name).toLowerCase() === 'set-cookie') {
        setCookies.push(value);
      }
      headers[name] = value;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe('Auth CJS Routes & Middleware (rôles/permissions, 401 expiration, refresh, logout)', () => {
  it('attache les rôles et permissions sur les profils utilisateur', () => {
    const agent = attachRolesAndPermissions({ id: 'u1', name: 'Agent', role: 'agent' });
    assert.deepEqual(agent.roles, ['agent']);
    assert.ok(agent.permissions.includes('pro:access'));

    const admin = attachRolesAndPermissions({ id: 'u2', name: 'Admin', role: 'admin' });
    assert.deepEqual(admin.roles, ['admin']);
    assert.ok(admin.permissions.includes('*'));

    const fallback = getRolesAndPermissions('unknown_role');
    assert.deepEqual(fallback.roles, ['unknown_role']);
    assert.ok(fallback.permissions.includes('listings:read'));
  });

  it('authenticateToken retourne 401 si le jeton est absent ou expiré', () => {
    const reqNoToken = { headers: {} };
    const resNoToken = createMockRes();
    let nextCalled = false;
    authenticateToken(reqNoToken, resNoToken, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(resNoToken.statusCode, 401);

    const expiredJwt = jwt.sign(
      { id: 'u1', role: 'user' },
      process.env.JWT_SECRET || 'kinimmo_dev_jwt_secret_key_change_in_prod',
      { expiresIn: -10 }
    );
    const reqExpired = { headers: { authorization: `Bearer ${expiredJwt}` } };
    const resExpired = createMockRes();
    authenticateToken(reqExpired, resExpired, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(resExpired.statusCode, 401);
    assert.equal(resExpired.body.code, 'ACCESS_EXPIRED');
  });

  it('logout supprime les cookies kinimmo_access et kinimmo_refresh (Max-Age=0)', () => {
    const req = { headers: { host: 'localhost:3000' }, secure: false };
    const res = createMockRes();
    authController.logout(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.ok(res.setCookies.some((c) => c.startsWith('kinimmo_access=') && /Max-Age=0/.test(c)));
    assert.ok(res.setCookies.some((c) => c.startsWith('kinimmo_refresh=') && /Max-Age=0/.test(c)));
  });

  it('refreshSession rejette un appel sans cookie avec 401 et supprime les cookies', async () => {
    const req = { headers: { host: 'localhost:3000' }, secure: false, body: {} };
    const res = createMockRes();
    await authController.refreshSession(req, res);

    assert.equal(res.statusCode, 401);
    assert.equal(res.body.code, 'REFRESH_INVALID');
    assert.ok(res.setCookies.some((c) => c.startsWith('kinimmo_access=') && /Max-Age=0/.test(c)));
    assert.ok(res.setCookies.some((c) => c.startsWith('kinimmo_refresh=') && /Max-Age=0/.test(c)));
  });
});
