/**
 * Cas d'utilisation : GetMeUseCase
 * 
 * Récupère le profil complet de l'utilisateur connecté avec son nombre d'annonces.
 * Retourne la structure exacte attendue par le frontend Kinimmo.
 */

class GetMeUseCase {
  /**
   * @param {object} dependencies
   * @param {import('../../../core/ports/repositories/IUserRepository')} dependencies.userRepository
   * @param {object} [dependencies.pool]
   */
  constructor({ userRepository, pool }) {
    this.userRepository = userRepository;
    this.pool = pool;
  }

  /**
   * Exécute le cas d'utilisation
   * @param {string} userId
   * @returns {Promise<object>}
   */
  async execute(userId) {
    if (!userId) {
      const err = new Error('Identifiant utilisateur manquant.');
      err.statusCode = 400;
      throw err;
    }

    const user = await this.userRepository.findById(userId);
    if (!user) {
      const err = new Error('Utilisateur introuvable.');
      err.statusCode = 404;
      throw err;
    }

    if (this.pool) {
      try {
        await this.pool.execute('UPDATE users SET last_active_at = NOW() WHERE id = ?', [user.id]);
        if (user.role === 'agent') {
          await this.pool.execute('UPDATE agents SET last_active_at = NOW() WHERE user_id = ?', [user.id]);
        }
      } catch {}
    }

    // Récupérer le nombre de propriétés si agent/agence/admin
    let listingsCount = 0;
    if (['agent', 'agency', 'admin'].includes(user.role) && this.pool) {
      try {
        const [pCount] = await this.pool.execute(
          'SELECT COUNT(*) as count FROM properties WHERE agent_id = ?',
          [user.id]
        );
        listingsCount = (pCount && pCount[0]) ? pCount[0].count : 0;
      } catch {
        listingsCount = 0;
      }
    }

    const parseJson = (raw, fallback) => {
      if (raw === null || raw === undefined) return fallback;
      if (typeof raw !== 'string') return raw;
      try {
        return JSON.parse(raw);
      } catch {
        return fallback;
      }
    };

    let agentFields = {};
    if (user.role === 'agent' && this.pool) {
      try {
        const [agentRows] = await this.pool.execute(
          `SELECT a.*, ag.name as joined_agency_name
           FROM agents a
           LEFT JOIN agencies ag ON a.agency_id = ag.id
           WHERE a.user_id = ? LIMIT 1`,
          [user.id]
        );
        if (agentRows && agentRows.length > 0) {
          const ag = agentRows[0];
          agentFields = {
            title: ag.title || '',
            bio: ag.bio || '',
            specialties: parseJson(ag.specialties, []),
            operatingCommunes: parseJson(ag.operating_communes, []),
            languages: parseJson(ag.languages, []),
            experienceYears: ag.experience_years !== null && ag.experience_years !== undefined ? Number(ag.experience_years) : undefined,
            professionalCardNumber: ag.professional_card_number || '',
            availabilitySchedule: parseJson(ag.availability_schedule, undefined),
            agency_id: ag.agency_id || user.agency_id,
            agencyId: ag.agency_id || user.agency_id,
            agency_name: ag.agency_name || ag.joined_agency_name || user.agency_name,
            agencyName: ag.agency_name || ag.joined_agency_name || user.agency_name,
            lastActiveAt: ag.last_active_at ? new Date(ag.last_active_at).toISOString() : (user.last_active_at ? user.last_active_at.toISOString() : new Date().toISOString())
          };
        }
      } catch {}
    }

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      whatsapp: user.whatsapp,
      role: user.role,
      preferred_commune: user.preferred_commune,
      preferredCommune: user.preferred_commune,
      notification_preferences: user.notification_preferences,
      notificationPreferences: user.notification_preferences,
      agency_id: user.agency_id,
      agencyId: user.agency_id,
      agency_name: user.agency_name,
      agencyName: user.agency_name,
      avatar: user.avatar,
      is_verified: user.is_verified,
      kinshasa_badge_verified: user.kinshasa_badge_verified,
      rccm_or_nif: user.rccm_or_nif,
      plan_id: user.plan_id,
      subscription_status: user.subscription_status,
      last_active_at: user.last_active_at ? user.last_active_at.toISOString() : new Date().toISOString(),
      lastActiveAt: user.last_active_at ? user.last_active_at.toISOString() : new Date().toISOString(),
      created_at: user.created_at,
      isVerified: user.is_verified,
      kinshasaBadgeVerified: user.kinshasa_badge_verified,
      listingsCount,
      ...agentFields
    };
  }
}

module.exports = GetMeUseCase;
