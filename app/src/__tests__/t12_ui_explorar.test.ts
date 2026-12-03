import React from 'react';
import { CatalogManager } from '../catalog/CatalogManager';
import { TouristService } from '../tourist/TouristService';
import { FeedCalendarService } from '../calendar/FeedCalendarService';
import { maestroDarkTheme, maestroLightTheme, typographyTokens } from '../theme/tokens';
import { LiquidGlassThemeProvider } from '../theme/liquidGlass';
import { User } from '../types/user';

// Mock react-native for Node Jest environment
jest.mock('react-native', () => {
  const React = require('react');
  const makeComponent = (name: string) =>
    React.forwardRef((props: any, ref: any) =>
      React.createElement(name, { ...props, ref }, props.children)
    );
  return {
    Platform: { OS: 'web', select: (obj: any) => obj.web ?? obj.default },
    StyleSheet: {
      create: <T extends Record<string, any>>(styles: T): T => styles,
      flatten: (style: any) =>
        Array.isArray(style) ? Object.assign({}, ...style.filter(Boolean)) : style || {},
    },
    View: makeComponent('View'),
    Text: makeComponent('Text'),
    TextInput: makeComponent('TextInput'),
    TouchableOpacity: makeComponent('TouchableOpacity'),
    ScrollView: makeComponent('ScrollView'),
    Modal: ({ visible, children, ...rest }: any) =>
      visible ? React.createElement('Modal', rest, children) : null,
  };
});

import {
  ExplorarScreen,
  EXPLORAR_V6_TOKENS,
  buildExplorarCatalogItems,
  getActiveExplorarCategories,
  filterExplorarItems,
  buildCalendarDatesFromCatalog,
  formatStarRating,
} from '../ui/screens/ExplorarScreen';

function collectElements(node: any, results: any[] = []): any[] {
  if (!node || typeof node !== 'object') return results;
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, results);
    return results;
  }
  results.push(node);
  if (node.props && node.props.children) {
    collectElements(node.props.children, results);
  }
  return results;
}

function collectText(node: any): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  if (typeof node === 'object' && node.props) {
    return collectText(node.props.children);
  }
  return '';
}

function withTestDispatcher<T>(fn: () => T): T {
  const internals = (React as any).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
  const prevDispatcher = internals.ReactCurrentDispatcher.current;
  internals.ReactCurrentDispatcher.current = {
    useState: (initial: any) => {
      const val = typeof initial === 'function' ? initial() : initial;
      return [val, () => {}];
    },
    useMemo: (factory: () => any) => factory(),
    useContext: (ctx: any) => ctx._currentValue,
    useCallback: (cb: any) => cb,
    useEffect: () => {},
    useRef: (val: any) => ({ current: val }),
  };
  try {
    return fn();
  } finally {
    internals.ReactCurrentDispatcher.current = prevDispatcher;
  }
}

function renderTree(element: React.ReactElement): any {
  return withTestDispatcher(() => {
    if (typeof element.type === 'function') {
      const rendered = (element.type as any)(element.props);
      if (!rendered) return null;
      if (typeof rendered.type === 'function') {
        return renderTree(rendered);
      }
      if (rendered.props?.children) {
        return {
          ...rendered,
          props: {
            ...rendered.props,
            children: renderChildren(rendered.props.children),
          },
        };
      }
      return rendered;
    }
    return element;
  });
}

function renderChildren(children: any): any {
  if (Array.isArray(children)) return children.map(renderChildren);
  if (React.isValidElement(children)) return renderTree(children);
  return children;
}

describe('T-12 UI ExplorarScreen (v6 Design System + Real Catalog + Map & Calendar)', () => {
  let catalog: CatalogManager;
  let touristService: TouristService;
  let feedCalendarService: FeedCalendarService;
  const touristUser: User = {
    id: 'u_turista_1',
    nombre: 'Sofía Turista',
    email: 'sofia@hype.com',
    telefono: '7441112233',
    rol: 'turista',
    tema: 'oscuro',
    bank: { clabeLast4: '9999', titular: 'Sofía Turista' },
  };

  beforeEach(async () => {
    catalog = new CatalogManager();
    touristService = new TouristService(catalog);
    feedCalendarService = new FeedCalendarService(touristService, catalog);
    await catalog.seedPilotProviders({
      rulosUserId: 'u_rulos',
      oneByProUserId: 'u_onebypro',
    });
  });

  it('uses ONLY real active catalog from CatalogManager (no invented mock items)', () => {
    const emptyCatalog = new CatalogManager();
    const emptyItems = buildExplorarCatalogItems(emptyCatalog);
    expect(emptyItems).toEqual([]);
    expect(getActiveExplorarCategories(emptyItems)).toEqual(['Todo']);

    const realItems = buildExplorarCatalogItems(catalog);
    expect(realItems.length).toBeGreaterThanOrEqual(2);
    const titles = realItems.map((i) => i.title);
    expect(titles.some((t) => t.includes("Mariscos Rulo's") || t.includes('Ceviche'))).toBe(true);
    expect(titles.some((t) => t.includes('One By Pro'))).toBe(true);
  });

  it('filters by glass search input and dynamic category chips', () => {
    const items = buildExplorarCatalogItems(catalog);
    const categories = getActiveExplorarCategories(items);
    expect(categories[0]).toBe('Todo');
    expect(categories.length).toBeGreaterThan(1);

    const bySearch = filterExplorarItems(items, 'One By Pro', 'Todo');
    expect(bySearch.length).toBeGreaterThanOrEqual(1);
    expect(bySearch.every((i) => i.title.includes('One By Pro') || i.businessName.includes('One By Pro'))).toBe(true);

    const byCategory = filterExplorarItems(items, '', categories[1]);
    expect(byCategory.length).toBeGreaterThanOrEqual(1);
    expect(byCategory.every((i) => i.category === categories[1])).toBe(true);
  });

  it('provides interactive Map coordinates from real active catalog items', () => {
    const items = buildExplorarCatalogItems(catalog);
    const withCoords = items.filter((i) => i.coordinates !== null);
    expect(withCoords.length).toBeGreaterThanOrEqual(2);

    const rulos = withCoords.find((i) => i.businessName === "Mariscos Rulo's");
    expect(rulos?.coordinates?.lat).toBeCloseTo(16.84911, 4);
    expect(rulos?.coordinates?.lng).toBeCloseTo(-99.85405, 4);

    const obp = withCoords.find((i) => i.businessName === 'One By Pro');
    expect(obp?.coordinates?.lat).toBeCloseTo(16.8531, 4);
    expect(obp?.coordinates?.lng).toBeCloseTo(-99.8236, 4);
    expect(obp?.coordinates?.approximate).toBe(true);
  });

  it('provides Calendar view data with coral (#ff8a5c) event dots and real availability dates & prices', () => {
    const items = buildExplorarCatalogItems(catalog);
    const entries = touristService.getTouristCalendarEntries(touristUser);
    const calDates = buildCalendarDatesFromCatalog(items, entries);

    expect(calDates.length).toBeGreaterThanOrEqual(1);
    const dec20 = calDates.find((d) => d.date === '2026-12-20');
    expect(dec20).toBeDefined();
    expect(dec20?.hasEvent).toBe(true);
    expect(dec20?.eventDotColor).toBe('#ff8a5c');
    expect(dec20?.prices.some((p) => p.priceMxn === 250)).toBe(true);
    expect(dec20?.prices.some((p) => p.priceMxn === 350)).toBe(true);
  });

  it('enforces Design v6 tokens (#0B0B0E, #8E8E93/#6E6E73, #d4af37, Montserrat, Liquid Glass) and star ratings without fire emojis', () => {
    expect(EXPLORAR_V6_TOKENS.darkBackground).toBe(maestroDarkTheme.background);
    expect(EXPLORAR_V6_TOKENS.darkBackground).toBe('#0B0B0E');
    expect(EXPLORAR_V6_TOKENS.darkAccent).toBe(maestroDarkTheme.accent);
    expect(EXPLORAR_V6_TOKENS.darkAccent).toBe('#8E8E93');
    expect(EXPLORAR_V6_TOKENS.lightAccent).toBe(maestroLightTheme.accent);
    expect(EXPLORAR_V6_TOKENS.lightAccent).toBe('#6E6E73');
    expect(EXPLORAR_V6_TOKENS.gold).toBe('#d4af37');
    expect(EXPLORAR_V6_TOKENS.coral).toBe('#ff8a5c');
    expect(EXPLORAR_V6_TOKENS.fontFamily).toBe(typographyTokens.appFontFamily);
    expect(EXPLORAR_V6_TOKENS.fontFamily).toBe('Montserrat');

    const stars = formatStarRating(4.8);
    expect(stars).toContain('★');
    expect(stars).not.toContain('🔥');
  });

  it('renders ExplorarScreen with glass search, category chips, map pins, calendar toggle, and NEVER shows Admin area', () => {
    const tree = renderTree(
      React.createElement(ExplorarScreen, {
        catalog,
        feedCalendarService,
        touristService,
        user: touristUser,
      })
    );

    const elements = collectElements(tree);
    const fullText = collectText(tree);

    // Search input present
    const searchInput = elements.find((el) => el.props?.testID === 'explorar-search-input');
    expect(searchInput).toBeDefined();

    // Category chips present
    const todoChip = elements.find((el) => el.props?.testID === 'explorar-chip-Todo');
    expect(todoChip).toBeDefined();

    // Map view & coordinates present
    const mapView = elements.find((el) => el.props?.testID === 'explorar-map-view');
    expect(mapView).toBeDefined();
    expect(fullText).toContain('16.84911');
    expect(fullText).toContain('-99.85405');

    // Calendar toggle present
    const calendarTab = elements.find((el) => el.props?.testID === 'explorar-mode-calendar');
    expect(calendarTab).toBeDefined();

    // Gold price displayed
    const priceTexts = elements.filter(
      (el) =>
        typeof el.props?.testID === 'string' &&
        el.props.testID.startsWith('explorar-price-')
    );
    expect(priceTexts.length).toBeGreaterThanOrEqual(1);

    // Admin area is NEVER shown or offered
    const lower = fullText.toLowerCase();
    expect(lower).not.toContain('admin');
    expect(lower).not.toContain('hype control');
    expect(lower).not.toContain('panel de control');
  });

  it('renders ExplorarScreen in calendar mode with coral (#ff8a5c) event dots and real priced dates', () => {
    const tree = renderTree(
      React.createElement(ExplorarScreen, {
        catalog,
        feedCalendarService,
        touristService,
        user: touristUser,
        initialMode: 'calendar',
      })
    );

    const elements = collectElements(tree);
    const calView = elements.find((el) => el.props?.testID === 'explorar-calendar-view');
    expect(calView).toBeDefined();

    const coralDot = elements.find((el) => el.props?.testID === 'explorar-coral-dot-2026-12-20');
    expect(coralDot).toBeDefined();
    const flatStyle = Array.isArray(coralDot.props.style)
      ? Object.assign({}, ...coralDot.props.style.filter(Boolean))
      : coralDot.props.style;
    expect(flatStyle.backgroundColor).toBe('#ff8a5c');
  });
});
