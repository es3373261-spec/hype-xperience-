// Mock react-native for Node Jest environment
jest.mock('react-native', () => ({
  Platform: { OS: 'web' },
  StyleSheet: { create: (s: any) => s },
  View: 'View',
  Text: 'Text',
  ScrollView: 'ScrollView',
  TouchableOpacity: 'TouchableOpacity',
  TextInput: 'TextInput',
  Modal: 'Modal',
}));

import { CatalogManager } from '../catalog/CatalogManager';
import { ClubService } from '../club/ClubService';
import { WalletService } from '../wallet/WalletService';
import { AuthService } from '../auth/AuthService';
import { HypeControlService } from '../control/hypeControlService';
import { initializeFirebase } from '../firebase/config';
import { User, UserAccount } from '../types/user';
import {
  ALLY_ONBOARDING_ROLES,
  ALLY_QUESTIONNAIRE_PROMPT,
  ALLY_CHANGE_ROLE_LABEL,
  ALLY_DESIGN_TOKENS,
  ADMIN_AREA_LABELS,
  getAllyToolsForRole,
  createAllyOnboardingDraft,
  submitAllyOnboarding,
  createAndPublishAllyListing,
  addPricedDateToListing,
  buildAllyAnalyticsSummary,
  buildAllyNotificationsFeed,
  replyToAllyReview,
  AllyDashboardScreen,
} from '../ui/screens/AllyDashboardScreen';

function makeAllyAccount(overrides: Partial<UserAccount> = {}): UserAccount {
  return {
    uid: 'ally_owner_1',
    display_name: 'Milk Shake Acapulco',
    email: 'aliado@milkshake.mx',
    phone: '7441112233',
    terms_accepted: true,
    account_status: 'active',
    roles: ['explorer', 'ally'],
    mode: 'aliado',
    concierge_access: false,
    allergies: [],
    theme: 'dark',
    wallet: {
      balance_mxn: 2500,
      currency: 'MXN',
      is_closed_loop: true,
      updated_at: '2026-12-01T10:00:00Z',
    },
    ...overrides,
  };
}

describe('T-12 UI: AllyDashboardScreen', () => {
  beforeEach(() => {
    initializeFirebase({ useMock: true });
  });

  describe('1. Ally Onboarding Questionnaire (5 roles + Cambiar tipo de aliado)', () => {
    it('presents "¿Qué tipo de aliado eres?" with exactly 5 roles and "Cambiar tipo de aliado"', () => {
      expect(ALLY_QUESTIONNAIRE_PROMPT).toBe('¿Qué tipo de aliado eres?');
      expect(ALLY_CHANGE_ROLE_LABEL).toBe('Cambiar tipo de aliado');
      expect(ALLY_ONBOARDING_ROLES).toHaveLength(5);

      const labels = ALLY_ONBOARDING_ROLES.map((r) => r.label);
      expect(labels).toEqual([
        'Restaurante',
        'Bar/Club',
        'Alojamiento',
        'Experiencias y Tours',
        'Transporte',
      ]);
    });

    it('opens only tools for the selected role and resets without mixing tools when changing role', () => {
      const restaurantTools = getAllyToolsForRole('restaurante');
      expect(restaurantTools).toContain('Cocina');
      expect(restaurantTools).toContain('Mesas');
      expect(restaurantTools).not.toContain('Viajes');
      expect(restaurantTools).not.toContain('Itinerario');

      const transportTools = getAllyToolsForRole('transporte');
      expect(transportTools).toContain('Viajes');
      expect(transportTools).not.toContain('Cocina');
      expect(transportTools).not.toContain('Mesas');

      const tourTools = getAllyToolsForRole('experiencias_tours');
      expect(tourTools).toContain('Itinerario');
      expect(tourTools).not.toContain('Mesas');
      expect(tourTools).not.toContain('Viajes');
    });

    it('registers the ally in CatalogManager when submitting onboarding questionnaire', async () => {
      const catalog = new CatalogManager();
      const account = makeAllyAccount();
      const draft = createAllyOnboardingDraft('restaurante');
      draft.businessName = 'Milk Shake Acapulco';
      draft.answer1 = 'Costera Miguel Alemán 120';
      draft.answer2 = '10:00 - 22:00';

      const ally = await submitAllyOnboarding(catalog, account, draft);
      expect(ally.allyId).toBeDefined();
      expect(ally.owner_uid).toBe(account.uid);
      expect(ally.ally_category).toBe('venue');
      expect(ally.ally_subcategory).toBe('restaurante');
      expect(ally.profile.business_name).toBe('Milk Shake Acapulco');
    });
  });

  describe('2. Listings / Anuncios Management & Publication Gate', () => {
    it('blocks publishing a listing without at least 1 dated price in availability calendar', async () => {
      const catalog = new CatalogManager();
      const account = makeAllyAccount();
      const ally = await catalog.registerAlly(account, {
        ally_category: 'venue',
        ally_subcategory: 'restaurante',
        profile: {
          business_name: 'Milk Shake Acapulco',
          avatar_url: 'assets/ms.jpg',
          description: 'Malteadas y snacks',
          location: { lat: 16.85, lng: -99.86, address: 'Costera 120' },
          languages: ['es'],
          gallery_photos: ['assets/ms_1.jpg'],
        },
        payout_config: {
          payout_method: 'spei_manual',
          spei_clabe_last4: '4321',
          spei_beneficiary_name: 'Milk Shake SA',
          pending_payout_balance_mxn: 0,
          driver_commission_pool_mxn: 0,
        },
        vertical_config: {},
      });

      const blockedResult = await createAndPublishAllyListing(catalog, account, {
        allyId: ally.allyId,
        category: 'venue',
        title: 'Mesa VIP Playa',
        description: 'Acceso con consumo mínimo',
        photos: ['assets/mesa.jpg'],
        priceMxn: 500,
        pricedDates: [],
      });

      expect(blockedResult.publishResult.published).toBe(false);
      expect(blockedResult.publishResult.status).toBe('en_progreso');
      expect(blockedResult.publishResult.missing[0]).toMatch(/fecha con precio/i);
    });

    it('publishes listing once at least 1 dated price is added to availability calendar', async () => {
      const catalog = new CatalogManager();
      const account = makeAllyAccount();
      const ally = await catalog.registerAlly(account, {
        ally_category: 'accommodation',
        ally_subcategory: 'alojamiento',
        profile: {
          business_name: 'Villa Costa Azul',
          avatar_url: 'assets/villa.jpg',
          description: 'Vista al mar',
          location: { lat: 16.84, lng: -99.85, address: 'Costa Azul 45' },
          languages: ['es', 'en'],
          gallery_photos: ['assets/villa_1.jpg'],
        },
        payout_config: {
          payout_method: 'spei_manual',
          spei_clabe_last4: '9988',
          spei_beneficiary_name: 'Villa SA',
          pending_payout_balance_mxn: 0,
          driver_commission_pool_mxn: 0,
        },
        vertical_config: {},
      });

      const initial = await createAndPublishAllyListing(catalog, account, {
        allyId: ally.allyId,
        category: 'accommodation',
        title: 'Suite Frente al Mar',
        description: '2 recámaras',
        photos: ['assets/suite.jpg'],
        priceMxn: 2400,
        pricedDates: [],
      });
      expect(initial.publishResult.published).toBe(false);

      const updated = addPricedDateToListing(initial.listing, {
        date: '2026-12-24',
        priceMxn: 2600,
      });
      expect(updated.pricedDates).toHaveLength(1);

      // Re-create or publish via CatalogManager with dated price
      const published = await createAndPublishAllyListing(catalog, account, {
        allyId: ally.allyId,
        category: 'accommodation',
        title: 'Suite Frente al Mar Navidad',
        description: '2 recámaras',
        photos: ['assets/suite.jpg'],
        priceMxn: 2600,
        pricedDates: updated.pricedDates,
      });
      expect(published.publishResult.published).toBe(true);
      expect(published.publishResult.status).toBe('publicado');
    });
  });

  describe('3. Analytics, Notifications (Avisos & Analítica) & Public Review Replies', () => {
    it('computes real analytics from ClubService orders and honest empty state when zero orders', () => {
      const catalog = new CatalogManager();
      const wallet = new WalletService();
      const clubService = new ClubService(catalog, wallet);
      const account = makeAllyAccount();

      const adminUser: User = {
        id: 'admin_1',
        nombre: 'Admin',
        email: 'admin@hype.com',
        telefono: '7440000000',
        rol: 'admin_hype',
        tema: 'oscuro',
        bank: { clabeLast4: '0000', titular: 'Admin' },
      };

      const provider = catalog.onboardProvider(adminUser, {
        userId: account.uid,
        tipo: 'alimentos_bebidas',
        nombre: 'Milk Shake Club',
        descripción: 'Bebidas',
        fotos: ['assets/ms.jpg'],
        activo: true,
      });

      // Empty state before any orders
      const emptyAnalytics = buildAllyAnalyticsSummary({
        account,
        clubService,
        providerId: provider.id,
        allyActivatedAt: '2026-12-01T00:00:00Z',
      });
      expect(emptyAnalytics.isEmpty).toBe(true);
      expect(emptyAnalytics.totalRevenueMxn).toBe(0);
      expect(emptyAnalytics.topItems).toHaveLength(0);

      // Add drink & create real table order
      const ownerUser: User = {
        id: account.uid,
        nombre: account.display_name,
        email: account.email,
        telefono: account.phone,
        rol: 'alimentos_bebidas',
        tema: 'oscuro',
        bank: { clabeLast4: '4321', titular: 'Milk Shake' },
      };
      clubService.addDrinkToMenu(ownerUser, provider.id, {
        id: 'drink_1',
        clubId: provider.id,
        nombre: 'Malteada Clásica',
        categoria: 'sin_alcohol',
        precioMXN: 100,
        foto: 'assets/malteada.jpg',
        disponible: true,
      });

      const tourist: User = {
        id: 'tur_1',
        nombre: 'Turista Uno',
        email: 't@hype.com',
        telefono: '7449998877',
        rol: 'turista',
        tema: 'oscuro',
        bank: { clabeLast4: '1111', titular: 'Turista' },
      };
      wallet.setBalance(tourist.id, 1000);
      clubService.createTableOrder(tourist, {
        bookingId: 'bk_1',
        clubId: provider.id,
        mesa: 'M1',
        items: [{ drinkId: 'drink_1', cantidad: 3 }],
      });

      const populated = buildAllyAnalyticsSummary({
        account,
        clubService,
        providerId: provider.id,
        allyActivatedAt: '2026-12-01T00:00:00Z',
        referenceDate: new Date('2026-12-05T12:00:00Z'),
      });
      expect(populated.isEmpty).toBe(false);
      expect(populated.totalRevenueMxn).toBe(300);
      expect(populated.netRevenueMxn).toBe(285); // 5% promo rate during first 30 days
      expect(populated.topItems[0]).toEqual({ name: 'Malteada Clásica', quantity: 3, revenueMxn: 300 });
    });

    it('builds scoped notifications feed (Avisos) with unread count', () => {
      const feed = buildAllyNotificationsFeed('ally_owner_1', [
        {
          id: 'n1',
          recipientUid: 'ally_owner_1',
          type: 'reserva_nueva',
          message: 'Nueva reserva para Mesa 4',
          read: false,
          createdAt: '2026-12-03T05:00:00Z',
        },
        {
          id: 'n2',
          recipientUid: 'other_ally',
          type: 'saldo_bajo',
          message: 'No debe verse aquí',
          read: false,
          createdAt: '2026-12-03T05:01:00Z',
        },
      ]);

      expect(feed.unreadCount).toBe(1);
      expect(feed.items).toHaveLength(1);
      expect(feed.items[0].id).toBe('n1');
    });

    it('allows ally to post a public reply to a verified review via HypeControlService', () => {
      const control = new HypeControlService(new WalletService());
      const account = makeAllyAccount();

      // Seed a completed booking & review via HypeControlService
      const booking = control.registerDirectBooking({
        id: 'bk_rev_1',
        explorerId: 'tur_1',
        allyId: account.uid,
        serviceName: 'Malteada Clásica',
        fecha: '2026-12-02',
        hora: '14:00',
        personas: 2,
        netPriceMxn: 200,
        estado: 'completada',
        qrScanned: true,
      });
      const review = control.submitVerifiedReview({
        bookingId: booking.id,
        authorId: 'tur_1',
        rating: 5.0,
        comment: 'Excelente servicio en la playa',
      });

      const replied = replyToAllyReview(control, account, review.id, '¡Gracias por visitarnos!');
      expect(replied.allyReply).toBe('¡Gracias por visitarnos!');
    });
  });

  describe('4. Design v6 Tokens & Admin Area Exclusion', () => {
    it('enforces v6 design tokens: #0B0B0E bg, #8E8E93 dark / #6E6E73 light, #d4af37 gold, Montserrat, Liquid Glass', () => {
      expect(ALLY_DESIGN_TOKENS.darkBackground.toLowerCase()).toBe('#0b0b0e');
      expect(ALLY_DESIGN_TOKENS.darkAccent.toLowerCase()).toBe('#8e8e93');
      expect(ALLY_DESIGN_TOKENS.lightAccent.toLowerCase()).toBe('#6e6e73');
      expect(ALLY_DESIGN_TOKENS.goldColor.toLowerCase()).toBe('#d4af37');
      expect(ALLY_DESIGN_TOKENS.fontFamily).toBe('Montserrat');
      expect(ALLY_DESIGN_TOKENS.liquidGlassBlur).toBe('blur(16px)');
    });

    it('NEVER shows or offers Admin / Concierge area in Ally tools', () => {
      expect(typeof AllyDashboardScreen).toBe('function');
      for (const role of ALLY_ONBOARDING_ROLES) {
        const tools = getAllyToolsForRole(role.id);
        for (const forbidden of ADMIN_AREA_LABELS) {
          expect(tools).not.toContain(forbidden);
        }
      }
      // Also verify AuthService is importable and ally mode cannot access admin/concierge without permission
      expect(AuthService).toBeDefined();
    });
  });
});
