import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

import {
  analyzePropertyForFraud,
  auditPropertyList,
  computeTextSimilarity,
  normalizePhoneNumber,
} from '../../src/utils/suspiciousListingDetector';
import { resolvePropertyAdvertiser } from '../../src/utils/propertyContact';
import {
  computeProfileCompleteness,
  createEmptyAvailabilitySchedule,
  evaluateAgentAvailability,
  sanitizeExternalUrl,
} from '../../src/utils/profileHelpers';
import {
  DEFAULT_FEATURED_SLOTS_LIMIT,
  computeBoostMetrics,
  evaluateBoostRequestStatus,
  getActiveBoostDisplay,
  getTopFeaturedProperties,
  isBoostWindowActive,
  isPropertyPubliclyVisible,
  parseFeaturedSlotsLimit,
  resolveBoostPrimaryLabel,
  sortPropertiesWithTopSlots,
} from '../../src/utils/boostHelpers';
import { canUserManageProperty } from '../../src/utils/propertyPermissions';
import {
  canBoostProperty,
  canUserEditProperty,
  getListingLifecycleStatus,
} from '../../src/utils/propertyStatusHelpers';
import {
  convertAndFormatPrice,
  getDualCurrencyDisplay,
} from '../../src/utils/currency';
import {
  enforceSoftDowngradeOnProperties,
  getDefaultPlans,
  normalizePlan,
  resolveAccountBillingSummary,
  restoreSoftHiddenProperties,
} from '../../src/utils/billingHelpers';
import {
  getRolesAndPermissions,
  isSafeInternalRedirectPath,
  normalizePhoneRdc,
  validatePasswordPolicy,
} from '../../src/utils/authValidation';
import {
  buildExpiredSessionRedirectUrl,
  createApiClient,
  ApiError,
} from '../../src/services/apiClient';
import {
  buildConnexionRedirectPath,
  evaluateProtectedRouteAccess,
} from '../../src/components/Auth/ProtectedRoute';
import {
  getStoredToken,
  setStoredToken,
} from '../../src/services/mysqlApi';
import { canUserPublishListings, parseDeviceSummary } from '../../server/authSecurity';
import { calculatePropertyMatch, findMatchingProperties } from '../../src/utils/propertyMatching';
import {
  CONCIERGE_SERVICES_P2,
  normalizeConciergeStatusP2,
  normalizePhoneKey,
  normalizeServiceLabel,
  validateConciergerieRequest,
} from '../../src/utils/conciergerieValidation';
import {
  validateAndNormalizePropertyPricing,
  getPropertyDisplayCurrencies,
  computeRentalBreakdown,
} from '../../src/utils/propertyPricing';
import {
  evaluateFavoriteAvailability,
  LISTING_EXPIRATION_DAYS,
} from '../../src/utils/propertyAvailability';
import {
  doesPropertyMatchSavedSearch,
  normalizeAlertFrequency,
  normalizeSavedSearchFilters,
  suggestSavedSearchTitle,
} from '../../src/utils/savedSearchMatcher';
import type { Agent, Property, PropertyUserReport, User } from '../../src/types';

function makeProperty(overrides: Partial<Property> = {}): Property {
  return {
    id: 'prop_unit_1',
    title: 'Villa moderne avec piscine à Gombe',
    description: 'Magnifique villa spacieuse de 4 chambres avec jardin arboré, sécurité 24/7 et groupe électrogène.',
    price: 380000,
    currency: 'USD',
    type: 'villa',
    category: 'Résidentiel',
    status: 'for-sale',
    address: '12 Avenue des Aviateurs',
    city: 'Kinshasa',
    commune: 'Gombe',
    quartier: 'Centre-Ville',
    zipCode: '00243',
    country: 'RDC',
    lat: -4.305,
    lng: 15.305,
    bedrooms: 4,
    bathrooms: 3,
    area: 350,
    amenities: ['Piscine', 'Sécurité 24/7'],
    images: ['https://cdn.example.com/a.jpg', 'https://cdn.example.com/b.jpg', 'https://cdn.example.com/c.jpg'],
    labels: [],
    customFields: {},
    agentId: 'agent_1',
    userId: 'agent_1',
    contactPhone: '+243812345678',
    createdAt: '2026-10-01T10:00:00.000Z',
    updatedAt: '2026-10-01T10:00:00.000Z',
    viewsCount: 40,
    whatsappClicks: 4,
    phoneCalls: 2,
    featured: false,
    published: true,
    listingStatus: 'PUBLISHED',
    ...overrides,
  };
}

describe('1. Règles anti-fraude (suspiciousListingDetector)', () => {
  it('normalise les numéros RDC sur les 9 derniers chiffres et calcule la similarité Jaccard', () => {
    assert.equal(normalizePhoneNumber('+243 81 234 56 78'), '812345678');
    assert.equal(normalizePhoneNumber('0812345678'), '812345678');
    assert.equal(
      computeTextSimilarity('Belle villa à louer Gombe Kinshasa', 'Belle villa à louer Gombe Kinshasa'),
      1
    );
    assert.ok(computeTextSimilarity('Appartement Ngaliema', 'Terrain industriel Maluku') < 0.2);
  });

  it('valide une annonce normale avec un score < 30 et verdict normal', () => {
    const clean = makeProperty();
    const res = analyzePropertyForFraud(clean, [clean], []);
    assert.equal(res.verdict, 'normal');
    assert.ok(res.riskScore < 30);
    assert.equal(res.flags.length, 0);
  });

  it('détecte les photos dupliquées entre annonceurs différents et le loyer anormalement bas', () => {
    const other = makeProperty({
      id: 'prop_other',
      agentId: 'agent_2',
      images: ['https://cdn.example.com/shared.jpg'],
    });
    const suspicious = makeProperty({
      id: 'prop_sus',
      agentId: 'agent_1',
      status: 'for-rent',
      price: 100, // Gombe minRent = 700 -> < 25% -> +40 pts (critical)
      commune: 'Gombe',
      images: ['https://cdn.example.com/shared.jpg'], // +45 pts (critical)
      description: 'Urgent, veuillez verser un acompte avant visite par Western Union.', // +35 +30
    });
    const res = analyzePropertyForFraud(suspicious, [other, suspicious], []);
    assert.equal(res.verdict, 'suspect');
    assert.ok(res.riskScore >= 70);
    assert.ok(res.flags.some((f) => f.code === 'DUPLICATE_PHOTOS'));
    assert.ok(res.flags.some((f) => f.code === 'ABNORMALLY_LOW_PRICE'));
    assert.ok(res.flags.some((f) => f.code === 'UNUSUAL_BEHAVIOR'));
  });

  it('détecte un vendeur signalé >= 3 fois et audite le catalogue global', () => {
    const p1 = makeProperty({ id: 'p_rep_1', agentId: 'agent_bad' });
    const reports: PropertyUserReport[] = [
      { id: 'r1', propertyId: 'p_rep_1', reason: 'scam_advance_payment', status: 'pending', createdAt: '2026-10-01T00:00:00Z' },
      { id: 'r2', propertyId: 'p_rep_1', reason: 'stolen_photos', status: 'pending', createdAt: '2026-10-02T00:00:00Z' },
      { id: 'r3', propertyId: 'p_rep_1', reason: 'fake_price', status: 'pending', createdAt: '2026-10-03T00:00:00Z' },
    ];
    const audit = auditPropertyList([p1], reports);
    assert.equal(audit.total, 1);
    assert.equal(audit.suspectCount, 1);
    assert.equal(audit.auditedProperties[0].published, false);
  });
});

describe('2. Règles d’expiration et de boost (boostHelpers)', () => {
  it('valide le plafond d’emplacements à 6 par défaut et borne la configuration admin [1..50]', () => {
    assert.equal(DEFAULT_FEATURED_SLOTS_LIMIT, 6);
    assert.equal(parseFeaturedSlotsLimit(undefined), 6);
    assert.equal(parseFeaturedSlotsLimit(0), 6);
    assert.equal(parseFeaturedSlotsLimit(12), 12);
    assert.equal(parseFeaturedSlotsLimit(200), 50);
  });

  it('évalue la fenêtre de boost strictement à la lecture sans tâche planifiée', () => {
    const now = Date.UTC(2026, 10, 24, 12, 0, 0);
    const start = new Date(now - 3600_000).toISOString();
    const future = new Date(now + 3600_000).toISOString();
    const past = new Date(now - 1000).toISOString();

    assert.equal(isBoostWindowActive(start, future, now), true);
    assert.equal(isBoostWindowActive(start, past, now), false);
    assert.equal(isBoostWindowActive(future, new Date(now + 7200_000).toISOString(), now), false);
  });

  it('résout correctement À la une vs Sponsorisé + Urgent et exclut tout bien suspendu/masqué', () => {
    const now = Date.now();
    const future = new Date(now + 86400_000).toISOString();
    const pastStart = new Date(now - 86400_000).toISOString();

    assert.equal(resolveBoostPrimaryLabel('featured', 'À la une'), 'À la une');
    assert.equal(resolveBoostPrimaryLabel('sponsorise', 'Sponsorisé'), 'Sponsorisé');

    const activeBoosted = makeProperty({
      featured: true,
      isSponsored: true,
      isUrgent: true,
      boostType: 'sponsorise',
      boostStartedAt: pastStart,
      boostExpiresAt: future,
    });
    const disp = getActiveBoostDisplay(activeBoosted, now);
    assert.equal(disp.isActive, true);
    assert.equal(disp.primaryLabel, 'Sponsorisé');
    assert.equal(disp.isUrgent, true);

    const suspendedBoosted = makeProperty({
      ...activeBoosted,
      id: 'p_susp',
      isSuspended: true,
    });
    assert.equal(isPropertyPubliclyVisible(suspendedBoosted), false);
    assert.equal(getActiveBoostDisplay(suspendedBoosted, now).isActive, false);

    const softHidden = makeProperty({ ...activeBoosted, id: 'p_soft', softHiddenByPlan: true });
    assert.equal(isPropertyPubliclyVisible(softHidden), false);
  });

  it('limite les emplacements en tête à N et calcule les statuts et métriques avant/pendant', () => {
    const now = Date.now();
    const future = new Date(now + 86400_000).toISOString();
    const past = new Date(now - 60_000).toISOString();
    const items = Array.from({ length: 9 }, (_, i) =>
      makeProperty({
        id: `p_${i}`,
        featured: true,
        boostStartedAt: new Date(now - 10_000).toISOString(),
        boostExpiresAt: future,
        viewsCount: 100 - i,
      })
    );
    const top6 = getTopFeaturedProperties(items, 6, now);
    assert.equal(top6.length, 6);
    const sorted = sortPropertiesWithTopSlots(items, 6, now);
    assert.equal(sorted.length, 9);
    assert.equal(sorted[0].id, 'p_0');

    assert.equal(evaluateBoostRequestStatus({ status: 'paid', expires_at: past }, now), 'expired');
    assert.equal(evaluateBoostRequestStatus({ status: 'paid', expires_at: future }, now), 'active');
    assert.equal(evaluateBoostRequestStatus({ status: 'suspended', expires_at: future }, now), 'suspended');

    const metrics = computeBoostMetrics(
      { status: 'paid', starts_at: new Date(now - 10_000).toISOString(), expires_at: future, views_before: 10, contacts_before: 2, views_during_acc: 7, contacts_during_acc: 3 },
      { views: 20, whatsapp: 3, phone: 2 }
    );
    assert.equal(metrics.viewsBefore, 10);
    assert.equal(metrics.contactsBefore, 2);
    assert.equal(metrics.viewsDuring, 7);
    assert.equal(metrics.contactsDuring, 3);
  });
});

describe('3. Droits d’équipe, permissions et publication', () => {
  const agentA: User = { id: 'u_a', name: 'Agent A', email: 'a@agA.cd', role: 'agent', agencyId: 'ag_A', avatar: '', planId: 'pro' };
  const agencyA: User = { id: 'ag_A', name: 'Agence A', email: 'dir@agA.cd', role: 'agency', agencyId: 'ag_A', avatar: '', planId: 'agency' };
  const agencyB: User = { id: 'ag_B', name: 'Agence B', email: 'dir@agB.cd', role: 'agency', agencyId: 'ag_B', avatar: '', planId: 'agency' };
  const admin: User = { id: 'adm_1', name: 'Admin', email: 'adm@kinimmo.cd', role: 'admin', avatar: '', planId: 'agency' };
  const buyer: User = { id: 'usr_1', name: 'Client', email: 'cli@mail.cd', role: 'user', avatar: '', planId: 'starter' };

  const propA = makeProperty({ id: 'p_agA', agentId: 'u_a', userId: 'u_a', agencyId: 'ag_A', agencyName: 'Agence A' });
  const propAssigned = makeProperty({ id: 'p_assigned', agentId: 'other', userId: 'other', assignedAgentId: 'u_a', agencyId: 'ag_A' });

  it('applique les droits d’équipe strictement par propriétaire, attribution et agence', () => {
    const agents: Agent[] = [{ id: 'u_a', name: 'Agent A', title: 'Agent Immobilier', email: 'a@agA.cd', phone: '+243810000001', whatsapp: '+243810000001', avatar: '', agencyId: 'ag_A', agencyName: 'Agence A', listingsCount: 1, bio: '', rating: 5, reviewCount: 1, specialties: [], languages: ['Français'] }];
    assert.equal(canUserManageProperty(admin, propA, agents), true);
    assert.equal(canUserManageProperty(agentA, propA, agents), true);
    assert.equal(canUserManageProperty(agencyA, propA, agents), true);
    assert.equal(canUserManageProperty(agentA, propAssigned, agents), true);

    // Isolation inter-agences stricte
    assert.equal(canUserManageProperty(agencyB, propA, agents), false);
    assert.equal(canUserManageProperty(buyer, propA, agents), false);

    assert.equal(canUserEditProperty(agencyA, propA), true);
    assert.equal(canUserEditProperty(agencyB, propA), false);
    assert.equal(canUserEditProperty(agentA, propAssigned), true);
  });

  it('autorise la publication pour tout compte connecté (avec ou sans email) et refuse les comptes déconnectés', () => {
    assert.equal(canUserPublishListings(null).allowed, false);
    assert.equal(
      canUserPublishListings({
        id: 'u_phone',
        name: 'Tel User',
        email: '',
        phone: '+243812345678',
        role: 'agent',
        emailVerified: false,
        createdAt: '2026-10-01T00:00:00Z',
      }).allowed,
      true
    );
    assert.equal(
      canUserPublishListings({
        id: 'u_mail',
        name: 'Mail User',
        email: 'test@kinimmo.cd',
        role: 'owner',
        emailVerified: false,
        createdAt: '2026-10-01T00:00:00Z',
      }).allowed,
      true
    );

    assert.equal(normalizePhoneRdc('+243 81 234 56 78').valid, true);
    assert.equal(normalizePhoneRdc('0812345678').normalized, '+243812345678');
    assert.equal(normalizePhoneRdc('12345').valid, false);

    assert.equal(validatePasswordPolicy('short', {}).valid, false);
    assert.equal(validatePasswordPolicy('StrongPass#2026', { email: 'x@y.cd', name: 'Jean' }).valid, true);
  });

  it('bloque le boost sur les biens vendus, loués, brouillons ou archivés', () => {
    assert.equal(getListingLifecycleStatus({ listingStatus: 'SOLD' }), 'SOLD');
    assert.equal(canBoostProperty(makeProperty({ listingStatus: 'PUBLISHED' })).allowed, true);
    assert.equal(canBoostProperty(makeProperty({ listingStatus: 'SOLD' })).allowed, false);
    assert.equal(canBoostProperty(makeProperty({ listingStatus: 'RENTED' })).allowed, false);
    assert.equal(canBoostProperty(makeProperty({ listingStatus: 'DRAFT' })).allowed, false);
    assert.equal(canBoostProperty(makeProperty({ listingStatus: 'ARCHIVED' })).allowed, false);
  });
});

describe('4. Calculs métier (devises, facturation, rétrogradation douce, matching)', () => {
  it('convertit et formate USD <-> CDF selon le taux admin', () => {
    assert.equal(convertAndFormatPrice(100, 'USD', 2850, 'USD'), '$100');
    const cdf = convertAndFormatPrice(100, 'CDF', 2850, 'USD');
    assert.ok(cdf.includes('285') && cdf.includes('FC'));

    const dual = getDualCurrencyDisplay(285000, 'CDF', 'USD', 2850);
    assert.equal(dual.primaryFormatted, '$100');
    assert.equal(dual.effectiveRate, 2850);
  });

  it('calcule le résumé de facturation et gère la rétrogradation douce + restauration', () => {
    const plans = getDefaultPlans(2850);
    const starter = normalizePlan(plans[0], 2850);
    assert.equal(starter.maxListings, 3);

    const expiredUser: User = {
      id: 'u_exp',
      name: 'Agence Exp',
      email: 'exp@ag.cd',
      role: 'agency',
      avatar: '',
      planId: 'agency',
      subscriptionExpiresAt: '2020-01-01T00:00:00.000Z',
    };
    const fiveProps = Array.from({ length: 5 }, (_, i) =>
      makeProperty({
        id: `own_${i}`,
        agentId: 'u_exp',
        userId: 'u_exp',
        updatedAt: `2026-10-0${i + 1}T10:00:00.000Z`,
      })
    );

    const summary = resolveAccountBillingSummary({
      user: expiredUser,
      plans,
      properties: fiveProps,
    });
    assert.equal(summary.isExpired, true);
    assert.equal(summary.effectivePlan.id, 'starter');

    const downgraded = enforceSoftDowngradeOnProperties(fiveProps, 'u_exp', 3);
    assert.equal(downgraded.hiddenCount, 2);
    assert.equal(downgraded.updatedProperties.filter((p) => p.published).length, 3);

    const restored = restoreSoftHiddenProperties(downgraded.updatedProperties, 'u_exp');
    assert.equal(restored.restoredCount, 2);
    assert.equal(restored.updatedProperties.filter((p) => p.published).length, 5);
  });

  it('calcule le score de correspondance conciergerie selon commune, budget et chambres', () => {
    const props = [
      makeProperty({ id: 'm1', commune: 'Gombe', type: 'villa', status: 'for-rent', price: 1800, bedrooms: 3, area: 180 }),
      makeProperty({ id: 'm2', commune: 'Matete', type: 'apartment', status: 'for-sale', price: 90000, bedrooms: 2, area: 90 }),
    ];
    const matches = findMatchingProperties(
      {
        id: 'req_1',
        full_name: 'Client Test',
        phone: '+243810000001',
        project_type: 'rent',
        property_type: 'villa',
        commune: 'Gombe',
        budget_max: 2200,
        currency: 'USD',
        bedrooms: 3,
      },
      props
    );
    assert.ok(matches.length >= 1);
    assert.equal(matches[0].property.id, 'm1');
    assert.ok(matches[0].score >= 70);
  });
});

describe('7. Tarification immobilière, devises USD/CDF et conditions locatives', () => {
  it('valide les prix entiers, devises USD/CDF, périodicité mois/an, négociabilité et garantie/avance 0..36', () => {
    const decimalReject = validateAndNormalizePropertyPricing({
      status: 'for-sale',
      price: 150000.5,
      currency: 'USD',
      requirePositivePrice: true,
    });
    assert.equal(decimalReject.valid, false);

    const badCurrency = validateAndNormalizePropertyPricing({
      status: 'for-rent',
      price: 1200,
      currency: 'EUR',
      period: 'month',
      requirePositivePrice: true,
    });
    assert.equal(badCurrency.valid, false);

    const badPeriod = validateAndNormalizePropertyPricing({
      status: 'for-rent',
      price: 1200,
      currency: 'USD',
      period: 'week',
      requirePositivePrice: true,
    });
    assert.equal(badPeriod.valid, false);

    const badGuarantee = validateAndNormalizePropertyPricing({
      status: 'for-rent',
      price: 1200,
      currency: 'USD',
      period: 'month',
      guaranteeMonths: 37,
      requirePositivePrice: true,
    });
    assert.equal(badGuarantee.valid, false);

    const badAdvanceFloat = validateAndNormalizePropertyPricing({
      status: 'for-rent',
      price: 1200,
      currency: 'USD',
      period: 'month',
      advanceMonths: 1.5,
      requirePositivePrice: true,
    });
    assert.equal(badAdvanceFloat.valid, false);

    const validRentCdf = validateAndNormalizePropertyPricing({
      status: 'for-rent',
      price: 2850000,
      currency: 'cdf',
      period: 'year',
      isNegotiable: true,
      guaranteeMonths: 3,
      advanceMonths: 2,
      requirePositivePrice: true,
    });
    assert.equal(validRentCdf.valid, true);
    if (validRentCdf.valid) {
      assert.equal(validRentCdf.data.currency, 'CDF');
      assert.equal(validRentCdf.data.period, 'year');
      assert.equal(validRentCdf.data.isNegotiable, true);
      assert.equal(validRentCdf.data.guaranteeMonths, 3);
      assert.equal(validRentCdf.data.advanceMonths, 2);
    }

    const salePurgesRental = validateAndNormalizePropertyPricing({
      status: 'for-sale',
      price: 220000,
      currency: 'USD',
      period: 'month',
      isNegotiable: false,
      guaranteeMonths: 4,
      advanceMonths: 2,
      requirePositivePrice: true,
    });
    assert.equal(salePurgesRental.valid, true);
    if (salePurgesRental.valid) {
      assert.equal(salePurgesRental.data.period, 'total');
      assert.equal(salePurgesRental.data.guaranteeMonths, undefined);
      assert.equal(salePurgesRental.data.advanceMonths, undefined);
    }
  });

  it('affiche la devise choisie (USD ou CDF) + équivalent converti et calcule garantie/avance en mois', () => {
    const cdfDisplay = getPropertyDisplayCurrencies(
      { price: 2850000, currency: 'CDF', period: 'month', status: 'for-rent' },
      2850
    );
    assert.equal(cdfDisplay.primaryCurrency, 'CDF');
    assert.equal(cdfDisplay.secondaryCurrency, 'USD');
    assert.match(cdfDisplay.primaryFormatted, /FC/);
    assert.match(cdfDisplay.secondaryFormatted, /1\s?000|\$1\s?000/);
    assert.equal(cdfDisplay.periodSuffixCompact, '/mois');

    const annualBreakdown = computeRentalBreakdown(
      {
        price: 12000,
        currency: 'USD',
        period: 'year',
        status: 'for-rent',
        guaranteeMonths: 3,
        advanceMonths: 2,
      },
      2850
    );
    assert.ok(annualBreakdown);
    assert.equal(annualBreakdown.isAnnual, true);
    assert.equal(annualBreakdown.monthlyEquivalent, 1000);
    assert.equal(annualBreakdown.guaranteeAmount, 3000);
    assert.equal(annualBreakdown.advanceAmount, 2000);
    assert.equal(annualBreakdown.totalEntryMonths, 5);
    assert.equal(annualBreakdown.totalEntryAmount, 5000);
  });

  it('ne signale pas à tort un loyer équitable en CDF ou en périodicité annuelle comme prix anormalement bas', () => {
    const fairCdfRent = makeProperty({
      id: 'prop_cdf_fair',
      status: 'for-rent',
      currency: 'CDF',
      period: 'month',
      price: 4275000, // 1500 USD / mois à Gombe (> minRent 700$)
      commune: 'Gombe',
    });
    const resCdf = analyzePropertyForFraud(fairCdfRent, [fairCdfRent], []);
    assert.equal(resCdf.flags.some((f) => f.code === 'ABNORMALLY_LOW_PRICE'), false);

    const fairAnnualRent = makeProperty({
      id: 'prop_annual_fair',
      status: 'for-rent',
      currency: 'USD',
      period: 'year',
      price: 18000, // 1500 USD / mois
      commune: 'Gombe',
    });
    const resAnnual = analyzePropertyForFraud(fairAnnualRent, [fairAnnualRent], []);
    assert.equal(resAnnual.flags.some((f) => f.code === 'ABNORMALLY_LOW_PRICE'), false);
  });
});

describe('8. Résolution publique des coordonnées de l annonceur (visiteur non connecté)', () => {
  it('résout le vrai nom et WhatsApp depuis les champs joints de l annonce même sans utilisateur connecté ni allUsers', () => {
    const prop = makeProperty({
      id: 'prop_guest_1',
      agentId: 'usr_real_agent',
      agentName: 'Jean-Paul Kabasele',
      agentPhone: '+243 821 445 566',
      agentWhatsapp: '+243 998 776 655',
      agentEmail: 'jp.kabasele@kinimmo.com',
      contactPhone: '+243 821 445 566',
      contactWhatsapp: '+243 998 776 655',
      contactEmail: 'jp.kabasele@kinimmo.com',
    });

    const resolved = resolvePropertyAdvertiser(prop, {
      agents: [],
      agencies: [],
      allUsers: [], // visiteur non connecté
    });

    assert.equal(resolved.name, 'Jean-Paul Kabasele');
    assert.equal(resolved.whatsapp, '+243 998 776 655');
    assert.equal(resolved.phone, '+243 821 445 566');
    assert.equal(resolved.email, 'jp.kabasele@kinimmo.com');
  });

  it('associe l agent via userId et ignore les numéros fictifs de repli au profit du vrai numéro', () => {
    const prop = makeProperty({
      id: 'prop_guest_2',
      agentId: 'usr_99',
      agentName: 'Sarah Mulumba',
      agentWhatsapp: '+243 855 123 456',
      agentPhone: '+243 855 123 456',
    });

    const resolved = resolvePropertyAdvertiser(prop, {
      agents: [
        {
          id: 'agent_99',
          userId: 'usr_99',
          name: 'Sarah Mulumba',
          title: 'Courtière',
          email: 'sarah@kinimmo.com',
          phone: '+243 81 000 0000', // placeholder injecté par sanitizeAgent
          whatsapp: '+243 81 000 0000',
          avatar: '',
          bio: '',
          rating: 5,
          reviewCount: 1,
          listingsCount: 1,
          specialties: [],
          languages: ['Français'],
        },
      ],
      agencies: [],
      allUsers: [],
    });

    assert.equal(resolved.agent?.id, 'agent_99');
    assert.equal(resolved.whatsapp, '+243 855 123 456');
    assert.equal(resolved.phone, '+243 855 123 456');
    assert.equal(resolved.email, 'sarah@kinimmo.com');
  });
});

describe('9. Unification et recalcul dynamique du taux de change USD/CDF', () => {
  it('recalcule immédiatement les montants CDF des forfaits lorsque forceRecalculateCdf est activé', () => {
    const stalePlan = {
      id: 'pro',
      name: 'Pro Courtier',
      audience: 'grand_public',
      priceMonthly: 29,
      priceMonthlyCDF: 82650, // calculé à 2850
      priceYearly: 290,
      priceYearlyCDF: 826500,
    };

    const recalculated = normalizePlan(stalePlan, 2950, true);
    assert.equal(recalculated.priceMonthlyCDF, 85550);
    assert.equal(recalculated.priceYearlyCDF, 855500);
    assert.equal(recalculated.price_cdf, 85550);
    assert.equal(recalculated.price_yearly_cdf, 855500);
  });

  it('applique exactement le taux admin mis à jour sur les conversions annonces USD <-> CDF', () => {
    const usdProp = makeProperty({ price: 1000, currency: 'USD', status: 'for-rent', period: 'month' });
    const displayAt3100 = getPropertyDisplayCurrencies(usdProp, 3100);
    assert.equal(displayAt3100.effectiveRate, 3100);
    assert.match(displayAt3100.secondaryFormatted, /3[\s\u202f]?100[\s\u202f]?000\s?FC/);

    const cdfProp = makeProperty({ price: 3100000, currency: 'CDF', status: 'for-rent', period: 'month' });
    const displayCdfAt3100 = getPropertyDisplayCurrencies(cdfProp, 3100);
    assert.equal(displayCdfAt3100.effectiveRate, 3100);
    assert.match(displayCdfAt3100.secondaryFormatted, /\$1[\s,\u202f]?000/);
  });
});

describe('10. Favoris (disponibilité & expiration 90j) & Recherches enregistrées', () => {
  it('détecte avec précision les annonces disponibles, louées, vendues et expirées (> 90 jours)', () => {
    const now = Date.parse('2026-11-28T12:00:00.000Z');
    const freshDate = new Date(now - 10 * 24 * 60 * 60 * 1000).toISOString();
    const day89 = new Date(now - (LISTING_EXPIRATION_DAYS - 1) * 24 * 60 * 60 * 1000).toISOString();
    const day91 = new Date(now - (LISTING_EXPIRATION_DAYS + 1) * 24 * 60 * 60 * 1000).toISOString();

    assert.equal(
      evaluateFavoriteAvailability(makeProperty({ updatedAt: freshDate, createdAt: freshDate }), now).reason,
      'available'
    );
    assert.equal(
      evaluateFavoriteAvailability(makeProperty({ updatedAt: day89, createdAt: day89 }), now).reason,
      'available'
    );
    assert.equal(
      evaluateFavoriteAvailability(makeProperty({ updatedAt: day91, createdAt: day91 }), now).reason,
      'expired'
    );
    assert.equal(
      evaluateFavoriteAvailability(makeProperty({ listingStatus: 'RENTED', updatedAt: freshDate }), now).reason,
      'rented'
    );
    assert.equal(
      evaluateFavoriteAvailability(makeProperty({ availability_status: 'rented', updatedAt: freshDate }), now).reason,
      'rented'
    );
    assert.equal(
      evaluateFavoriteAvailability(makeProperty({ status: 'sold', updatedAt: freshDate }), now).reason,
      'sold'
    );
    assert.equal(
      evaluateFavoriteAvailability(makeProperty({ listingStatus: 'ARCHIVED', updatedAt: freshDate }), now).reason,
      'expired'
    );
    assert.equal(
      evaluateFavoriteAvailability(makeProperty({ published: false, updatedAt: freshDate }), now).reason,
      'expired'
    );
  });

  it('filtre et nomme correctement les recherches enregistrées avec fréquence immédiate ou quotidienne', () => {
    assert.equal(normalizeAlertFrequency('daily'), 'daily');
    assert.equal(normalizeAlertFrequency('quotidienne'), 'daily');
    assert.equal(normalizeAlertFrequency('weekly'), 'instant');
    assert.equal(normalizeAlertFrequency(undefined), 'instant');

    const normalized = normalizeSavedSearchFilters({
      status: 'for-rent',
      type: 'apartment',
      commune: 'Gombe',
      maxPrice: 2500,
      minBedrooms: 2,
    });
    assert.equal(normalized.commune, 'Gombe');
    assert.equal(normalized.maxPrice, 2500);
    assert.match(suggestSavedSearchTitle(normalized), /À louer.*Appartement.*Gombe/);

    const now = Date.parse('2026-11-28T12:00:00.000Z');
    const freshDate = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();

    const matching = makeProperty({
      status: 'for-rent',
      type: 'apartment',
      commune: 'Gombe',
      price: 1900,
      bedrooms: 3,
      updatedAt: freshDate,
      createdAt: freshDate,
    });
    const wrongPrice = makeProperty({
      status: 'for-rent',
      type: 'apartment',
      commune: 'Gombe',
      price: 3100,
      bedrooms: 3,
      updatedAt: freshDate,
      createdAt: freshDate,
    });
    const rentedProp = makeProperty({
      status: 'for-rent',
      type: 'apartment',
      commune: 'Gombe',
      price: 1900,
      bedrooms: 3,
      listingStatus: 'RENTED',
      updatedAt: freshDate,
      createdAt: freshDate,
    });

    assert.equal(doesPropertyMatchSavedSearch(matching, normalized, now), true);
    assert.equal(doesPropertyMatchSavedSearch(wrongPrice, normalized, now), false);
    assert.equal(doesPropertyMatchSavedSearch(rentedProp, normalized, now), false);
  });
});

describe('11. Règles des Hooks React (anti-régression erreur #310)', () => {
  it('garantit qu aucun composant ou hook personnalisé n appelle de hook après un return ou dans une condition', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (full.endsWith('.tsx') || full.endsWith('.ts')) files.push(full);
      }
    };
    walk(srcRoot);

    const violations: string[] = [];
    const isHookCall = (node: ts.Node): string | null => {
      if (!ts.isCallExpression(node)) return null;
      let name = '';
      if (ts.isIdentifier(node.expression)) name = node.expression.text;
      else if (ts.isPropertyAccessExpression(node.expression)) name = node.expression.name.text;
      return /^use[A-Z0-9]/.test(name) ? name : null;
    };

    for (const file of files) {
      const code = fs.readFileSync(file, 'utf8');
      const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
      const visit = (node: ts.Node) => {
        if (
          (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)) &&
          node.body &&
          ts.isBlock(node.body)
        ) {
          let firstReturnLine: number | null = null;
          const scan = (n: ts.Node, inCond: boolean) => {
            if (ts.isFunctionLike(n) && n !== node) return;
            const isCond =
              inCond ||
              ts.isIfStatement(n) ||
              ts.isConditionalExpression(n) ||
              ts.isWhileStatement(n) ||
              ts.isForStatement(n) ||
              ts.isForOfStatement(n) ||
              ts.isForInStatement(n) ||
              ts.isSwitchStatement(n) ||
              (ts.isBinaryExpression(n) &&
                (n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
                  n.operatorToken.kind === ts.SyntaxKind.BarBarToken));

            if (ts.isReturnStatement(n) && firstReturnLine === null) {
              firstReturnLine = sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
            }
            const hook = isHookCall(n);
            if (hook) {
              const line = sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
              if (firstReturnLine !== null) {
                violations.push(`${path.relative(process.cwd(), file)}:${line} (${hook} après return ligne ${firstReturnLine})`);
              } else if (inCond) {
                violations.push(`${path.relative(process.cwd(), file)}:${line} (${hook} conditionnel)`);
              }
            }
            ts.forEachChild(n, (c) => scan(c, isCond));
          };
          ts.forEachChild(node.body, (stmt) => scan(stmt, false));
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }

    assert.deepEqual(violations, []);
  });
});

describe('12. Profils P1 : Complétude, Disponibilité en direct (< 30 min) & Confidentialité Particulier', () => {
  it('calcule 0% sur un profil vide et atteint 100% quand les champs requis sont renseignés (carte pro agent facultative)', () => {
    const emptyUser = computeProfileCompleteness('user', {});
    assert.equal(emptyUser.percentage, 0);
    assert.equal(emptyUser.totalCount, 6);

    // Rejette les faux numéros et avatars de démonstration
    const fakeUser = computeProfileCompleteness('user', {
      name: 'Jean Test',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb',
      phone: '+243 81 000 0000',
      whatsapp: '+243',
    });
    assert.equal(fakeUser.completedCount, 1);

    const completeUser = computeProfileCompleteness('user', {
      name: 'Grace Mbuyi',
      avatar: '/uploads/images/grace.webp',
      phone: '+243 812 345 678',
      whatsapp: '+243 812 345 678',
      preferredCommune: 'Gombe',
      notificationPreferences: { configured: true, emailAlerts: true },
    });
    assert.equal(completeUser.percentage, 100);

    const schedule = createEmptyAvailabilitySchedule();
    schedule.monday = { enabled: true, start: '08:30', end: '17:30' };

    // Agent sans carte professionnelle -> doit quand même atteindre 100%
    const completeAgentWithoutCard = computeProfileCompleteness('agent', {
      name: 'Patrick Kabongo',
      avatar: '/uploads/images/patrick.jpg',
      phone: '+243 991 223 344',
      whatsapp: '+243 991 223 344',
      preferredCommune: 'Ngaliema',
      notificationPreferences: { configured: true, whatsappAlerts: true },
      bio: 'Conseiller immobilier résidentiel et commercial à Kinshasa depuis 6 ans.',
      specialties: ['Vente', 'Location'],
      operatingCommunes: ['Gombe', 'Ngaliema'],
      languages: ['Français', 'Lingala'],
      experienceYears: 6,
      agencyName: 'Agent indépendant',
      availabilitySchedule: schedule,
      professionalCardNumber: '',
    });
    assert.equal(completeAgentWithoutCard.percentage, 100);

    const emptyAgency = computeProfileCompleteness('agency', {});
    assert.equal(emptyAgency.percentage, 0);
    assert.equal(emptyAgency.totalCount, 14);

    const completeAgency = computeProfileCompleteness('agency', {
      name: 'Gombe Habitat SARL',
      logo: '/uploads/images/logo.png',
      coverImage: '/uploads/images/cover.jpg',
      address: '14 Avenue du Port, Gombe',
      communes: ['Gombe', 'Limete'],
      phone: '+243 815 001 122',
      whatsapp: '+243 815 001 122',
      email: 'contact@gombehabitat.cd',
      rccm: 'CD/KNG/RCCM/24-B-01234',
      nif: 'A2409876Z',
      website: 'https://gombehabitat.cd',
      socialLinks: { facebook: 'https://facebook.com/gombehabitat' },
      description: 'Agence immobilière spécialisée dans les biens résidentiels et bureaux.',
      openingHours: schedule,
    });
    assert.equal(completeAgency.percentage, 100);
  });

  it('évalue la disponibilité de l agent selon l heure de Kinshasa et une activité < 30 minutes', () => {
    const schedule = createEmptyAvailabilitySchedule();
    // 2026-12-01 est un mardi (tuesday). En Afrique/Kinshasa (UTC+1), 10:30 UTC = 11:30 Kinshasa
    schedule.tuesday = { enabled: true, start: '08:00', end: '18:00' };
    const now = new Date('2026-12-01T10:30:00.000Z');

    const active10MinAgo = new Date(now.getTime() - 10 * 60 * 1000).toISOString();
    const resOnline = evaluateAgentAvailability(schedule, active10MinAgo, now);
    assert.equal(resOnline.isAvailableNow, true);
    assert.equal(resOnline.label, 'Disponible maintenant');

    const active31MinAgo = new Date(now.getTime() - 31 * 60 * 1000).toISOString();
    const resStale = evaluateAgentAvailability(schedule, active31MinAgo, now);
    assert.equal(resStale.isAvailableNow, false);

    // Hors horaire (20:30 Kinshasa = 19:30 UTC) même avec activité récente
    const lateEvening = new Date('2026-12-01T19:30:00.000Z');
    const active2MinAgo = new Date(lateEvening.getTime() - 2 * 60 * 1000).toISOString();
    const resOffHours = evaluateAgentAvailability(schedule, active2MinAgo, lateEvening);
    assert.equal(resOffHours.isAvailableNow, false);
  });

  it('masque strictement le téléphone d un particulier tout en générant un lien WhatsApp actif sans numéro brut', () => {
    const propertyFromParticulier = makeProperty({
      id: 'prop_part_1',
      userId: 'usr_part_1',
      advertiserRole: 'user',
      isIndividualSeller: true,
      canContactWhatsapp: true,
      whatsappRedirectUrl: '/api/properties/prop_part_1/whatsapp',
      agentPhone: '',
      agentWhatsapp: '',
      contactPhone: '',
      contactWhatsapp: '',
    });

    const particulierUser = {
      id: 'usr_part_1',
      name: 'Chantal Ilunga',
      email: 'chantal@example.cd',
      phone: '+243 819 555 444',
      whatsapp: '+243 819 555 444',
      role: 'user' as const,
      avatar: '',
      planId: 'starter',
    };

    const resolved = resolvePropertyAdvertiser(propertyFromParticulier, {
      agents: [],
      agencies: [],
      allUsers: [particulierUser],
    });

    assert.equal(resolved.isIndividualSeller, true);
    assert.equal(resolved.phone, '');
    assert.equal(resolved.whatsapp, '');
    assert.equal(resolved.email, '');
    assert.equal(resolved.showPhoneButton, false);
    assert.equal(resolved.canContactWhatsapp, true);

    const waUrl = resolved.buildWhatsappContactUrl('Bonjour');
    assert.ok(waUrl);
    assert.ok(waUrl!.startsWith('/api/properties/prop_part_1/whatsapp'));
    assert.equal(waUrl!.includes('819555444'), false);
    assert.equal(resolved.isAvailableNow, false);
  });

  it('assainit les URL externes et rejette javascript: ou data:', () => {
    assert.equal(sanitizeExternalUrl('kinimmo.com'), 'https://kinimmo.com/');
    assert.equal(sanitizeExternalUrl('https://instagram.com/kinimmo'), 'https://instagram.com/kinimmo');
    assert.equal(sanitizeExternalUrl('javascript:alert(1)'), '');
    assert.equal(sanitizeExternalUrl('data:text/html,<script>'), '');
  });
});

describe('13. Conciergerie P2 : Formulaire simple, statuts, téléphone & matching amélioré', () => {
  it('valide une demande simple en 5 champs sans e-mail et infère projet/type depuis la description', () => {
    assert.equal(CONCIERGE_SERVICES_P2.length, 6);
    assert.equal(normalizeServiceLabel('Demande de devis'), 'Estimation ou demande de devis sur mesure');

    const invalid = validateConciergerieRequest({
      service_type: 'Recherche de bien sur mesure',
      full_name: 'Aline',
      phone: '',
      commune: 'Gombe',
      budget_max: 0,
      description: 'abc',
    });
    assert.equal(invalid.isValid, false);
    assert.ok(invalid.errors.telephone);
    assert.ok(invalid.errors.budgetMax);
    assert.ok(invalid.errors.message);

    const validNoEmail = validateConciergerieRequest({
      service_type: 'Recherche de bien sur mesure',
      full_name: 'Patrick Kabongo',
      phone: '081 234 56 78',
      commune: 'Gombe',
      budget_max: 2500,
      currency: 'USD',
      description: 'Je souhaite louer un appartement meublé 3 chambres avec piscine et sécurité.',
    });
    assert.equal(validNoEmail.isValid, true);
    assert.equal(validNoEmail.sanitized.email, '');
    assert.equal(validNoEmail.sanitized.projet, 'Louer');
    assert.equal(validNoEmail.sanitized.typeBien, 'Appartement');
    assert.equal(validNoEmail.sanitized.status, 'nouvelle');
  });

  it('normalise les statuts P2 et legacy vers les 5 statuts canoniques et unifie les téléphones RDC', () => {
    assert.equal(normalizeConciergeStatusP2('new'), 'nouvelle');
    assert.equal(normalizeConciergeStatusP2('searching'), 'en_cours');
    assert.equal(normalizeConciergeStatusP2('visit_scheduled'), 'en_cours');
    assert.equal(normalizeConciergeStatusP2('properties_found'), 'proposition_envoyee');
    assert.equal(normalizeConciergeStatusP2('completed'), 'terminee');
    assert.equal(normalizeConciergeStatusP2('traite'), 'terminee');
    assert.equal(normalizeConciergeStatusP2('cancelled'), 'annulee');
    assert.equal(normalizeConciergeStatusP2('archive'), 'annulee');

    assert.equal(normalizePhoneKey('081 234 56 78'), '812345678');
    assert.equal(normalizePhoneKey('+243812345678'), '812345678');
    assert.equal(normalizePhoneKey('00243 812 345 678'), '812345678');
  });

  it('calcule le score de matching depuis description/budget USD-CDF et exclut les annonces indisponibles', () => {
    const request = {
      service_type: 'Recherche de bien sur mesure',
      commune: 'Gombe',
      budget_max: 2500,
      currency: 'USD',
      description: 'Cherche à louer appartement 3 chambres avec piscine et générateur à Gombe',
    };

    const perfectRent = makeProperty({
      id: 'prop_rent_perfect',
      title: 'Appartement standing 3 chambres avec piscine',
      description: 'Appartement meublé à louer avec générateur et sécurité 24/7',
      status: 'for-rent',
      type: 'apartment',
      commune: 'Gombe',
      price: 2200,
      currency: 'USD',
      bedrooms: 3,
      amenities: ['Piscine', 'Générateur'],
      published: true,
    });

    const cdfRent = makeProperty({
      id: 'prop_rent_cdf',
      title: 'Appartement confortable Gombe',
      description: 'À louer à Gombe',
      status: 'for-rent',
      type: 'apartment',
      commune: 'Gombe',
      price: 5600000, // 2000 USD à 2800
      currency: 'CDF',
      bedrooms: 3,
      published: true,
    });

    const wrongIntentSale = makeProperty({
      id: 'prop_sale_conflict',
      title: 'Appartement à vendre à Gombe',
      status: 'for-sale',
      type: 'apartment',
      commune: 'Gombe',
      price: 2400, // même si bas prix, conflit vente vs location
      currency: 'USD',
      bedrooms: 3,
      published: true,
    });

    const soldOrUnpublished = makeProperty({
      id: 'prop_sold',
      status: 'sold',
      published: true,
    });

    const matches = findMatchingProperties(
      request,
      [wrongIntentSale, cdfRent, soldOrUnpublished, perfectRent],
      { minScore: 20, exchangeRate: 2800 }
    );

    assert.equal(matches.some((m) => m.property.id === 'prop_sold'), false);
    assert.equal(matches[0].property.id, 'prop_rent_perfect');
    assert.ok(matches[0].score >= 85);
    assert.ok(matches.some((m) => m.property.id === 'prop_rent_cdf'));

    const conflictScore = calculatePropertyMatch(request, wrongIntentSale, 2800);
    assert.ok(conflictScore.reasons.some((r) => r.includes('vente vs location')));
    assert.ok(matches[0].score > conflictScore.totalScore);
  });
});

describe('14. État de connexion de bout en bout (apiClient, ProtectedRoute, rôles & zéro stockage local)', () => {
  it('résout les rôles et permissions serveur/client et bloque les redirections ?next= externes', () => {
    const agentAuth = getRolesAndPermissions('agent');
    assert.deepEqual(agentAuth.roles, ['agent']);
    assert.ok(agentAuth.permissions.includes('listings:create'));
    assert.ok(agentAuth.permissions.includes('pro:access'));

    const adminAuth = getRolesAndPermissions('admin');
    assert.deepEqual(adminAuth.roles, ['admin']);
    assert.ok(adminAuth.permissions.includes('*'));
    assert.ok(adminAuth.permissions.includes('admin:access'));

    assert.equal(isSafeInternalRedirectPath('/publier?draft=1'), true);
    assert.equal(isSafeInternalRedirectPath('/pro/annonces'), true);
    assert.equal(isSafeInternalRedirectPath('//evil.example.com'), false);
    assert.equal(isSafeInternalRedirectPath('/\\evil.example.com'), false);
    assert.equal(isSafeInternalRedirectPath('https://evil.example.com'), false);
    assert.equal(isSafeInternalRedirectPath('/compte\r\nSet-Cookie: a=b'), false);

    assert.equal(buildConnexionRedirectPath('/publier?draft=1'), '/connexion?next=%2Fpublier%3Fdraft%3D1');
    assert.equal(buildConnexionRedirectPath('//evil.com'), '/connexion');
    assert.equal(buildExpiredSessionRedirectUrl('/pro/annonces'), '/connexion?expired=1&next=%2Fpro%2Fannonces');
  });

  it('évalue correctement ProtectedRoute : chargement, non connecté, mauvais rôle (403) et autorisé', () => {
    const basicUser: User = {
      id: 'u_std',
      name: 'Client Kinimmo',
      email: 'client@kinimmo.cd',
      role: 'user',
      planId: 'free',
      avatar: '',
    };
    const adminUser: User = {
      id: 'u_adm',
      name: 'Admin Kinimmo',
      email: 'admin@kinimmo.cd',
      role: 'admin',
      planId: 'pro_elite',
      avatar: '',
    };

    assert.equal(
      evaluateProtectedRouteAccess({ status: 'loading', user: null, allowedRoles: ['admin'] }),
      'loading'
    );
    assert.equal(
      evaluateProtectedRouteAccess({ status: 'unauthenticated', user: null, allowedRoles: ['user'] }),
      'unauthenticated'
    );
    assert.equal(
      evaluateProtectedRouteAccess({ status: 'authenticated', user: basicUser, allowedRoles: ['admin'] }),
      'forbidden'
    );
    assert.equal(
      evaluateProtectedRouteAccess({ status: 'authenticated', user: basicUser, requiredPermissions: ['pro:access'] }),
      'forbidden'
    );
    assert.equal(
      evaluateProtectedRouteAccess({ status: 'authenticated', user: basicUser, allowedRoles: ['user', 'owner'] }),
      'allowed'
    );
    assert.equal(
      evaluateProtectedRouteAccess({ status: 'authenticated', user: adminUser, allowedRoles: ['admin'], requiredPermissions: ['billing:manage'] }),
      'allowed'
    );
  });

  it('apiClient sur erreur 401 tente un seul refresh puis rejoue la requête (single-flight)', async () => {
    let fetchCalls = 0;
    let refreshCalls = 0;
    let unauthorizedCalled = 0;

    const client = createApiClient({
      fetchFn: async () => {
        fetchCalls++;
        // Les 2 appels concurrents reçoivent initialement 401, puis 200 après le refresh unique
        if (refreshCalls === 0) {
          return new Response(JSON.stringify({ success: false, message: 'Token expiré' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ success: true, item: 'ok' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
      refreshFn: async () => {
        refreshCalls++;
        await new Promise((r) => setTimeout(r, 15));
        return true;
      },
      onUnauthorized: () => {
        unauthorizedCalled++;
      },
    });

    const [resA, resB] = await Promise.all([
      client.get('/v1/auth/me'),
      client.get('/v1/auth/me'),
    ]);

    assert.equal(resA.item, 'ok');
    assert.equal(resB.item, 'ok');
    assert.equal(refreshCalls, 1, 'Un seul appel refresh single-flight attendu');
    assert.equal(fetchCalls, 4, 'Chaque requête doit être rejouée exactement une fois après refresh');
    assert.equal(unauthorizedCalled, 0);
  });

  it('apiClient si refresh échoue vide l état et redirige avec un message clair', async () => {
    let clearedCount = 0;
    let redirectCtx: any = null;
    let refreshCalls = 0;

    const client = createApiClient({
      getCurrentPath: () => '/pro/annonces',
      fetchFn: async () =>
        new Response(JSON.stringify({ success: false, message: 'Session expirée' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      refreshFn: async () => {
        refreshCalls++;
        return false;
      },
      clearAuthState: () => {
        clearedCount++;
      },
      onUnauthorized: (ctx) => {
        redirectCtx = ctx;
      },
    });

    await assert.rejects(
      async () => client.get('/properties/my'),
      (err: any) => err instanceof ApiError && err.status === 401
    );

    assert.equal(refreshCalls, 1);
    assert.equal(clearedCount, 1);
    assert.ok(redirectCtx);
    assert.equal(redirectCtx.currentPath, '/pro/annonces');
    assert.match(redirectCtx.message, /session a expiré/i);
  });

  it('apiClient ne tente jamais POST /auth/refresh pour un visiteur sans session préalable', async () => {
    let refreshCalls = 0;
    let clearedCount = 0;

    const client = createApiClient({
      hasSessionHint: () => false,
      fetchFn: async () =>
        new Response(JSON.stringify({ success: false, message: 'Authentification requise' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      refreshFn: async () => {
        refreshCalls++;
        return false;
      },
      clearAuthState: () => {
        clearedCount++;
      },
    });

    await assert.rejects(
      async () => client.get('/favorites', { skipUnauthorizedRedirect: true }),
      (err: any) => err instanceof ApiError && err.status === 401
    );

    assert.equal(refreshCalls, 0, 'Aucun appel refresh ne doit être tenté sans session préalable');
    assert.equal(clearedCount, 1);
  });

  it('garantit qu aucun jeton n est stocké dans localStorage ni sessionStorage', () => {
    const fakeStorage = new Map<string, string>();
    const prevWindow = (globalThis as any).window;
    (globalThis as any).window = {
      localStorage: {
        getItem: (k: string) => fakeStorage.get(k) ?? null,
        setItem: (k: string, v: string) => fakeStorage.set(k, v),
        removeItem: (k: string) => fakeStorage.delete(k),
      },
      sessionStorage: {
        getItem: (k: string) => fakeStorage.get(k) ?? null,
        setItem: (k: string, v: string) => fakeStorage.set(k, v),
        removeItem: (k: string) => fakeStorage.delete(k),
      },
    };
    try {
      fakeStorage.set('kinimmo_token', 'jwt-heritage');
      setStoredToken('secret-jwt-123');
      assert.equal(getStoredToken(), null);
      assert.equal(fakeStorage.has('kinimmo_token'), false);
      assert.equal(fakeStorage.size, 0);
    } finally {
      (globalThis as any).window = prevWindow;
    }

    // Audit statique des modules d'authentification client
    const authFiles = [
      'src/context/AuthContext.tsx',
      'src/services/apiClient.ts',
      'src/services/secureFetch.ts',
      'src/components/Auth/ProtectedRoute.tsx',
    ];
    for (const rel of authFiles) {
      const code = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
      assert.equal(/localStorage\.setItem|sessionStorage\.setItem/.test(code), false, `${rel} ne doit jamais écrire dans localStorage ou sessionStorage`);
    }
  });

  it('résume proprement les appareils connectés depuis le User-Agent pour la console Admin', () => {
    const winChrome = parseDeviceSummary(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
    );
    assert.equal(winChrome.browser, 'Chrome');
    assert.equal(winChrome.os, 'Windows');
    assert.equal(winChrome.deviceType, 'desktop');
    assert.equal(winChrome.label, 'Chrome · Windows');

    const iphoneSafari = parseDeviceSummary(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
    );
    assert.equal(iphoneSafari.browser, 'Safari');
    assert.equal(iphoneSafari.os, 'iPhone');
    assert.equal(iphoneSafari.deviceType, 'mobile');
    assert.equal(iphoneSafari.label, 'Safari · iPhone');

    const androidFirefox = parseDeviceSummary(
      'Mozilla/5.0 (Android 14; Mobile; rv:128.0) Gecko/128.0 Firefox/128.0'
    );
    assert.equal(androidFirefox.browser, 'Firefox');
    assert.equal(androidFirefox.os, 'Android');
    assert.equal(androidFirefox.deviceType, 'mobile');
    assert.equal(androidFirefox.label, 'Firefox · Android');
  });
});







