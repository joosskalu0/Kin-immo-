/**
 * Résolution canonique des rôles et permissions utilisateur Kinimmo (Backend MySQL CJS)
 */

const ROLE_PERMISSIONS_MAP = {
  user: [
    'listings:read',
    'favorites:manage',
    'alerts:manage',
    'concierge:create',
    'profile:update',
  ],
  owner: [
    'listings:read',
    'listings:create',
    'listings:update_own',
    'favorites:manage',
    'alerts:manage',
    'concierge:create',
    'profile:update',
  ],
  agent: [
    'listings:read',
    'listings:create',
    'listings:update_own',
    'boosts:order',
    'leads:manage',
    'visits:manage',
    'pro:access',
    'concierge:manage_assigned',
    'profile:update',
  ],
  agency: [
    'listings:read',
    'listings:create',
    'listings:manage_agency',
    'boosts:order',
    'leads:manage',
    'visits:manage',
    'pro:access',
    'team:manage',
    'profile:update',
  ],
  admin: [
    '*',
    'admin:access',
    'users:manage',
    'listings:moderate',
    'billing:manage',
    'concierge:manage_all',
    'settings:manage',
    'trust:manage',
  ],
};

function getRolesAndPermissions(role) {
  const cleanRole = String(role || 'user').trim().toLowerCase() || 'user';
  const permissions = ROLE_PERMISSIONS_MAP[cleanRole] || ROLE_PERMISSIONS_MAP.user;
  return {
    roles: [cleanRole],
    permissions: [...permissions],
  };
}

function attachRolesAndPermissions(user) {
  if (!user || typeof user !== 'object') return null;
  const { roles, permissions } = getRolesAndPermissions(user.role);
  return {
    ...user,
    roles: Array.isArray(user.roles) && user.roles.length > 0 ? user.roles : roles,
    permissions:
      Array.isArray(user.permissions) && user.permissions.length > 0 ? user.permissions : permissions,
  };
}

module.exports = {
  ROLE_PERMISSIONS_MAP,
  getRolesAndPermissions,
  attachRolesAndPermissions,
};
