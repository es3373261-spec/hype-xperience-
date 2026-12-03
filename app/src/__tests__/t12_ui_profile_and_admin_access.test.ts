import React from 'react';
import { initializeFirebase, resetFirebaseInstance } from '../firebase/config';
import { mockStore } from '../firebase/mock';
import { clearOddLogs } from '../observability/oddLogger';
import { AuthService } from '../auth/AuthService';
import { FloatingProfileService, THEME_PALETTES } from '../profile/FloatingProfileService';
import { RBAC } from '../auth/rbac';
import {
  maestroDarkTheme,
  maestroLightTheme,
  splashTokens,
  themeTokens,
  themeTokensV5,
  typographyTokens,
} from '../theme/tokens';
import { LIQUID_GLASS_THEMES, LiquidGlassThemeMode } from '../theme/liquidGlass';
import { UserAccount } from '../types/user';

// Mock React hooks for direct functional component rendering in Jest node environment
jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (initial: any) => [typeof initial === 'function' ? initial() : initial, jest.fn()],
    useMemo: (factory: () => any) => factory(),
    useCallback: (fn: any) => fn,
    useRef: (initial: any) => ({ current: initial }),
    useEffect: () => {},
  };
});

// Mock react-native for Jest node environment
jest.mock('react-native', () => {
  const ReactActual = require('react');
  const makeComp = (name: string) => {
    const Comp = (props: any) => ReactActual.createElement(name, props, props.children);
    Comp.displayName = name;
    return Comp;
  };
  return {
    Platform: { OS: 'web', select: (obj: any) => obj.web ?? obj.default },
    StyleSheet: {
      create: (styles: any) => styles,
      flatten: (style: any) =>
        Array.isArray(style)
          ? Object.assign({}, ...style.filter(Boolean).map((s: any) => (Array.isArray(s) ? Object.assign({}, ...s.filter(Boolean)) : s)))
          : style || {},
    },
    View: makeComp('View'),
    Text: makeComp('Text'),
    ScrollView: makeComp('ScrollView'),
    TouchableOpacity: makeComp('TouchableOpacity'),
    Modal: makeComp('Modal'),
    SafeAreaView: makeComp('SafeAreaView'),
    Animated: {
      Value: class {
        constructor(public val: number) {}
        interpolate() {
          return '0deg';
        }
      },
      timing: () => ({ start: (cb?: () => void) => cb && cb(), stop: () => {} }),
      View: makeComp('Animated.View'),
    },
    Easing: {
      inOut: () => () => 0,
      ease: () => 0,
    },
  };
});

// Mock liquidGlass context hook so functional components can be invoked directly in node tests
let currentMockMode: LiquidGlassThemeMode = 'dark';
const mockSetMode = jest.fn((next: LiquidGlassThemeMode) => {
  currentMockMode = next;
});

jest.mock('../theme/liquidGlass', () => {
  const actual = jest.requireActual('../theme/liquidGlass');
  return {
    ...actual,
    useLiquidGlassTheme: () => ({
      theme: actual.getLiquidGlassTheme(currentMockMode),
      mode: currentMockMode,
      setMode: mockSetMode,
    }),
  };
});

import {
  ProfileScreen,
  PROFILE_DESIGN_TOKENS,
  switchProfileMode,
  updateProfileThemeMode,
} from '../ui/screens/ProfileScreen';
import {
  OneByProAccessScreen,
  ONE_BY_PRO_DESIGN_TOKENS,
  verifyOneByProAccess,
} from '../ui/screens/OneByProAccessScreen';

function collectText(node: any): string[] {
  if (node == null || typeof node === 'boolean') return [];
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (Array.isArray(node)) return node.flatMap(collectText);
  if (typeof node === 'object') {
    if (typeof node.type === 'function') {
      return collectText(node.type(node.props));
    }
    if (node.props && node.props.children !== undefined) {
      return collectText(node.props.children);
    }
  }
  return [];
}

function collectProps(node: any, predicate: (el: any) => boolean, acc: any[] = []): any[] {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    node.forEach((child) => collectProps(child, predicate, acc));
    return acc;
  }
  if (typeof node.type === 'function') {
    const rendered = node.type(node.props);
    return collectProps(rendered, predicate, acc);
  }
  if (predicate(node)) {
    acc.push(node);
  }
  if (node.props && node.props.children !== undefined) {
    collectProps(node.props.children, predicate, acc);
  }
  return acc;
}

describe('T12: ProfileScreen & OneByProAccessScreen (Design v6 + Admin Access Rule 2026-11-28)', () => {
  let authService: AuthService;
  let profileService: FloatingProfileService;
  let explorerAccount: UserAccount;
  let adminAccount: UserAccount;

  beforeEach(async () => {
    resetFirebaseInstance();
    mockStore.reset();
    clearOddLogs();
    initializeFirebase({ mode: 'mock' });
    authService = new AuthService();
    profileService = new FloatingProfileService();
    currentMockMode = 'dark';
    mockSetMode.mockClear();

    const reg = await authService.registerMinimalAccount({
      display_name: 'Carlos Viajero',
      email: 'carlos@hype.test',
      phone: '+527441112233',
      terms_accepted: true,
    });
    explorerAccount = {
      ...reg.user,
      allergies: ['Mariscos'],
      is_vip: true,
      wallet: {
        ...reg.user.wallet,
        balance_mxn: 1250,
      },
    };

    const adminReg = await authService.bootstrapAdminAccount({
      email: 'pedro@hypexperience.demo',
      display_name: 'Pedro Operador',
      phone: '+527440001122',
    });
    adminAccount = adminReg.user;
  });

  describe('1. Design v6 Tokens & Liquid Glass', () => {
    it('uses Design v6 tokens (#0B0B0E, #8E8E93 dark / #6E6E73 light, #d4af37 gold, Montserrat, blur(16px))', () => {
      expect(PROFILE_DESIGN_TOKENS.background).toBe('#0B0B0E');
      expect(PROFILE_DESIGN_TOKENS.accentDark).toBe('#8E8E93');
      expect(PROFILE_DESIGN_TOKENS.accentLight).toBe('#6E6E73');
      expect(PROFILE_DESIGN_TOKENS.gold).toBe('#d4af37');
      expect(PROFILE_DESIGN_TOKENS.fontFamily).toBe('Montserrat');
      expect(PROFILE_DESIGN_TOKENS.backdropFilter).toBe('blur(16px)');

      expect(maestroDarkTheme.background).toBe('#0B0B0E');
      expect(maestroDarkTheme.accent).toBe('#8E8E93');
      expect(maestroLightTheme.accent).toBe('#6E6E73');
      expect(themeTokens.calendar.bookingColor).toBe('#d4af37');
      expect(themeTokensV5.typography.fontFamily).toBe('Montserrat');
      expect(typographyTokens.appFontFamily).toBe('Montserrat');
      expect(THEME_PALETTES.oscuro.accentGold).toBe('#d4af37');
      expect(LIQUID_GLASS_THEMES.dark.backdropFilter).toBe('blur(16px)');

      expect(ONE_BY_PRO_DESIGN_TOKENS.background).toBe('#0B0B0E');
      expect(ONE_BY_PRO_DESIGN_TOKENS.gold).toBe('#d4af37');
      expect(ONE_BY_PRO_DESIGN_TOKENS.fontFamily).toBe('Montserrat');
    });
  });

  describe('2. ProfileScreen: User Details, Mode Switching (900ms splash) & Theme Selector', () => {
    it('renders user profile details (name, email, phone, wallet MXN, allergies, mode)', () => {
      const tree = ProfileScreen({
        account: explorerAccount,
        authService,
        profileService,
        onLogout: jest.fn(),
      });

      const texts = collectText(tree).join(' | ');
      expect(texts).toContain('Carlos Viajero');
      expect(texts).toContain('carlos@hype.test');
      expect(texts).toContain('+527441112233');
      expect(texts).toContain('1,250');
      expect(texts).toContain('MXN');
      expect(texts).toContain('Mariscos');
      expect(texts).toContain('Explorador');
    });

    it('switches mode Viajero/Explorador <-> Aliado via AuthService with 900ms mode-switch splash', async () => {
      const toAlly = await switchProfileMode(authService, explorerAccount.uid, 'aliado');
      expect(toAlly.user.mode).toBe('aliado');
      expect(toAlly.user.roles).toContain('ally');
      expect(toAlly.splash.durationMs).toBe(900);
      expect(toAlly.splash.durationMs).toBe(splashTokens.modeSwitchDurationMs);
      expect(toAlly.splash.showProgressBar).toBe(false);
      expect(toAlly.splash.showText).toBe(false);

      const toExplorer = await switchProfileMode(authService, explorerAccount.uid, 'viajero');
      expect(toExplorer.user.mode).toBe('viajero');
      expect(toExplorer.splash.durationMs).toBe(900);
    });

    it('renders theme mode selector (dark, light, mono_dark, mono_light) and updates theme via FloatingProfileService', async () => {
      const tree = ProfileScreen({
        account: explorerAccount,
        authService,
        profileService,
        onLogout: jest.fn(),
      });

      const texts = collectText(tree).join(' | ');
      expect(texts).toContain('Oscuro');
      expect(texts).toContain('Claro');
      expect(texts).toContain('Mono Oscuro');
      expect(texts).toContain('Mono Claro');

      const result = await updateProfileThemeMode(
        explorerAccount,
        'light',
        profileService,
        mockSetMode
      );
      expect(mockSetMode).toHaveBeenCalledWith('light');
      expect(result.account.theme).toBe('light');

      const monoResult = await updateProfileThemeMode(
        explorerAccount,
        'mono_dark',
        profileService,
        mockSetMode
      );
      expect(mockSetMode).toHaveBeenCalledWith('mono_dark');
      expect(monoResult.palette.mode).toBe('oscuro');
    });
  });

  describe('3. Admin Access Rule (decision 2026-11-28): ProfileScreen NEVER exposes Admin / One By Pro', () => {
    it('never renders, links, or offers any Admin, Hype Control, Concierge, or One By Pro area — even for admin accounts', () => {
      const regularTree = ProfileScreen({
        account: explorerAccount,
        authService,
        profileService,
        onLogout: jest.fn(),
      });
      const adminTree = ProfileScreen({
        account: adminAccount,
        authService,
        profileService,
        onLogout: jest.fn(),
      });

      const regularText = collectText(regularTree).join(' ').toLowerCase();
      const adminText = collectText(adminTree).join(' ').toLowerCase();

      for (const forbidden of ['one by pro', 'onebypro', 'admin', 'hype control', 'concierge']) {
        expect(regularText).not.toContain(forbidden);
        expect(adminText).not.toContain(forbidden);
      }

      // Ensure no touchable button in ProfileScreen triggers admin/onebypro navigation
      const touchables = collectProps(adminTree, (el) => el.type === 'TouchableOpacity');
      expect(touchables.length).toBeGreaterThan(0);
      for (const btn of touchables) {
        const label = collectText(btn).join(' ').toLowerCase();
        expect(label).not.toContain('one by pro');
        expect(label).not.toContain('admin');
        expect(label).not.toContain('hype control');
      }
    });
  });

  describe('4. OneByProAccessScreen: Isolated Entry Point & Strict RBAC Enforcement', () => {
    it('rejects non-One By Pro users (explorer, ally, guide, staff, null) with clear access denied state', () => {
      expect(verifyOneByProAccess(null).authorized).toBe(false);
      expect(verifyOneByProAccess(explorerAccount).authorized).toBe(false);
      expect(
        verifyOneByProAccess({
          ...explorerAccount,
          mode: 'aliado',
          roles: ['explorer', 'ally'],
          concierge_access: false,
        }).authorized
      ).toBe(false);
      expect(
        verifyOneByProAccess({
          ...explorerAccount,
          roles: ['staff'],
          concierge_access: false,
        }).authorized
      ).toBe(false);

      const deniedTree = OneByProAccessScreen({
        account: explorerAccount,
        authService,
      });
      const deniedTexts = collectText(deniedTree).join(' ');
      expect(deniedTexts).toMatch(/Acceso denegado/i);
      expect(deniedTexts).toContain('One By Pro');
      expect(deniedTexts).not.toContain('Panel exclusivo One By Pro activo');
    });

    it('grants access ONLY to authorized One By Pro / RBAC-approved accounts', () => {
      const check = verifyOneByProAccess(adminAccount);
      expect(check.authorized).toBe(true);
      expect(RBAC.canViewRegisteredAccounts(adminAccount)).toBe(true);

      const grantedTree = OneByProAccessScreen({
        account: adminAccount,
        authService,
      });
      const grantedTexts = collectText(grantedTree).join(' ');
      expect(grantedTexts).toContain('One By Pro');
      expect(grantedTexts).toContain('Pedro Operador');
      expect(grantedTexts).not.toMatch(/Acceso denegado/i);
    });
  });
});
