/**
 * Tests unitaires serveur : Assainissement des profils P1 & redirection WhatsApp
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  parseStringArraySafe,
  sanitizeExternalUrl,
  normalizeSocialLinks,
  normalizeSchedule,
  normalizeNotificationPreferences,
  buildWhatsappUrl,
} = require('../utils/profileSanitizers');

describe('Profils P1 - Assainissement serveur & redirection WhatsApp', () => {
  it('normalise les tableaux de chaînes sans doublons et depuis JSON ou CSV', () => {
    assert.deepEqual(
      parseStringArraySafe('["Vente","Location","Vente"," "]'),
      ['Vente', 'Location']
    );
    assert.deepEqual(
      parseStringArraySafe('Français, Lingala, Français'),
      ['Français', 'Lingala']
    );
    assert.deepEqual(parseStringArraySafe(null), []);
  });

  it('assainit les URL externes et rejette javascript:/data:', () => {
    assert.equal(sanitizeExternalUrl('agence-kin.cd'), 'https://agence-kin.cd/');
    assert.equal(sanitizeExternalUrl('https://kinimmo.com/agence'), 'https://kinimmo.com/agence');
    assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeExternalUrl('data:text/html;base64,abc'), null);
  });

  it('filtre et assainit les réseaux sociaux autorisés uniquement', () => {
    const cleaned = normalizeSocialLinks({
      facebook: 'facebook.com/kinimmo',
      instagram: 'https://instagram.com/kinimmo',
      linkedin: 'javascript:evil()',
      maliciousKey: 'https://evil.test',
    });
    assert.deepEqual(cleaned, {
      facebook: 'https://facebook.com/kinimmo',
      instagram: 'https://instagram.com/kinimmo',
    });
  });

  it('normalise les horaires hebdomadaires en gardant uniquement les créneaux valides', () => {
    const schedule = normalizeSchedule({
      monday: { enabled: true, start: '08:00', end: '17:00' },
      tuesday: { enabled: true, start: 'invalid', end: '17:00' },
      sunday: { enabled: false, start: '09:00', end: '12:00' },
    });
    assert.deepEqual(schedule.monday, { enabled: true, start: '08:00', end: '17:00' });
    assert.deepEqual(schedule.tuesday, { enabled: false, start: '', end: '17:00' });
    assert.deepEqual(schedule.sunday, { enabled: false, start: '09:00', end: '12:00' });
    assert.deepEqual(schedule.friday, { enabled: false, start: '', end: '' });
  });

  it('normalise les préférences de notification', () => {
    assert.equal(normalizeNotificationPreferences(null), null);
    assert.deepEqual(
      normalizeNotificationPreferences({
        emailAlerts: true,
        whatsappAlerts: false,
      }),
      {
        configured: true,
        emailAlerts: true,
        whatsappAlerts: false,
        inAppAlerts: true,
        instantAlerts: false,
        dailyDigest: false,
        favoriteUpdates: true,
      }
    );
  });

  it('construit une URL WhatsApp normalisée RDC sans exposer le numéro brut avant redirection', () => {
    assert.equal(
      buildWhatsappUrl('0812345678', 'Bonjour'),
      'https://wa.me/243812345678?text=Bonjour'
    );
    assert.equal(
      buildWhatsappUrl('+243 991 002 233'),
      'https://wa.me/243991002233'
    );
    assert.equal(buildWhatsappUrl('123'), null);
  });
});
