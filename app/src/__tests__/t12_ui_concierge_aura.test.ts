jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  StyleSheet: { create: <T extends Record<string, unknown>>(styles: T): T => styles },
  View: 'View',
  Text: 'Text',
  ScrollView: 'ScrollView',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  Modal: 'Modal',
}));

import {
  AURA_QUICK_REPLY_CHIPS,
  CONCIERGE_AURA_THEME_TOKENS,
  ConciergeAuraScreen,
  calculateConciergeFinancialBreakdown,
  canAccessConciergeInbox,
  sendAuraChatPrompt,
  submitDraftToInbox,
  takeDraftForReview,
  approveDraftWithPaymentLink,
  payDraftLink,
} from '../ui/screens/ConciergeAuraScreen';
import { ConciergeAuraService } from '../concierge/ConciergeAuraService';
import { CatalogManager } from '../catalog/CatalogManager';
import { HypeControlService } from '../control/hypeControlService';
import { WalletService } from '../wallet/WalletService';
import { initializeFirebase } from '../firebase/config';
import { clearOddLogs } from '../observability/oddLogger';
import { User } from '../types/user';
import { ConciergeRequestItem } from '../types/booking';

const EMOJI_REGEX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

describe('T-12 UI: ConciergeAuraScreen (Aura Chat, Concierge Inbox, Financials & Design v6/v7)', () => {
  let catalog: CatalogManager;
  let conciergeService: ConciergeAuraService;
  let walletService: WalletService;
  let controlService: HypeControlService;

  const explorerUser: User & { concierge_access?: boolean } = {
    id: 'u-explorer-1',
    nombre: 'Sofía Turista',
    email: 'sofia@hype.com',
    telefono: '+527441234567',
    rol: 'turista',
    tema: 'oscuro',
    bank: { clabeLast4: '1111', titular: 'Sofía Turista' },
    concierge_access: false,
  };

  const allyUser: User & { concierge_access?: boolean } = {
    id: 'u-ally-rulos',
    nombre: 'Mariscos Rulo',
    email: 'rulos@hype.com',
    telefono: '+527441112222',
    rol: 'alimentos_bebidas',
    tema: 'oscuro',
    bank: { clabeLast4: '2222', titular: 'Mariscos Rulo' },
    concierge_access: false,
  };

  const conciergeAdmin: User & { concierge_access?: boolean } = {
    id: 'u-concierge-pedro',
    nombre: 'Pedro Concierge',
    email: 'pedro@hype.com',
    telefono: '+527440000000',
    rol: 'admin_hype',
    tema: 'oscuro',
    bank: { clabeLast4: '0000', titular: 'Pedro Concierge' },
    concierge_access: true,
  };

  beforeEach(() => {
    initializeFirebase({ useMocks: true });
    clearOddLogs();
    catalog = new CatalogManager();
    catalog.seedPilotProviders({
      rulosUserId: allyUser.id,
      oneByProUserId: 'u-onebypro',
    });
    conciergeService = new ConciergeAuraService(catalog);
    walletService = new WalletService();
    controlService = new HypeControlService(walletService, catalog);
  });

  it('exports ConciergeAuraScreen React component', () => {
    expect(typeof ConciergeAuraScreen).toBe('function');
  });

  describe('1. Aura Chat UI: quick-reply chips (NO emojis), grey orb/button, real catalog grounding', () => {
    it('provides quick-reply chips with zero emojis (spec §15.10)', () => {
      expect(AURA_QUICK_REPLY_CHIPS.length).toBeGreaterThanOrEqual(3);
      for (const chip of AURA_QUICK_REPLY_CHIPS) {
        expect(typeof chip).toBe('string');
        expect(chip.trim().length).toBeGreaterThan(0);
        expect(EMOJI_REGEX.test(chip)).toBe(false);
      }
    });

    it('grounds chat responses in real catalog via ConciergeAuraService and never invents unavailable items', () => {
      const foodReply = sendAuraChatPrompt(conciergeService, explorerUser, 'Quiero comer mariscos');
      expect(foodReply.escalatedToHumanHost).toBe(false);
      expect(foodReply.recommendedServices.length).toBeGreaterThan(0);
      expect(foodReply.recommendedServices.every((s) => s.activo)).toBe(true);

      // Hotel is not active in pilot catalog -> must NOT invent hotels, must escalate
      const hotelReply = sendAuraChatPrompt(conciergeService, explorerUser, 'Busco un hotel frente al mar');
      expect(hotelReply.recommendedServices).toHaveLength(0);
      expect(hotelReply.escalatedToHumanHost).toBe(true);
      expect(hotelReply.humanHostContact).toBeDefined();
    });
  });

  describe('2. Concierge Draft Inbox & RBAC gating (draft_from_aura -> under_review -> approved -> paid)', () => {
    it('blocks Concierge inbox access for normal Explorer and Ally without concierge_access', () => {
      expect(canAccessConciergeInbox(explorerUser)).toBe(false);
      expect(canAccessConciergeInbox(allyUser)).toBe(false);
      expect(canAccessConciergeInbox(conciergeAdmin)).toBe(true);
    });

    it('runs full pipeline draft_from_aura -> under_review -> approved with consolidated payment link -> paid', () => {
      const items: ConciergeRequestItem[] = [
        { day: 1, allyId: 'u-ally-lucia', serviceName: 'Yate Bahía', netPriceMxn: 4350 },
        { day: 1, allyId: 'u-ally-diego', serviceName: 'Tour La Quebrada', netPriceMxn: 2086 },
        { day: 2, allyId: allyUser.id, serviceName: 'Mariscada Mediana', netPriceMxn: 500 },
      ];

      const draft = controlService.createAuraDraft(explorerUser, {
        occasion: 'Aniversario Acapulco',
        days: 2,
        guests: 4,
        allergiesAndNotes: 'Sin camarón',
        items,
      });

      const submitted = submitDraftToInbox(controlService, explorerUser, draft);
      expect(submitted.status).toBe('draft_from_aura');

      // Normal explorer/ally cannot take for review or approve
      expect(() => takeDraftForReview(controlService, explorerUser, submitted.id)).toThrow();
      expect(() => approveDraftWithPaymentLink(controlService, allyUser, submitted.id)).toThrow();

      // Concierge takes for review -> under_review
      const reviewing = takeDraftForReview(controlService, conciergeAdmin, submitted.id);
      expect(reviewing.status).toBe('under_review');

      // Concierge approves -> approved_payment_sent with consolidated payment link
      const approved = approveDraftWithPaymentLink(controlService, conciergeAdmin, submitted.id);
      expect(approved.status).toBe('approved_payment_sent');
      expect(approved.paymentLinkCode).toMatch(/^HYPE-PAY-/);

      // Explorer pays consolidated link -> paid + bookings created
      walletService.setBalance(explorerUser.id, 10000);
      const paidResult = payDraftLink(controlService, explorerUser, approved.paymentLinkCode!, 'wallet');
      expect(paidResult.request.status).toBe('paid');
      expect(paidResult.serviceBookings).toHaveLength(3);
    });
  });

  describe('3. Financial breakdown (15% Concierge commission + 85% allies)', () => {
    it('calculates 15% Concierge fee on top of allies net subtotal and exposes 85%/15% split', () => {
      const items: ConciergeRequestItem[] = [
        { day: 1, allyId: 'ally_1', serviceName: 'Yate', netPriceMxn: 4350 },
        { day: 1, allyId: 'ally_2', serviceName: 'Tour', netPriceMxn: 2086 },
        { day: 2, allyId: 'ally_3', serviceName: 'Cena', netPriceMxn: 500 },
      ];

      const breakdown = calculateConciergeFinancialBreakdown(items);
      expect(breakdown.alliesSubtotalMxn).toBe(6936);
      expect(breakdown.conciergeCommissionRate).toBe(0.15);
      expect(breakdown.conciergeFeeMxn).toBe(1040);
      expect(breakdown.finalClientTotalMxn).toBe(7976);
      expect(breakdown.alliesSharePct).toBe(85);
      expect(breakdown.conciergeSharePct).toBe(15);
      expect(breakdown.perAllyPayouts).toHaveLength(3);
    });
  });

  describe('4. Design v6/v7 Tokens (#0B0B0E, #8E8E93/#6E6E73, #d4af37, Montserrat, Liquid Glass)', () => {
    it('uses exact v6/v7 color, typography, and Liquid Glass tokens', () => {
      expect(CONCIERGE_AURA_THEME_TOKENS.background.toLowerCase()).toBe('#0b0b0e');
      expect(CONCIERGE_AURA_THEME_TOKENS.orbColorDark.toLowerCase()).toBe('#8e8e93');
      expect(CONCIERGE_AURA_THEME_TOKENS.orbColorLight.toLowerCase()).toBe('#6e6e73');
      expect(CONCIERGE_AURA_THEME_TOKENS.buttonDark.toLowerCase()).toBe('#8e8e93');
      expect(CONCIERGE_AURA_THEME_TOKENS.buttonLight.toLowerCase()).toBe('#6e6e73');
      expect(CONCIERGE_AURA_THEME_TOKENS.priceGold.toLowerCase()).toBe('#d4af37');
      expect(CONCIERGE_AURA_THEME_TOKENS.fontFamily).toBe('Montserrat');
      expect(CONCIERGE_AURA_THEME_TOKENS.liquidGlass.backdropFilter).toBe('blur(16px)');
    });
  });
});
