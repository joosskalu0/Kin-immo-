/**
 * Tests Unitaires & Intégration Serveur : Conciergerie P2 (Matching & Routes Express/MySQL)
 */

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';

const realPool = require('../config/database');
const conciergeRouter = require('../routes/concierge');
const {
  phonesMatch,
  normalizeConciergeStatusP2,
  calculatePropertyMatchScore,
  findMatchingPropertiesForRequest,
} = require('../utils/conciergeMatching');

const JWT_SECRET = process.env.JWT_SECRET || 'kinimmo_jwt_secret_default_key_2026';

after(async () => {
  await realPool.end();
});

async function withConciergeTestServer(mockDbState, fn) {
  const origQuery = realPool.query.bind(realPool);
  const origExecute = realPool.execute.bind(realPool);

  const runMockSql = async (sql, params = []) => {
    const low = String(sql).trim();

    if (low.startsWith('CREATE TABLE') || low.startsWith('ALTER TABLE')) {
      return [[]];
    }
    if (low.includes('INFORMATION_SCHEMA.COLUMNS')) {
      return [[
        { COLUMN_NAME: 'id', COLUMN_TYPE: 'varchar(64)' },
        { COLUMN_NAME: 'reference', COLUMN_TYPE: 'varchar(50)' },
        { COLUMN_NAME: 'service_type', COLUMN_TYPE: 'varchar(120)' },
        { COLUMN_NAME: 'status', COLUMN_TYPE: 'varchar(50)' },
        { COLUMN_NAME: 'email', COLUMN_TYPE: 'varchar(255)', IS_NULLABLE: 'YES' },
        { COLUMN_NAME: 'assigned_by', COLUMN_TYPE: 'varchar(64)' },
        { COLUMN_NAME: 'assigned_at', COLUMN_TYPE: 'datetime' },
      ]];
    }
    if (low.includes('FROM users WHERE id = ?')) {
      const u = mockDbState.users.find((item) => item.id === params[0]);
      return [u ? [u] : []];
    }
    if (low.includes("SELECT id FROM users WHERE role = 'admin'")) {
      return [mockDbState.users.filter((u) => u.role === 'admin').map((u) => ({ id: u.id }))];
    }
    if (low.includes("SELECT setting_value FROM site_settings WHERE setting_key = 'exchange_rate_usd_cdf'")) {
      return [[{ setting_value: '2800' }]];
    }
    if (low.includes('INSERT INTO concierge_requests')) {
      const row = {
        id: params[0],
        reference: params[1],
        user_id: params[2],
        project_type: params[3],
        property_type: params[4],
        commune: params[5],
        quartier: params[6],
        budget_min: params[7],
        budget_max: params[8],
        currency: params[9],
        bedrooms: params[10],
        bathrooms: params[11],
        parking: params[12],
        furnished: params[13],
        services: params[14],
        description: params[15],
        full_name: params[16],
        phone: params[17],
        whatsapp: params[18],
        email: params[19],
        status: params[20],
        assigned_agent_id: params[21],
        matched_property_ids: params[22],
        service_type: params[23] || 'Recherche de bien sur mesure',
        notes_admin: 'Note interne confidentielle admin',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      mockDbState.requests.push(row);
      return [{ affectedRows: 1 }];
    }
    if (low.includes('INSERT INTO concierge_history')) {
      mockDbState.history.push({
        id: params[0],
        request_id: params[1],
        event_type: params[2],
        label: params[3],
        details: params[4],
        actor_role: params[5],
        actor_name: params[6],
        created_at: new Date().toISOString(),
      });
      return [{ affectedRows: 1 }];
    }
    if (low.includes('INSERT INTO concierge_messages')) {
      mockDbState.messages.push({
        id: params[0],
        request_id: params[1],
        sender_role: params[2],
        sender_id: params[3],
        sender_name: params[4],
        message: params[5],
        created_at: new Date().toISOString(),
      });
      return [{ affectedRows: 1 }];
    }
    if (low.includes('INSERT INTO in_app_notifications')) {
      mockDbState.notifications.push({
        id: params[0],
        user_id: params[1],
        title: params[2],
        message: params[3],
      });
      return [{ affectedRows: 1 }];
    }
    if (low.includes('UPPER(TRIM(c.reference)) = ?')) {
      const ref = String(params[0] || '').toUpperCase();
      const found = mockDbState.requests.find((r) => String(r.reference).toUpperCase() === ref);
      return [found ? [found] : []];
    }
    if (low.includes('FROM concierge_requests WHERE id = ?')) {
      const found = mockDbState.requests.find((r) => r.id === params[0]);
      return [found ? [found] : []];
    }
    if (low.includes('FROM concierge_requests c') && low.includes('WHERE c.id = ?')) {
      const found = mockDbState.requests.find((r) => r.id === params[0]);
      return [found ? [found] : []];
    }
    if (low.includes('FROM properties') && low.includes('WHERE id IN')) {
      const props = mockDbState.properties.filter((p) => params.includes(p.id));
      return [props];
    }
    if (low.includes('FROM properties WHERE id = ?')) {
      const p = mockDbState.properties.find((item) => item.id === params[0]);
      return [p ? [p] : []];
    }
    if (low.includes('FROM properties')) {
      return [mockDbState.properties];
    }
    if (low.includes('INSERT INTO concierge_proposals')) {
      const [id, requestId, propertyId, matchScore, matchReasons, proposedBy, proposedByName, teamNote] = params;
      const existing = mockDbState.proposals.find(
        (p) => p.request_id === requestId && p.property_id === propertyId
      );
      if (existing) {
        existing.match_score = matchScore;
        existing.match_reasons = matchReasons;
        existing.team_note = teamNote || existing.team_note;
      } else {
        mockDbState.proposals.push({
          id,
          request_id: requestId,
          property_id: propertyId,
          match_score: matchScore,
          match_reasons: matchReasons,
          proposed_by: proposedBy,
          proposed_by_name: proposedByName,
          team_note: teamNote,
          client_status: 'pending',
          client_comment: null,
          responded_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }
      return [{ affectedRows: 1 }];
    }
    if (low.includes('SELECT id FROM concierge_proposals WHERE request_id = ? AND property_id = ?')) {
      const found = mockDbState.proposals.find(
        (p) => p.request_id === params[0] && p.property_id === params[1]
      );
      return [found ? [{ id: found.id }] : []];
    }
    if (low.includes('UPDATE concierge_proposals')) {
      const [decision, comment, reqId, propId] = params;
      const found = mockDbState.proposals.find(
        (p) => p.request_id === reqId && p.property_id === propId
      );
      if (found) {
        found.client_status = decision;
        found.client_comment = comment;
        found.responded_at = new Date().toISOString();
      }
      return [{ affectedRows: found ? 1 : 0 }];
    }
    if (low.includes('UPDATE concierge_requests SET matched_property_ids = ?, status = ?')) {
      const [matchedIds, status, id] = params;
      const found = mockDbState.requests.find((r) => r.id === id);
      if (found) {
        found.matched_property_ids = matchedIds;
        found.status = status;
      }
      return [{ affectedRows: found ? 1 : 0 }];
    }
    if (low.includes('FROM concierge_proposals p')) {
      const reqId = params[0];
      const rows = mockDbState.proposals
        .filter((p) => p.request_id === reqId)
        .map((p) => {
          const prop = mockDbState.properties.find((pr) => pr.id === p.property_id);
          return {
            ...p,
            prop_title: prop ? prop.title : null,
            prop_price: prop ? prop.price : 0,
            prop_currency: prop ? prop.currency : 'USD',
            prop_commune: prop ? prop.commune : '',
            prop_quartier: prop ? prop.quartier : '',
            prop_type: prop ? prop.type : '',
            prop_status: prop ? prop.status : '',
            prop_bedrooms: prop ? prop.bedrooms : null,
            prop_bathrooms: prop ? prop.bathrooms : null,
            prop_area: prop ? prop.area : null,
            prop_images: prop ? JSON.stringify(prop.images || []) : '[]',
            prop_address: prop ? prop.address : '',
          };
        });
      return [rows];
    }
    if (low.includes('SELECT property_id, client_status FROM concierge_proposals')) {
      return [mockDbState.proposals.filter((p) => p.request_id === params[0])];
    }
    if (low.includes('FROM concierge_messages WHERE request_id = ?')) {
      return [mockDbState.messages.filter((m) => m.request_id === params[0])];
    }
    if (low.includes('FROM concierge_history WHERE request_id = ?')) {
      return [mockDbState.history.filter((h) => h.request_id === params[0])];
    }
    return [[]];
  };

  realPool.query = runMockSql;
  realPool.execute = runMockSql;

  const app = express();
  app.use(express.json());
  app.use('/api/concierge-requests', conciergeRouter);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}/api/concierge-requests`;

  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    realPool.query = origQuery;
    realPool.execute = origExecute;
  }
}

describe('ConciergeMatching CJS - Normalisation téléphone & algorithme de matching', () => {
  it('compare les numéros RDC avec ou sans indicatif +243 / 0', () => {
    assert.equal(phonesMatch('081 234 56 78', '+243812345678'), true);
    assert.equal(phonesMatch('00243 812 345 678', '0812345678'), true);
    assert.equal(phonesMatch('081 234 56 78', '099 111 22 33'), false);
    assert.equal(normalizeConciergeStatusP2('properties_found'), 'proposition_envoyee');
  });

  it('pré-score les annonces publiées et exclut les biens vendus ou suspendus', () => {
    const request = {
      commune: 'Ngaliema',
      budget_max: 280000,
      currency: 'USD',
      description: 'Je veux acheter une villa 4 chambres avec piscine à Ngaliema',
    };

    const props = [
      {
        id: 'p_best',
        title: 'Villa 4 chambres piscine',
        description: 'Villa à vendre avec jardin et piscine',
        commune: 'Ngaliema',
        quartier: 'Ma Campagne',
        type: 'villa',
        status: 'for-sale',
        price: 260000,
        currency: 'USD',
        bedrooms: 4,
        images: ['img1.jpg'],
        published: 1,
        featured: 1,
      },
      {
        id: 'p_sold',
        title: 'Villa vendue',
        commune: 'Ngaliema',
        type: 'villa',
        status: 'sold',
        price: 250000,
        currency: 'USD',
        published: 1,
      },
      {
        id: 'p_unpublished',
        title: 'Villa brouillon',
        commune: 'Ngaliema',
        type: 'villa',
        status: 'for-sale',
        price: 250000,
        currency: 'USD',
        published: 0,
      },
    ];

    const ranked = findMatchingPropertiesForRequest(request, props, { minScore: 20 });
    assert.equal(ranked.length, 1);
    assert.equal(ranked[0].property.id, 'p_best');
    assert.ok(ranked[0].score >= 85);

    const soldScore = calculatePropertyMatchScore(request, props[1]);
    assert.equal(soldScore.isAvailable, false);
    assert.equal(soldScore.totalScore, 0);
  });
});

describe('Concierge Router P2 - Création, Suivi (Ref + Tél), Matching & Réponse client', () => {
  it('valide les champs requis, génère une référence de suivi, masque notesAdmin et permet suivi + propositions + acceptation', async () => {
    const dbState = {
      users: [
        { id: 'admin_1', name: 'Admin Kinimmo', email: 'admin@kinimmo.cd', role: 'admin', is_verified: 1 },
      ],
      requests: [],
      proposals: [],
      messages: [],
      history: [],
      notifications: [],
      properties: [
        {
          id: 'prop_gombe_1',
          title: 'Appartement lumineux Gombe',
          description: 'Appartement à louer avec piscine et sécurité',
          price: 1800,
          currency: 'USD',
          type: 'apartment',
          status: 'for-rent',
          commune: 'Gombe',
          quartier: 'Socimat',
          address: 'Av. Batetela',
          bedrooms: 3,
          bathrooms: 2,
          area: 160,
          amenities: JSON.stringify(['Piscine', 'Sécurité']),
          images: JSON.stringify(['/uploads/a.jpg']),
          published: 1,
          featured: 1,
          views_count: 15,
        },
      ],
    };

    const adminToken = jwt.sign({ id: 'admin_1', role: 'admin' }, JWT_SECRET, { expiresIn: '1h' });

    await withConciergeTestServer(dbState, async (baseUrl) => {
      // 1. Rejette une requête incomplète
      const badRes = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ full_name: 'Jean', phone: '', commune: 'Gombe' }),
      });
      assert.equal(badRes.status, 400);

      // 2. Crée une demande 5 champs sans e-mail
      const createRes = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service_type: 'Recherche de bien sur mesure',
          full_name: 'Chantal Ilunga',
          phone: '081 555 44 33',
          commune: 'Gombe',
          budget_max: 2000,
          currency: 'USD',
          description: 'Appartement 3 chambres à louer avec piscine à Gombe',
        }),
      });
      assert.equal(createRes.status, 201);
      const createdJson = await createRes.json();
      assert.equal(createdJson.success, true);
      assert.match(createdJson.reference, /^KIN-CCG-\d{4}-\d{4}$/);
      assert.equal(createdJson.data.notesAdmin, undefined);
      assert.equal(createdJson.data.notes_admin, undefined);
      assert.ok(dbState.notifications.length >= 1);

      const ref = createdJson.reference;
      const reqId = createdJson.data.id;

      // 3. Refuse le suivi public si le téléphone ne correspond pas
      const wrongPhoneRes = await fetch(`${baseUrl}/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference: ref, phone: '099 000 00 00' }),
      });
      assert.equal(wrongPhoneRes.status, 403);

      // 4. L'admin consulte les correspondances pré-scorées et envoie une proposition
      const matchesRes = await fetch(`${baseUrl}/${reqId}/matches`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(matchesRes.status, 200);
      const matchesJson = await matchesRes.json();
      assert.equal(matchesJson.data.length, 1);
      assert.equal(matchesJson.data[0].property.id, 'prop_gombe_1');

      const sendPropRes = await fetch(`${baseUrl}/${reqId}/proposals`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          proposals: [{ propertyId: 'prop_gombe_1', score: matchesJson.data[0].score, reasons: matchesJson.data[0].breakdown.reasons }],
          teamNote: 'Voici une sélection adaptée à votre demande.',
        }),
      });
      assert.equal(sendPropRes.status, 201);
      const sendPropJson = await sendPropRes.json();
      assert.equal(sendPropJson.data.status, 'proposition_envoyee');

      // 5. Le client suit son dossier avec format +243 et accepte la proposition
      const trackRes = await fetch(`${baseUrl}/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference: ref, phone: '+243815554433' }),
      });
      assert.equal(trackRes.status, 200);
      const trackJson = await trackRes.json();
      assert.equal(trackJson.data.status, 'proposition_envoyee');
      assert.equal(trackJson.data.proposals.length, 1);
      assert.equal(trackJson.data.notesAdmin, undefined);

      const respondRes = await fetch(`${baseUrl}/track/proposals/prop_gombe_1/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reference: ref,
          phone: '+243 815 554 433',
          decision: 'accepted',
          comment: 'Disponible pour visiter demain matin.',
        }),
      });
      assert.equal(respondRes.status, 200);
      const respondJson = await respondRes.json();
      assert.equal(respondJson.data.proposals[0].client_status, 'accepted');
      assert.equal(respondJson.data.proposals[0].client_comment, 'Disponible pour visiter demain matin.');
    });
  });
});
