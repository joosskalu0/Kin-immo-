/**
 * Contrôleur d'Authentification Kinimmo (Backend MySQL)
 *
 * Prend en charge à la fois le contrat historique Bearer JWT et les cookies HttpOnly + CSRF
 * utilisés par le frontend Kinimmo (admin, agents, agences, particuliers).
 */

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const {
  registerUserUseCase,
  loginUserUseCase,
  getMeUseCase,
  tokenService,
  pool
} = require('../src/infrastructure/container');
const { extractRequestJwt, extractCookieToken } = require('../middleware/auth');
const {
  persistAvatarOrMedia,
  normalizeNotificationPreferences
} = require('../utils/profileSanitizers');
const { ensureProfileSchema, hasColumn } = require('../config/ensureProfileSchema');
const { attachRolesAndPermissions } = require('../utils/authPermissions');

const ACCESS_COOKIE_NAME = 'kinimmo_access';
const REFRESH_COOKIE_NAME = 'kinimmo_refresh';
const CSRF_COOKIE_NAME = 'kinimmo_csrf';
const ACCESS_MAX_AGE_SEC = 15 * 60; // 15 minutes
const REFRESH_MAX_AGE_SEC = 14 * 24 * 60 * 60; // 14 jours

function isHttpsRequest(req) {
  const forwardedProto = String((req.headers && req.headers['x-forwarded-proto']) || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return Boolean(req.secure || forwardedProto === 'https');
}

function buildCookieString(req, name, value, maxAgeSeconds, httpOnly = true) {
  const hostHeader = String((req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || '');
  const isLocalHttp = !isHttpsRequest(req) && /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(hostHeader);
  const secure = isHttpsRequest(req) || (process.env.NODE_ENV === 'production' && !isLocalHttp);
  const isEmbedded = req.headers && req.headers['x-kinimmo-embedded'] === '1';

  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`
  ];
  if (httpOnly) parts.push('HttpOnly');
  if (secure) parts.push('Secure');
  if (isEmbedded && secure) {
    parts.push('SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function issueSessionCookies(req, res, jwtToken) {
  const csrfToken = extractCookieToken(req, CSRF_COOKIE_NAME) || crypto.randomBytes(24).toString('hex');
  res.append('Set-Cookie', buildCookieString(req, ACCESS_COOKIE_NAME, jwtToken, ACCESS_MAX_AGE_SEC, true));
  res.append('Set-Cookie', buildCookieString(req, REFRESH_COOKIE_NAME, jwtToken, REFRESH_MAX_AGE_SEC, true));
  res.append('Set-Cookie', buildCookieString(req, CSRF_COOKIE_NAME, csrfToken, 24 * 60 * 60, true));
  return csrfToken;
}

function clearSessionCookies(req, res) {
  res.append('Set-Cookie', buildCookieString(req, ACCESS_COOKIE_NAME, '', 0, true));
  res.append('Set-Cookie', buildCookieString(req, REFRESH_COOKIE_NAME, '', 0, true));
}

/**
 * Jeton CSRF pour les formulaires frontend
 * GET /api/auth/csrf
 */
function getCsrf(req, res) {
  const csrfToken = extractCookieToken(req, CSRF_COOKIE_NAME) || crypto.randomBytes(24).toString('hex');
  res.append('Set-Cookie', buildCookieString(req, CSRF_COOKIE_NAME, csrfToken, 24 * 60 * 60, true));
  return res.json({ success: true, csrfToken });
}

/**
 * Inscription d'un nouvel utilisateur (Particulier, Agent ou Agence)
 * POST /api/auth/register
 */
async function register(req, res, next) {
  try {
    const { name, email, password, phone, whatsapp, role, agencyName } = req.body || {};

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Veuillez renseigner votre nom, adresse e-mail et mot de passe.'
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Le mot de passe doit contenir au moins 6 caractères.'
      });
    }

    const result = await registerUserUseCase.execute({
      name,
      email,
      password,
      role,
      phone,
      whatsapp,
      agencyName
    });

    const csrfToken = issueSessionCookies(req, res, result.token);
    const enrichedUser = attachRolesAndPermissions(result.user);

    return res.status(201).json({
      success: true,
      message: 'Compte créé avec succès sur Kinimmo.',
      token: result.token,
      csrfToken,
      user: enrichedUser,
      roles: enrichedUser.roles,
      permissions: enrichedUser.permissions,
      data: { user: enrichedUser, roles: enrichedUser.roles, permissions: enrichedUser.permissions }
    });
  } catch (error) {
    if (error.code === 'EMAIL_ALREADY_EXISTS') {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }
    next(error);
  }
}

/**
 * Connexion d'un utilisateur existant (Admin, Agent, Agence, Particulier)
 * Accepte identifier (e-mail ou téléphone +243), email ou phone.
 * POST /api/auth/login
 */
async function login(req, res, next) {
  try {
    const { identifier, email, phone, password } = req.body || {};
    const rawIdentifier = String(identifier || email || phone || '').trim();

    if (!rawIdentifier || !password) {
      return res.status(400).json({
        success: false,
        message: 'Veuillez fournir votre identifiant (e-mail ou téléphone) et votre mot de passe.'
      });
    }

    const result = await loginUserUseCase.execute({
      identifier: rawIdentifier,
      email,
      phone,
      password
    });

    const csrfToken = issueSessionCookies(req, res, result.token);
    const enrichedUser = attachRolesAndPermissions(result.user);

    return res.json({
      success: true,
      message: `Bienvenue ${result.user.name} !`,
      token: result.token,
      csrfToken,
      user: enrichedUser,
      roles: enrichedUser.roles,
      permissions: enrichedUser.permissions,
      data: { user: enrichedUser, roles: enrichedUser.roles, permissions: enrichedUser.permissions }
    });
  } catch (error) {
    if (error.statusCode === 400 || error.statusCode === 401 || error.statusCode === 403) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message
      });
    }
    next(error);
  }
}

/**
 * Vérification silencieuse de la session courante
 * GET /api/auth/session
 */
async function getSession(req, res) {
  try {
    const token = extractRequestJwt(req);
    if (!token) {
      return res.json({
        success: true,
        authenticated: false,
        user: null,
        data: { authenticated: false, user: null }
      });
    }
    const decoded = tokenService.verifyToken(token);
    if (!decoded || !decoded.id) {
      return res.json({
        success: true,
        authenticated: false,
        user: null,
        data: { authenticated: false, user: null }
      });
    }
    const userProfile = await getMeUseCase.execute(decoded.id);
    return res.json({
      success: true,
      authenticated: true,
      user: userProfile,
      data: { authenticated: true, user: userProfile }
    });
  } catch {
    return res.json({
      success: true,
      authenticated: false,
      user: null,
      data: { authenticated: false, user: null }
    });
  }
}

/**
 * Rafraîchissement de session
 * POST /api/auth/refresh
 */
async function refreshSession(req, res) {
  try {
    const token = extractCookieToken(req, REFRESH_COOKIE_NAME) || extractRequestJwt(req);
    if (!token) {
      clearSessionCookies(req, res);
      return res.status(401).json({
        success: false,
        code: 'REFRESH_INVALID',
        message: 'Session expirée. Veuillez vous reconnecter.'
      });
    }
    const decoded = tokenService.verifyToken(token);
    const userProfile = attachRolesAndPermissions(await getMeUseCase.execute(decoded.id));
    const newToken = tokenService.generateToken({
      id: userProfile.id,
      email: userProfile.email,
      role: userProfile.role
    });
    const csrfToken = issueSessionCookies(req, res, newToken);
    return res.json({
      success: true,
      token: newToken,
      csrfToken,
      user: userProfile,
      roles: userProfile.roles,
      permissions: userProfile.permissions,
      data: { user: userProfile, roles: userProfile.roles, permissions: userProfile.permissions }
    });
  } catch {
    clearSessionCookies(req, res);
    return res.status(401).json({
      success: false,
      code: 'REFRESH_INVALID',
      message: 'Session expirée. Veuillez vous reconnecter.'
    });
  }
}

/**
 * Déconnexion
 * POST /api/auth/logout
 */
function logout(req, res) {
  clearSessionCookies(req, res);
  return res.json({ success: true, message: 'Déconnexion effectuée.' });
}

/**
 * Récupérer le profil de l'utilisateur connecté
 * GET /api/v1/auth/me | GET /api/auth/me
 */
async function getMe(req, res, next) {
  try {
    if (!req.user) {
      const hasCredentialHint = Boolean(
        extractRequestJwt(req) || extractCookieToken(req, REFRESH_COOKIE_NAME)
      );
      if (!hasCredentialHint) {
        return res.json({
          success: true,
          authenticated: false,
          user: null,
          roles: [],
          permissions: [],
          data: { authenticated: false, user: null, roles: [], permissions: [] }
        });
      }
      return res.status(401).json({
        success: false,
        code: 'ACCESS_EXPIRED',
        message: 'Session expirée ou jeton invalide.'
      });
    }

    const userProfile = attachRolesAndPermissions(await getMeUseCase.execute(req.user.id));

    return res.json({
      success: true,
      authenticated: true,
      user: userProfile,
      roles: userProfile.roles,
      permissions: userProfile.permissions,
      data: { authenticated: true, user: userProfile, roles: userProfile.roles, permissions: userProfile.permissions }
    });
  } catch (error) {
    if (error.statusCode === 404) {
      return res.status(404).json({ success: false, message: error.message });
    }
    next(error);
  }
}

/**
 * Modifier son propre profil utilisateur
 * PUT /api/auth/profile
 */
async function updateProfile(req, res, next) {
  try {
    await ensureProfileSchema(pool);
    const body = req.body || {};
    const {
      name,
      phone,
      whatsapp,
      avatar,
      rccmOrNif,
      agencyName,
      preferredCommune,
      notificationPreferences
    } = body;

    const sets = ['updated_at = NOW()'];
    if (hasColumn('users', 'last_active_at', pool)) {
      sets.push('last_active_at = NOW()');
    }
    const params = [];

    if (name !== undefined && String(name).trim().length >= 2) {
      sets.push('name = ?');
      params.push(String(name).trim());
    }
    if (phone !== undefined) {
      const cleanPhone = String(phone || '').trim();
      sets.push('phone = ?');
      params.push(cleanPhone || null);
    }
    if (whatsapp !== undefined) {
      const cleanWa = String(whatsapp || '').trim();
      sets.push('whatsapp = ?');
      params.push(cleanWa || null);
    }
    if (avatar !== undefined) {
      const savedAvatar = avatar ? persistAvatarOrMedia(String(avatar), `avatar_${req.user.id}`) : null;
      sets.push('avatar = ?');
      params.push(savedAvatar);
    }
    if (rccmOrNif !== undefined) {
      const cleanRccm = String(rccmOrNif || '').trim();
      sets.push('rccm_or_nif = ?');
      params.push(cleanRccm || null);
    }
    if (agencyName !== undefined) {
      const cleanAgency = String(agencyName || '').trim();
      sets.push('agency_name = ?');
      params.push(cleanAgency || null);
    }
    if (preferredCommune !== undefined && hasColumn('users', 'preferred_commune', pool)) {
      const cleanCommune = String(preferredCommune || '').trim();
      sets.push('preferred_commune = ?');
      params.push(cleanCommune || null);
    }
    if (notificationPreferences !== undefined && hasColumn('users', 'notification_preferences', pool)) {
      const normalizedPrefs = notificationPreferences
        ? normalizeNotificationPreferences(notificationPreferences)
        : null;
      sets.push('notification_preferences = ?');
      params.push(normalizedPrefs ? JSON.stringify(normalizedPrefs) : null);
    }

    params.push(req.user.id);
    await pool.execute(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, params);

    if (req.user.role === 'agent') {
      const agentSets = ['updated_at = NOW()'];
      if (hasColumn('agents', 'last_active_at', pool)) {
        agentSets.push('last_active_at = NOW()');
      }
      const agentParams = [];
      if (name !== undefined && String(name).trim().length >= 2) {
        agentSets.push('name = ?');
        agentParams.push(String(name).trim());
      }
      if (phone !== undefined) {
        agentSets.push('phone = ?');
        agentParams.push(String(phone || '').trim() || null);
      }
      if (whatsapp !== undefined) {
        agentSets.push('whatsapp = ?');
        agentParams.push(String(whatsapp || '').trim() || null);
      }
      if (avatar !== undefined) {
        const savedAvatar = avatar ? persistAvatarOrMedia(String(avatar), `avatar_${req.user.id}`) : null;
        agentSets.push('avatar = ?');
        agentParams.push(savedAvatar);
      }
      if (agentParams.length > 0) {
        agentParams.push(req.user.id);
        await pool.execute(`UPDATE agents SET ${agentSets.join(', ')} WHERE user_id = ?`, agentParams).catch(() => {});
      }
    }

    const updated = await getMeUseCase.execute(req.user.id);
    res.json({
      success: true,
      message: 'Profil mis à jour avec succès.',
      user: updated,
      data: { user: updated }
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Modifier son mot de passe
 * PUT /api/auth/change-password
 */
async function changePassword(req, res, next) {
  try {
    const { oldPassword, newPassword } = req.body;

    if (!oldPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "L'ancien et le nouveau mot de passe sont requis."
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Le nouveau mot de passe doit comporter au moins 6 caractères.'
      });
    }

    const [rows] = await pool.execute('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Utilisateur non trouvé.' });
    }

    const normalizedHash = String(rows[0].password_hash || '').trim().replace(/^\$2y\$/, '$2b$');
    const valid = await bcrypt.compare(oldPassword, normalizedHash);
    if (!valid) {
      return res.status(400).json({
        success: false,
        message: "L'ancien mot de passe actuel est incorrect."
      });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await pool.execute('UPDATE users SET password_hash = ? WHERE id = ?', [newHash, req.user.id]);

    res.json({
      success: true,
      message: 'Mot de passe modifié avec succès.'
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getCsrf,
  register,
  login,
  getSession,
  refreshSession,
  logout,
  getMe,
  updateProfile,
  changePassword
};
