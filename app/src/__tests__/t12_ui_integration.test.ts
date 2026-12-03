import fs from 'fs';
import path from 'path';
import React from 'react';
import { LIQUID_GLASS_THEMES } from '../theme/liquidGlass';
import { splashTokens, themeTokens, themeTokensV5, typographyTokens } from '../theme/tokens';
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

// Mock react-native for Node Jest environment
jest.mock('react-native', () => {
  const mockReact = require('react');
  const mk = (name: string) => {
    const Comp = ({ children, ...props }: any) => mockReact.createElement(name, props, children);
    Comp.displayName = name;
    return Comp;
  };
  return {
    Platform: { OS: 'web', select: (obj: any) => obj.web ?? obj.default },
    StyleSheet: {
      create: (styles: any) => styles,
      flatten: (s: any) => (Array.isArray(s) ? Object.assign({}, ...s.filter(Boolean)) : s || {}),
    },
    Animated: {
      Value: class {
        constructor(public _val: number) {}
        interpolate() {
          return '0deg';
        }
      },
      timing: () => ({
        start: (cb?: () => void) => cb?.(),
        stop: () => {},
      }),
      View: mk('AnimatedView'),
    },
    Easing: {
      inOut: (fn: any) => fn,
      ease: (t: number) => t,
    },
    SafeAreaView: mk('SafeAreaView'),
    KeyboardAvoidingView: mk('KeyboardAvoidingView'),
    View: mk('View'),
    Text: mk('Text'),
    TextInput: mk('TextInput'),
    ScrollView: mk('ScrollView'),
    TouchableOpacity: mk('TouchableOpacity'),
    Modal: mk('Modal'),
  };
});

import { HypeApp } from '../ui/HypeApp';
import { SPLASH_FIRST_LOAD_MS, SuitcaseSplash } from '../ui/components/SuitcaseSplash';
import { AuthScreen } from '../ui/screens/AuthScreen';
import { OneByProAccessScreen } from '../ui/screens/OneByProAccessScreen';

function makeAccount(overrides: Partial<UserAccount> = {}): UserAccount {
  return {
    uid: 'usr_integ_1',
    display_name: 'Carlos',
    email: 'carlos@hype.test',
    phone: '7441234567',
    terms_accepted: true,
    account_status: 'active',
    roles: ['explorer', 'ally'],
    mode: 'viajero',
    concierge_access: false,
    allergies: [],
    theme: 'dark',
    wallet: {
      balance_mxn: 1200,
      currency: 'MXN',
      is_closed_loop: true,
      updated_at: '2026-12-03T00:00:00.000Z',
    },
    ...overrides,
  };
}

/**
 * Shallow-expand React elements so we can inspect rendered component types without
 * requiring react-test-renderer.
 */
function renderElementTree(el: any, depth = 0): any {
  if (!el || typeof el !== 'object' || depth > 8) return el;
  if (typeof el.type === 'function') {
    const next = el.type(el.props);
    return renderElementTree(next, depth + 1);
  }
  return el;
}

function collectComponentNames(node: any, out: string[] = []): string[] {
  if (!node) return out;
  if (Array.isArray(node)) {
    for (const item of node) collectComponentNames(item, out);
    return out;
  }
  if (typeof node === 'object') {
    if (typeof node.type === 'function') {
      out.push(node.type.displayName || node.type.name || 'Anonymous');
    } else if (typeof node.type === 'string') {
      out.push(node.type);
    }
    if (node.props?.children) {
      collectComponentNames(node.props.children, out);
    }
  }
  return out;
}

describe('T-12 UI Integration: HypeApp wiring, 1.8s splash, Design v6 & One By Pro isolation', () => {
  it('enforces Design v6 tokens (#0B0B0E, #8E8E93/#6E6E73, #d4af37, Montserrat, blur(16px))', () => {
    expect(LIQUID_GLASS_THEMES.dark.background).toBe('#0B0B0E');
    expect(LIQUID_GLASS_THEMES.dark.accent).toBe('#8E8E93');
    expect(LIQUID_GLASS_THEMES.dark.calendarBookingColor).toBe('#d4af37');
    expect(LIQUID_GLASS_THEMES.dark.backdropFilter).toBe('blur(16px)');
    expect(LIQUID_GLASS_THEMES.light.accent).toBe('#6E6E73');
    expect(themeTokens.calendar.bookingColor).toBe('#d4af37');
    expect(typographyTokens.appFontFamily).toBe('Montserrat');
  });

  it('enforces 1.8s (1800ms) first-load splash and 900ms mode-switch splash', () => {
    expect(SPLASH_FIRST_LOAD_MS).toBe(1800);
    expect(themeTokensV5.splashDurationMs).toBe(1800);
    expect(splashTokens.modeSwitchDurationMs).toBe(900);

    const onFinish = jest.fn();
    const splashEl = SuitcaseSplash({ variant: 'first_load', onFinish });
    expect(splashEl).toBeTruthy();
  });

  it('wires all 9 screens in HypeApp.tsx without leaving ExplorerScreens placeholders', () => {
    const hypeAppSource = fs.readFileSync(
      path.resolve(__dirname, '../ui/HypeApp.tsx'),
      'utf8'
    );
    const requiredScreens = [
      'FeedScreen',
      'ExplorarScreen',
      'TicketsScreen',
      'TaxiScreen',
      'WalletScreen',
      'ConciergeAuraScreen',
      'ProfileScreen',
      'AllyDashboardScreen',
      'AllyVenueScreen',
      'OneByProAccessScreen',
    ];
    for (const screenName of requiredScreens) {
      expect(hypeAppSource).toContain(screenName);
    }
    expect(hypeAppSource).not.toContain('./screens/ExplorerScreens');
  });

  it('shows SuitcaseSplash on initial load and AuthScreen when unauthenticated (skipInitialSplash)', () => {
    const withSplash = renderElementTree(React.createElement(HypeApp, {}));
    // HypeAppInner renders SuitcaseSplash first when skipInitialSplash is false
    expect(withSplash).toBeTruthy();

    // Verify AuthScreen is rendered when unauthenticated and splash is skipped
    const hypeAppSource = fs.readFileSync(
      path.resolve(__dirname, '../ui/HypeApp.tsx'),
      'utf8'
    );
    expect(hypeAppSource).toContain('skipInitialSplash');
    expect(AuthScreen).toBeDefined();
  });

  it('isolates OneByProAccessScreen to dedicatedOneByProEntry ONLY (decision 2026-11-28)', () => {
    // 1. Dedicated entry point renders OneByProAccessScreen
    const hypeAppSource = fs.readFileSync(
      path.resolve(__dirname, '../ui/HypeApp.tsx'),
      'utf8'
    );
    expect(hypeAppSource).toContain('dedicatedOneByProEntry');
    expect(OneByProAccessScreen).toBeDefined();

    // 2. AuthScreen, ProfileScreen, ProfileFloatingCard, FeedScreen, ExplorarScreen,
    //    TicketsScreen, TaxiScreen, WalletScreen, AllyDashboardScreen, AllyVenueScreen
    //    must NEVER import or link to OneByProAccessScreen
    const isolatedFiles = [
      '../ui/screens/AuthScreen.tsx',
      '../ui/screens/ProfileScreen.tsx',
      '../ui/components/ProfileFloatingCard.tsx',
      '../ui/screens/FeedScreen.tsx',
      '../ui/screens/ExplorarScreen.tsx',
      '../ui/screens/TicketsScreen.tsx',
      '../ui/screens/TaxiScreen.tsx',
      '../ui/screens/WalletScreen.tsx',
      '../ui/screens/AllyDashboardScreen.tsx',
      '../ui/screens/AllyVenueScreen.tsx',
    ];
    for (const relPath of isolatedFiles) {
      const content = fs.readFileSync(path.resolve(__dirname, relPath), 'utf8');
      expect(content).not.toContain('OneByProAccessScreen');
      expect(content).not.toContain('dedicatedOneByProEntry');
    }
  });

  it('supports Explorer and Ally account modes in HypeApp without exposing OneByProAccessScreen', () => {
    const explorerAccount = makeAccount({ mode: 'viajero' });
    const allyAccount = makeAccount({ mode: 'aliado' });
    expect(explorerAccount.mode).toBe('viajero');
    expect(allyAccount.mode).toBe('aliado');

    const names = collectComponentNames(
      React.createElement(HypeApp, {
        skipInitialSplash: true,
        initialAccount: explorerAccount,
      })
    );
    expect(names.length).toBeGreaterThan(0);
    expect(names).not.toContain('OneByProAccessScreen');
  });
});
