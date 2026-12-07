import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, Browser, BrowserContext, Page } from 'playwright-core';
import {
  IsolatedServerHandle,
  startIsolatedTestServer,
} from '../helpers/testServerHarness';

const CHROMIUM_EXEC_PATH =
  process.env.PLAYWRIGHT_EXECUTABLE_PATH ||
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';

const DESKTOP_VIEWPORT = { width: 1280, height: 800 };

async function assertZeroTokensInWebStorage(page: Page, stageLabel: string) {
  const findings = await page.evaluate(() => {
    const forbiddenKeys = new Set([
      'kinimmo_token',
      'kinimmo_jwt_token',
      'kinimmo_auth_token',
      'token',
      'access_token',
      'refresh_token',
      'kinimmo_user',
      'kinimmo_admin_session',
      'estatik_local_registered_accounts',
      'kinimmo_stored_accounts',
      'kinimmo_session_user',
    ]);
    const jwtRegex = /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

    const leaks: string[] = [];
    const storages: Array<[string, Storage]> = [
      ['localStorage', window.localStorage],
      ['sessionStorage', window.sessionStorage],
    ];
    for (let s = 0; s < storages.length; s++) {
      const [label, storage] = storages[s];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i) || '';
        const val = storage.getItem(key) || '';
        if (forbiddenKeys.has(key)) {
          leaks.push(`${label}:${key} (clé interdite)`);
        }
        if (jwtRegex.test(val.trim()) || /"password"\s*:|"accessToken"\s*:|"refreshToken"\s*:/i.test(val)) {
          leaks.push(`${label}:${key} (jeton/secret détecté)`);
        }
      }
    }
    return leaks;
  });

  assert.deepEqual(
    findings,
    [],
    `Fuite de jeton/session détectée dans le navigateur (${stageLabel}) : ${findings.join(', ')}`
  );
}

describe('E2E Auth : État de connexion bout en bout sans localStorage/sessionStorage', () => {
  let srv: IsolatedServerHandle;
  let browser: Browser;

  before(async () => {
    srv = await startIsolatedTestServer({ port: 3196 });
    browser = await chromium.launch({
      executablePath: CHROMIUM_EXEC_PATH,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });
  });

  after(async () => {
    if (browser) await browser.close();
    if (srv) await srv.stop();
  });

  async function newDesktopContext(): Promise<{ context: BrowserContext; page: Page; pageErrors: string[] }> {
    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    return { context, page, pageErrors };
  }

  async function registerAccountInPage(
    page: Page,
    payload: { name: string; email: string; phone: string; password: string; role: string }
  ) {
    const res = await page.evaluate(async (p) => {
      const csrfRes = await fetch('/api/auth/csrf', { credentials: 'include' });
      const { csrfToken } = await csrfRes.json();
      const r = await fetch('/api/auth/register', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrfToken },
        body: JSON.stringify({ ...p, termsAccepted: true }),
      });
      return { status: r.status, data: await r.json() };
    }, payload);
    assert.equal(res.status, 201, `Inscription échouée: ${JSON.stringify(res.data)}`);
    return res.data.user;
  }

  it('Session valide : en-tête sans clignotement, persistance GET /api/v1/auth/me et zéro jeton localStorage/sessionStorage', async () => {
    const { context, page, pageErrors } = await newDesktopContext();
    try {
      await page.goto(`${srv.baseUrl}/`, { waitUntil: 'networkidle' });
      await assertZeroTokensInWebStorage(page, 'visiteur initial');

      await registerAccountInPage(page, {
        name: 'Claire Session',
        email: 'claire.session@kinimmo.cd',
        phone: '+243819001101',
        password: 'Km!81Vx#2026Qp',
        role: 'agent',
      });

      // Observer les appels /api/v1/auth/me et retarder légèrement pour vérifier le squelette sans clignotement
      let meCalls = 0;
      let sawConnexionDuringLoading = false;

      await page.route('**/api/v1/auth/me', async (route) => {
        meCalls++;
        await new Promise((r) => setTimeout(r, 320));
        await route.continue();
      });

      const reloadPromise = page.goto(`${srv.baseUrl}/`, { waitUntil: 'domcontentloaded' });
      // Pendant le chargement initial de /api/v1/auth/me : le squelette s'affiche et Connexion ne clignote jamais
      await page.waitForSelector('[data-testid="header-auth-skeleton"]', { timeout: 3000 });
      sawConnexionDuringLoading = await page.locator('[data-testid="header-login-button"]').isVisible();
      assert.equal(
        sawConnexionDuringLoading,
        false,
        'Le bouton Connexion ne doit jamais clignoter pendant le chargement de GET /api/v1/auth/me'
      );

      await reloadPromise;
      await page.waitForSelector('[data-testid="header-profile-button"]', { timeout: 5000 });
      const profileText = await page.locator('[data-testid="header-profile-button"]').innerText();
      assert.ok(profileText.includes('Claire'), `Profil attendu dans le header, reçu: "${profileText}"`);
      assert.ok(meCalls >= 1, 'GET /api/v1/auth/me doit être appelé pour hydrater la session');

      await assertZeroTokensInWebStorage(page, 'session valide après rechargement');
      await page.unroute('**/api/v1/auth/me');
      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  });

  it('Accès à une page protégée sans connexion : redirige vers /connexion?next=... puis revient à la page demandée', async () => {
    const { context, page, pageErrors } = await newDesktopContext();
    try {
      // Créer un compte puis vider les cookies pour tester la redirection sans connexion
      await page.goto(`${srv.baseUrl}/`, { waitUntil: 'networkidle' });
      await registerAccountInPage(page, {
        name: 'David Redirect',
        email: 'david.redirect@kinimmo.cd',
        phone: '+243819001102',
        password: 'Km!82Vx#2026Qp',
        role: 'owner',
      });
      await context.clearCookies();

      // Visiter directement la route protégée /publier?draft=1 sans être connecté
      await page.goto(`${srv.baseUrl}/publier?draft=1`, { waitUntil: 'networkidle' });
      await page.waitForFunction(() => window.location.pathname === '/connexion', { timeout: 5000 });

      const currentUrl = new URL(page.url());
      assert.equal(currentUrl.pathname, '/connexion');
      assert.equal(currentUrl.searchParams.get('next'), '/publier?draft=1');

      // Remplir le formulaire de connexion
      await page.fill('input[placeholder*="nom@exemple.cd"]', 'david.redirect@kinimmo.cd');
      await page.fill('input[type="password"]', 'Km!82Vx#2026Qp');
      await page.click('button[type="submit"]:has-text("Se connecter")');

      // Doit revenir automatiquement sur /publier?draft=1
      await page.waitForFunction(() => window.location.pathname === '/publier', { timeout: 6000 });
      const returnedUrl = new URL(page.url());
      assert.equal(returnedUrl.pathname, '/publier');
      assert.equal(returnedUrl.searchParams.get('draft'), '1');

      await assertZeroTokensInWebStorage(page, 'après connexion et retour vers /publier');
      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  });

  it('Mauvais rôle : un compte chercheur (user) reçoit une page 403 sur /pro et /admin', async () => {
    const { context, page, pageErrors } = await newDesktopContext();
    try {
      await page.goto(`${srv.baseUrl}/`, { waitUntil: 'networkidle' });
      await registerAccountInPage(page, {
        name: 'Chercheur Simple',
        email: 'chercheur.role@kinimmo.cd',
        phone: '+243819001103',
        password: 'Km!83Vx#2026Qp',
        role: 'user',
      });

      for (const restrictedPath of ['/pro', '/admin']) {
        await page.goto(`${srv.baseUrl}${restrictedPath}`, { waitUntil: 'networkidle' });
        await page.waitForSelector('[data-testid="protected-route-forbidden"]', { timeout: 5000 });
        const forbiddenTxt = await page.locator('[data-testid="protected-route-forbidden"]').innerText();
        assert.match(forbiddenTxt, /403/);
        assert.match(forbiddenTxt, /Accès refusé/i);
      }

      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  });

  it('Session expirée : 401 + échec du refresh vide l état et redirige vers /connexion avec un message clair', async () => {
    const { context, page, pageErrors } = await newDesktopContext();
    try {
      await page.goto(`${srv.baseUrl}/`, { waitUntil: 'networkidle' });
      await registerAccountInPage(page, {
        name: 'Paul Expiré',
        email: 'paul.expire@kinimmo.cd',
        phone: '+243819001104',
        password: 'Km!84Vx#2026Qp',
        role: 'owner',
      });

      await page.goto(`${srv.baseUrl}/compte`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-testid="header-profile-button"]', { timeout: 5000 });

      let refreshAttempts = 0;
      await page.route('**/api/auth/refresh', async (route) => {
        refreshAttempts++;
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ success: false, code: 'REFRESH_INVALID', message: 'Refresh expiré' }),
        });
      });
      await page.route('**/api/auth/sessions', async (route) => {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ success: false, code: 'ACCESS_EXPIRED', message: 'Jeton expiré' }),
        });
      });

      // Naviguer vers /compte/securite puis ouvrir l'onglet Sessions qui appelle GET /api/auth/sessions via apiRequest/secureFetch
      await page.click('text=E-mail, sécurité et mot de passe');
      await page.waitForSelector('button:has-text("Sessions")', { timeout: 5000 });
      await page.click('button:has-text("Sessions")');
      await page.waitForFunction(() => window.location.pathname === '/connexion', { timeout: 6000 });

      assert.equal(refreshAttempts, 1, 'apiClient doit tenter un seul refresh avant de déconnecter');
      const noticeText = await page.locator('[data-testid="auth-session-notice"]').innerText();
      assert.match(noticeText, /session a expiré/i);
      assert.equal(await page.locator('[data-testid="header-login-button"]').isVisible(), true);

      await page.unroute('**/api/auth/refresh');
      await page.unroute('**/api/auth/sessions');
      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  });

  it('Déconnexion dans un onglet déconnecte immédiatement les autres onglets et supprime la session', async () => {
    const { context, page: tab1, pageErrors: errors1 } = await newDesktopContext();
    const tab2 = await context.newPage();
    const errors2: string[] = [];
    tab2.on('pageerror', (err) => errors2.push(err.message));

    try {
      await tab1.goto(`${srv.baseUrl}/`, { waitUntil: 'networkidle' });
      await registerAccountInPage(tab1, {
        name: 'Sarah MultiOnglet',
        email: 'sarah.tabs@kinimmo.cd',
        phone: '+243819001105',
        password: 'Km!85Vx#2026Qp',
        role: 'owner',
      });

      await tab1.goto(`${srv.baseUrl}/compte`, { waitUntil: 'networkidle' });
      await tab2.goto(`${srv.baseUrl}/compte`, { waitUntil: 'networkidle' });

      await tab1.waitForSelector('[data-testid="header-profile-button"]', { timeout: 5000 });
      await tab2.waitForSelector('[data-testid="header-profile-button"]', { timeout: 5000 });

      // Déconnexion depuis l'onglet 1
      await tab1.click('button:has-text("Se déconnecter")');
      await tab1.waitForSelector('h3:has-text("Se déconnecter ?")', { timeout: 3000 });
      await tab1.locator('div.fixed button:has-text("Se déconnecter")').click();

      // Onglet 1 revient à l'état non connecté
      await tab1.waitForSelector('[data-testid="header-login-button"]', { timeout: 5000 });

      // Onglet 2 est déconnecté automatiquement via BroadcastChannel (sans localStorage)
      await tab2.waitForFunction(() => window.location.pathname === '/connexion', { timeout: 5000 });
      await tab2.waitForSelector('[data-testid="header-login-button"]', { timeout: 5000 });
      const noticeTab2 = await tab2.locator('[data-testid="auth-session-notice"]').innerText();
      assert.match(noticeTab2, /déconnecté depuis un autre onglet/i);

      // Rechargement sur Onglet 1 confirme que le cookie HttpOnly a bien été supprimé côté serveur
      await tab1.reload({ waitUntil: 'networkidle' });
      await tab1.waitForSelector('[data-testid="header-login-button"]', { timeout: 5000 });

      await assertZeroTokensInWebStorage(tab1, 'onglet 1 après déconnexion');
      await assertZeroTokensInWebStorage(tab2, 'onglet 2 après déconnexion multi-onglets');

      assert.deepEqual(errors1, []);
      assert.deepEqual(errors2, []);
    } finally {
      await context.close();
    }
  });

  it('Admin : onglet Sessions (/admin/sessions) affiche les utilisateurs connectés, rôles, statut en ligne et appareils', async () => {
    const adminSession = await newDesktopContext();
    const clientSession = await newDesktopContext();

    try {
      // Un utilisateur standard se connecte dans un autre navigateur isolé
      await clientSession.page.goto(`${srv.baseUrl}/`, { waitUntil: 'networkidle' });
      await registerAccountInPage(clientSession.page, {
        name: 'Kofi Connecté',
        email: 'kofi.online@kinimmo.cd',
        phone: '+243819001199',
        password: 'Km!89Vx#2026Qp',
        role: 'agent',
      });

      // L'administrateur se connecte via /connexion et ouvre /admin/sessions
      await adminSession.page.goto(`${srv.baseUrl}/connexion`, { waitUntil: 'networkidle' });
      await adminSession.page.fill('input[placeholder*="nom@exemple.cd"]', 'suite.admin@kinimmo.cd');
      await adminSession.page.fill('input[type="password"]', 'KinimmoSuiteAdmin#2026!');
      await adminSession.page.click('button[type="submit"]:has-text("Se connecter")');

      await adminSession.page.waitForFunction(() => window.location.pathname.startsWith('/admin'), { timeout: 6000 });
      await adminSession.page.waitForSelector('aside button:has-text("Sessions")', { timeout: 6000 });
      await adminSession.page.click('aside button:has-text("Sessions")');

      await adminSession.page.waitForFunction(() => window.location.pathname === '/admin/sessions', { timeout: 5000 });
      await adminSession.page.waitForSelector('[data-testid="admin-sessions-panel"]', { timeout: 5000 });
      await adminSession.page.waitForSelector('text=Kofi Connecté', { timeout: 6000 });

      const panelText = await adminSession.page.locator('[data-testid="admin-sessions-panel"]').innerText();
      assert.match(panelText, /Kofi Connecté/);
      assert.match(panelText, /Agent/);
      assert.match(panelText, /En ligne/);
      assert.match(panelText, /Admin Suite Kinimmo/);

      await assertZeroTokensInWebStorage(adminSession.page, 'console admin /admin/sessions');
      assert.deepEqual(adminSession.pageErrors, []);
      assert.deepEqual(clientSession.pageErrors, []);
    } finally {
      await adminSession.context.close();
      await clientSession.context.close();
    }
  });

  it('Parcours visiteur complet sans connexion : affichage immédiat des pages publiques, zéro 401/erreur console et zéro refresh', async () => {
    const { context, page, pageErrors } = await newDesktopContext();
    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];
    let refreshRequests = 0;

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().includes('favicon.ico')) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });
    page.on('request', (req) => {
      if (req.url().includes('/auth/refresh')) {
        refreshRequests++;
      }
    });

    try {
      // Ralentir GET /api/v1/auth/me pour vérifier que la page publique s'affiche sans attendre l'auth
      await page.route('**/api/v1/auth/me', async (route) => {
        await new Promise((r) => setTimeout(r, 700));
        await route.continue();
      });

      const navPromise = page.goto(`${srv.baseUrl}/`, { waitUntil: 'domcontentloaded' });
      // Contenu public visible immédiatement pendant que le squelette auth de l'en-tête charge
      await page.waitForSelector('[data-testid="header-auth-skeleton"]', { timeout: 5000 });
      await page.waitForSelector('main#main-content', { timeout: 3000 });
      await navPromise;
      await page.waitForSelector('[data-testid="header-login-button"]', { timeout: 5000 });
      await page.unroute('**/api/v1/auth/me');

      // Navigation fluide à travers toutes les pages publiques sans connexion
      await page.goto(`${srv.baseUrl}/rechercher`, { waitUntil: 'networkidle' });
      await page.waitForSelector('h1:has-text("Rechercher un bien")', { timeout: 5000 });

      await page.goto(`${srv.baseUrl}/conciergerie`, { waitUntil: 'networkidle' });
      await page.waitForSelector('h1:has-text("Accompagnement immobilier")', { timeout: 5000 });

      await page.goto(`${srv.baseUrl}/agences`, { waitUntil: 'networkidle' });
      await page.goto(`${srv.baseUrl}/visites`, { waitUntil: 'networkidle' });

      // Soumission sans compte d'une demande d'essai conciergerie sur /conciergerie
      await page.goto(`${srv.baseUrl}/conciergerie`, { waitUntil: 'networkidle' });
      await page.fill('#ccg-fullname', 'Lucie Visiteuse');
      await page.fill('#ccg-phone', '+243819002211');
      await page.fill('#ccg-budget', '1800');
      await page.fill('#ccg-description', 'Essai accompagnement conciergerie sans compte pour louer un studio meublé à Gombe.');
      await page.click('button[type="submit"]:has-text("Envoyer ma demande")');
      await page.waitForSelector('h2:has-text("Demande enregistrée avec succès")', { timeout: 6000 });

      assert.equal(refreshRequests, 0, 'Un visiteur sans session ne doit jamais déclencher POST /auth/refresh');
      assert.deepEqual(failedResponses, [], `Aucune requête en erreur (>= 400) attendue pour un visiteur, reçu: ${failedResponses.join(' | ')}`);
      assert.deepEqual(consoleErrors, [], `Aucune erreur console attendue pour un visiteur, reçu: ${consoleErrors.join(' | ')}`);
      assert.deepEqual(pageErrors, []);
      await assertZeroTokensInWebStorage(page, 'parcours visiteur complet');
    } finally {
      await context.close();
    }
  });

  it('Ouverture directe d’un lien d’annonce sans connexion + formulaires visiteurs (contact, RDV, signalement)', async () => {
    const { context, page, pageErrors } = await newDesktopContext();
    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().includes('favicon.ico')) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    try {
      // Récupérer un ID/slug d'annonce publique depuis l'API
      await page.goto(`${srv.baseUrl}/`, { waitUntil: 'networkidle' });
      const firstProp = await page.evaluate(async () => {
        const r = await fetch('/api/properties');
        const j = await r.json();
        const list = j.properties || j.data || [];
        return list.find((p: any) => p.published !== false && p.status !== 'sold') || list[0];
      });
      assert.ok(firstProp?.id, 'Une annonce publique doit exister pour le test deep-link');

      const slugOrId = encodeURIComponent(firstProp.slug || firstProp.id);
      await page.goto(`${srv.baseUrl}/annonces/${slugOrId}`, { waitUntil: 'networkidle' });
      await page.waitForSelector(`text=${firstProp.title}`, { timeout: 6000 });

      // 1. Contact visiteur sans compte
      await page.fill('input[placeholder="Votre nom complet"]', 'Jean Visiteur');
      await page.fill('input[placeholder="Votre téléphone / WhatsApp"]', '+243819002222');
      await page.fill('input[placeholder="Votre adresse email"]', 'jean.visiteur@kinimmo.cd');
      await page.click('button[type="submit"]:has-text("Envoyer le message")');
      await page.waitForSelector('text=Message transmis directement à', { timeout: 5000 });

      // 2. Rendez-vous visiteur sans compte
      await page.click('button:has-text("Demander une visite")');
      await page.waitForSelector('h3:has-text("Programmer une Visite")', { timeout: 4000 });
      await page.fill('input[placeholder="Ex: Patrick Kalonji"]', 'Marc Visiteur');
      await page.fill('input[placeholder="+243 81..."]', '+243819002233');
      await page.click('button[type="submit"]:has-text("Réserver le Créneau")');
      await page.waitForSelector('h4:has-text("Demande de visite enregistrée !")', { timeout: 5000 });
      await page.click('button:has-text("Fermer")');

      // 3. Signalement visiteur sans compte via menu "Plus d'actions" -> "Signaler"
      await page.click('button[aria-label="Plus d\'actions"]');
      await page.waitForSelector('button:has-text("Signaler cette annonce")', { timeout: 4000 });
      await page.click('button:has-text("Signaler cette annonce")');
      await page.waitForSelector('button:has-text("Prix anormalement bas ou trompeur")', { timeout: 4000 });
      await page.click('button:has-text("Prix anormalement bas ou trompeur")');
      await page.waitForSelector('text=Signalement enregistré', { timeout: 5000 });

      assert.deepEqual(failedResponses, [], `Requetes en erreur inattendues: ${failedResponses.join(' | ')}`);
      assert.deepEqual(consoleErrors, [], `Erreurs console inattendues: ${consoleErrors.join(' | ')}`);
      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  });

  it('Action nécessitant un compte (Favori, Alerte, Devis) -> /connexion?next=... -> retour automatique et exécution', async () => {
    const { context, page, pageErrors } = await newDesktopContext();
    try {
      // Créer un compte utilisateur pour le test de reprise après connexion
      await page.goto(`${srv.baseUrl}/`, { waitUntil: 'networkidle' });
      await registerAccountInPage(page, {
        name: 'Nadine Reprise',
        email: 'nadine.reprise@kinimmo.cd',
        phone: '+243819002244',
        password: 'Km!88Vx#2026Qp',
        role: 'user',
      });
      await context.clearCookies();

      // Récupérer une annonce cible
      await page.goto(`${srv.baseUrl}/`, { waitUntil: 'networkidle' });
      const firstProp = await page.evaluate(async () => {
        const r = await fetch('/api/properties');
        const j = await r.json();
        const list = j.properties || j.data || [];
        return list.find((p: any) => p.published !== false && p.status !== 'sold') || list[0];
      });
      assert.ok(firstProp?.id);

      // A. FAVORI : clic visiteur sur /annonces/:slug -> /connexion?next=... -> retour & ajout aux favoris
      const annoncePath = `/annonces/${encodeURIComponent(firstProp.slug || firstProp.id)}`;
      await page.goto(`${srv.baseUrl}${annoncePath}`, { waitUntil: 'networkidle' });
      await page.waitForSelector(`h1:has-text("${firstProp.title}")`, { timeout: 6000 });
      const canonicalAnnoncePath = new URL(page.url()).pathname;

      await page.click('button[aria-label="Plus d\'actions"]');
      await page.waitForSelector('button:has-text("Ajouter aux favoris")', { timeout: 4000 });
      await page.click('button:has-text("Ajouter aux favoris")');

      await page.waitForFunction(() => window.location.pathname === '/connexion', { timeout: 5000 });
      const favConnUrl = new URL(page.url());
      assert.equal(favConnUrl.searchParams.get('next'), canonicalAnnoncePath);
      await page.waitForSelector('[data-testid="auth-pending-action-notice"]', { timeout: 4000 });

      await page.fill('input[placeholder*="nom@exemple.cd"]', 'nadine.reprise@kinimmo.cd');
      await page.fill('input[type="password"]', 'Km!88Vx#2026Qp');
      await page.click('button[type="submit"]:has-text("Se connecter")');

      await page.waitForFunction((expected) => window.location.pathname === expected, canonicalAnnoncePath, { timeout: 6000 });
      await page.waitForSelector('[data-testid="pending-action-feedback"]', { timeout: 6000 });
      const favFeedback = await page.locator('[data-testid="pending-action-feedback"]').innerText();
      assert.match(favFeedback, /ajouté à vos favoris/i);

      // Se déconnecter pour tester Alerte puis Devis en tant que visiteur
      await page.evaluate(async () => {
        const csrfRes = await fetch('/api/auth/csrf', { credentials: 'include' });
        const { csrfToken } = await csrfRes.json();
        await fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrfToken },
          body: '{}',
        });
      });

      // B. ALERTE : clic visiteur sur /rechercher?commune=Gombe -> /connexion?next=... -> retour & sauvegarde alerte
      await page.goto(`${srv.baseUrl}/rechercher?commune=Gombe`, { waitUntil: 'networkidle' });
      await page.click('button:has-text("Enregistrer cette recherche")');
      await page.waitForFunction(() => window.location.pathname === '/connexion', { timeout: 5000 });
      const alertConnUrl = new URL(page.url());
      assert.equal(alertConnUrl.searchParams.get('next'), '/rechercher?commune=Gombe');

      await page.fill('input[placeholder*="nom@exemple.cd"]', 'nadine.reprise@kinimmo.cd');
      await page.fill('input[type="password"]', 'Km!88Vx#2026Qp');
      await page.click('button[type="submit"]:has-text("Se connecter")');

      await page.waitForFunction(() => window.location.pathname === '/rechercher', { timeout: 6000 });
      await page.waitForSelector('[data-testid="pending-action-feedback"]', { timeout: 6000 });
      const alertFeedback = await page.locator('[data-testid="pending-action-feedback"]').innerText();
      assert.match(alertFeedback, /Alerte .* enregistrée/i);

      // Se déconnecter à nouveau pour tester Devis conciergerie sur mesure
      await page.evaluate(async () => {
        const csrfRes = await fetch('/api/auth/csrf', { credentials: 'include' });
        const { csrfToken } = await csrfRes.json();
        await fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrfToken },
          body: '{}',
        });
      });

      // C. DEVIS : clic visiteur sur Estimation/Devis sur mesure -> /connexion?next=/conciergerie -> retour & envoi devis
      await page.goto(`${srv.baseUrl}/conciergerie`, { waitUntil: 'networkidle' });
      await page.click('button:has-text("Estimation ou demande de devis sur mesure")');
      await page.fill('#ccg-fullname', 'Nadine Reprise');
      await page.fill('#ccg-phone', '+243819002244');
      await page.fill('#ccg-budget', '180000');
      await page.fill('#ccg-description', 'Demande de devis sur mesure pour achat villa familiale à Ngaliema.');
      await page.click('button[type="submit"]:has-text("Continuer et demander le devis")');

      await page.waitForFunction(() => window.location.pathname === '/connexion', { timeout: 5000 });
      const quoteConnUrl = new URL(page.url());
      assert.equal(quoteConnUrl.searchParams.get('next'), '/conciergerie');

      await page.fill('input[placeholder*="nom@exemple.cd"]', 'nadine.reprise@kinimmo.cd');
      await page.fill('input[type="password"]', 'Km!88Vx#2026Qp');
      await page.click('button[type="submit"]:has-text("Se connecter")');

      await page.waitForFunction(() => window.location.pathname === '/conciergerie', { timeout: 6000 });
      await page.waitForSelector('h2:has-text("Demande enregistrée avec succès")', { timeout: 6000 });
      const dossierText = await page.locator('main#main-content').innerText();
      assert.match(dossierText, /Estimation ou demande de devis sur mesure/);
      assert.match(dossierText, /KIN-CCG-/);

      await assertZeroTokensInWebStorage(page, 'après reprise Favori/Alerte/Devis');
      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  });
});
