import React from 'react';
import { WalletService, RECHARGE_CHIPS } from '../wallet/WalletService';
import { initializeFirebase } from '../firebase/config';
import { clearOddLogs } from '../observability/oddLogger';
import { User, UserAccount } from '../types/user';
import { Booking } from '../types/booking';

// Mock react-native for Node Jest environment
jest.mock('react-native', () => {
  const React = require('react');
  const mockComp = (name: string) =>
    ({ children, ...props }: any) =>
      React.createElement(name, props, children);

  return {
    Platform: { OS: 'web', select: (obj: any) => obj.web ?? obj.default },
    StyleSheet: { create: (styles: any) => styles },
    View: mockComp('View'),
    Text: mockComp('Text'),
    ScrollView: mockComp('ScrollView'),
    TouchableOpacity: mockComp('TouchableOpacity'),
    TextInput: mockComp('TextInput'),
    Modal: mockComp('Modal'),
  };
});

import {
  WalletScreen,
  WALLET_DESIGN_TOKENS,
  getWalletThemeTokens,
  calculateHybridPaymentBreakdown,
  isAllyContext,
  formatMxn,
  getLedgerLabel,
} from '../ui/screens/WalletScreen';
import { LiquidGlassThemeProvider } from '../theme/liquidGlass';

/** Helper to recursively collect text and element nodes from a React element tree */
function collectTreeText(node: any): string[] {
  if (node == null || typeof node === 'boolean') return [];
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (Array.isArray(node)) return node.flatMap(collectTreeText);
  if (typeof node === 'object') {
    if (typeof node.type === 'function') {
      return collectTreeText(node.type(node.props));
    }
    return collectTreeText(node.props?.children);
  }
  return [];
}

function findElementsByType(node: any, typeName: string): any[] {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap((n) => findElementsByType(n, typeName));
  let results: any[] = [];
  if (typeof node.type === 'function') {
    const rendered = node.type(node.props);
    return findElementsByType(rendered, typeName);
  }
  if (node.type === typeName) {
    results.push(node);
  }
  if (node.props?.children) {
    results = results.concat(findElementsByType(node.props.children, typeName));
  }
  return results;
}

describe('T-12 UI Wallet: WalletScreen wired to WalletService (TDD)', () => {
  let walletService: WalletService;

  const touristUser: User = {
    id: 'u-turista-wallet-01',
    nombre: 'Sofía Viajera',
    email: 'sofia@hype.com',
    telefono: '7441002000',
    rol: 'turista',
    tema: 'oscuro',
    bank: { clabeLast4: '4321', titular: 'Sofía Viajera' },
  };

  const allyUser: User = {
    id: 'u-ally-rulos',
    nombre: "Mariscos Rulo's",
    email: 'rulos@hype.com',
    telefono: '7442003000',
    rol: 'alimentos_bebidas',
    tema: 'oscuro',
    bank: { clabeLast4: '8765', titular: 'Raul Rulos' },
  };

  const allyAccount: UserAccount = {
    uid: allyUser.id,
    display_name: allyUser.nombre,
    email: allyUser.email,
    phone: allyUser.telefono,
    terms_accepted: true,
    account_status: 'active',
    roles: ['explorer', 'ally'],
    mode: 'aliado',
    concierge_access: false,
    allergies: [],
    theme: 'dark',
    wallet: {
      balance_mxn: 0,
      currency: 'MXN',
      is_closed_loop: true,
      updated_at: '2026-12-03T00:00:00Z',
    },
    bank: allyUser.bank,
  };

  let prevDispatcher: any;

  beforeEach(() => {
    initializeFirebase({ useMocks: true });
    clearOddLogs();
    walletService = new WalletService();

    // Lightweight React hook dispatcher for Node test environment (no react-test-renderer installed)
    const internals = (React as any).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
    prevDispatcher = internals.ReactCurrentDispatcher.current;
    internals.ReactCurrentDispatcher.current = {
      useState: (initial: any) => [typeof initial === 'function' ? initial() : initial, jest.fn()],
      useContext: (context: any) => context._currentValue,
    };
  });

  afterEach(() => {
    const internals = (React as any).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
    internals.ReactCurrentDispatcher.current = prevDispatcher;
  });

  describe('1. Real closed-loop balance and ledger movements from WalletService (no invented balances)', () => {
    it('displays $0.00 MXN and empty ledger when WalletService has no balance or transactions', () => {
      const tree = WalletScreen({ walletService, user: touristUser });
      const texts = collectTreeText(tree).join(' ');

      expect(walletService.getBalance(touristUser.id)).toBe(0);
      expect(texts).toContain(formatMxn(0));
      expect(texts).toContain('CIRCUITO CERRADO');
      expect(texts).toMatch(/Sin movimientos registrados/i);
    });

    it('displays real updated balance and ledger movements after recharge and booking payment', async () => {
      await walletService.rechargeWithStripe(touristUser, 2000);
      const booking: Booking = {
        id: 'b-wallet-ui-1',
        userId: touristUser.id,
        serviceId: 'serv-rulos',
        fecha: '2026-12-10T15:00:00Z',
        estado: 'pendiente',
        monto: 700,
      };
      walletService.processBookingPayment(touristUser, allyUser.id, booking);

      // Tourist balance must be real: 2000 - 700 = 1300
      const tree = WalletScreen({ walletService, user: touristUser });
      const texts = collectTreeText(tree).join(' ');

      expect(texts).toContain(formatMxn(1300));
      expect(texts).toContain(getLedgerLabel('recarga'));
      expect(texts).toContain(getLedgerLabel('pago'));
      expect(texts).toContain(formatMxn(2000));
      expect(texts).toContain(formatMxn(700));
    });
  });

  describe('2. Recharge flow (Stripe simulated/live intent) and hybrid payment breakdown (Wallet + card)', () => {
    it('offers official RECHARGE_CHIPS [500, 1000, 2000, 5000] and executes Stripe intent via WalletService', async () => {
      expect(RECHARGE_CHIPS).toEqual([500, 1000, 2000, 5000]);

      const tree = WalletScreen({ walletService, user: touristUser });
      const texts = collectTreeText(tree).join(' ');
      for (const chip of RECHARGE_CHIPS) {
        expect(texts).toContain(`+$${chip}`);
      }

      const result = await walletService.rechargeWithStripe(touristUser, 1000);
      expect(result.success).toBe(true);
      expect(result.tx.detalles?.stripePaymentIntentId).toMatch(/^pi_test_/);
      expect(walletService.getBalance(touristUser.id)).toBe(1000);
    });

    it('computes and renders hybrid payment breakdown (Wallet + Tarjeta) accurately', async () => {
      await walletService.rechargeWithStripe(touristUser, 500);

      const breakdown = calculateHybridPaymentBreakdown(1500, walletService.getBalance(touristUser.id));
      expect(breakdown).toEqual({
        totalMxn: 1500,
        walletPartMxn: 500,
        cardPartMxn: 1000,
        paymentMethod: 'mixto',
      });

      const fullWallet = calculateHybridPaymentBreakdown(400, 500);
      expect(fullWallet.paymentMethod).toBe('wallet');
      expect(fullWallet.cardPartMxn).toBe(0);

      const fullCard = calculateHybridPaymentBreakdown(400, 0);
      expect(fullCard.paymentMethod).toBe('tarjeta');
      expect(fullCard.walletPartMxn).toBe(0);

      const tree = WalletScreen({
        walletService,
        user: touristUser,
        pendingBookingAmountMxn: 1500,
      });
      const texts = collectTreeText(tree).join(' ');
      expect(texts).toContain('Pago Híbrido');
      expect(texts).toContain(formatMxn(500));
      expect(texts).toContain(formatMxn(1000));
      expect(texts).toContain(formatMxn(1500));
    });
  });

  describe('3. Ally payout / dispersion view (SPEI / Stripe Connect) via WalletService', () => {
    it('detects ally context and renders SPEI / Stripe Connect dispersion view with CLABE last4 only', async () => {
      expect(isAllyContext(touristUser)).toBe(false);
      expect(isAllyContext(allyUser, allyAccount)).toBe(true);

      await walletService.rechargeWithStripe(touristUser, 2000);
      const booking: Booking = {
        id: 'b-ally-disp-1',
        userId: touristUser.id,
        serviceId: 'serv-rulos',
        fecha: '2026-12-10T18:00:00Z',
        estado: 'pendiente',
        monto: 1000,
      };
      walletService.processBookingPayment(touristUser, allyUser.id, booking);
      // 90% of 1000 = 900 MXN
      expect(walletService.getBalance(allyUser.id)).toBe(900);

      const tree = WalletScreen({
        walletService,
        user: allyUser,
        account: allyAccount,
      });
      const texts = collectTreeText(tree).join(' ');

      expect(texts).toContain('Dispersión');
      expect(texts).toContain('SPEI');
      expect(texts).toContain('Stripe Connect');
      expect(texts).toContain('8765');
      expect(texts).toContain('Raul Rulos');
      expect(texts).toContain(formatMxn(900));

      // Execute withdrawal through WalletService
      const withdrawal = walletService.requestWithdrawal(allyUser, 500);
      expect(withdrawal.success).toBe(true);
      expect(withdrawal.saldoRestante).toBe(400);
      expect(withdrawal.tx.tipo).toBe('retiro');
      expect(withdrawal.tx.estado).toBe('pendiente');
    });
  });

  describe('4. Design v6 tokens: #0B0B0E background, #8E8E93 dark / #6E6E73 light, #d4af37 gold, Montserrat, Liquid Glass', () => {
    it('uses exact Design v6 colors, Montserrat typography, and Liquid Glass properties', () => {
      expect(WALLET_DESIGN_TOKENS.dark.background).toBe('#0B0B0E');
      expect(WALLET_DESIGN_TOKENS.dark.accent).toBe('#8E8E93');
      expect(WALLET_DESIGN_TOKENS.light.accent).toBe('#6E6E73');
      expect(WALLET_DESIGN_TOKENS.goldPriceColor).toBe('#d4af37');
      expect(WALLET_DESIGN_TOKENS.fontFamily).toBe('Montserrat');

      const darkTokens = getWalletThemeTokens('dark');
      expect(darkTokens.background).toBe('#0B0B0E');
      expect(darkTokens.accent).toBe('#8E8E93');
      expect(darkTokens.gold).toBe('#d4af37');
      expect(darkTokens.backdropFilter).toBe('blur(16px)');

      const lightTokens = getWalletThemeTokens('light');
      expect(lightTokens.accent).toBe('#6E6E73');
      expect(lightTokens.gold).toBe('#d4af37');
      expect(lightTokens.backdropFilter).toBe('blur(16px)');

      // Verify rendered component applies #0B0B0E background, #d4af37 gold, and Montserrat
      const wrapped = React.createElement(LiquidGlassThemeProvider, {
        initialMode: 'dark',
        children: React.createElement(WalletScreen, { walletService, user: touristUser }),
      });
      const scrollViews = findElementsByType(wrapped, 'ScrollView');
      expect(scrollViews.length).toBeGreaterThan(0);

      const textNodes = findElementsByType(wrapped, 'Text');
      const hasGoldPrice = textNodes.some((node) => {
        const flatStyle = Object.assign({}, ...(Array.isArray(node.props.style) ? node.props.style : [node.props.style]));
        return flatStyle.color === '#d4af37';
      });
      const hasMontserrat = textNodes.some((node) => {
        const flatStyle = Object.assign({}, ...(Array.isArray(node.props.style) ? node.props.style : [node.props.style]));
        return flatStyle.fontFamily === 'Montserrat';
      });
      expect(hasGoldPrice).toBe(true);
      expect(hasMontserrat).toBe(true);
    });
  });
});
