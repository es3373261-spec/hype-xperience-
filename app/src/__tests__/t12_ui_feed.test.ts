import React from 'react';
import { CatalogManager } from '../catalog/CatalogManager';
import { WalletService } from '../wallet/WalletService';
import { TouristService } from '../tourist/TouristService';
import { TaxiService } from '../taxi/TaxiService';
import { FeedCalendarService } from '../calendar/FeedCalendarService';
import { User } from '../types/user';

// Mock react-native for Node Jest environment BEFORE requiring FeedScreen
jest.mock('react-native', () => {
  const mockReact = require('react');
  const mk =
    (name: string) =>
    ({ children, ...props }: any) =>
      mockReact.createElement(name, props, children);
  return {
    Platform: { OS: 'web' },
    StyleSheet: { create: (styles: any) => styles },
    View: mk('View'),
    Text: mk('Text'),
    ScrollView: mk('ScrollView'),
    TouchableOpacity: mk('TouchableOpacity'),
    Modal: mk('Modal'),
  };
});

const {
  FeedScreen,
  FEED_V6_TOKENS,
  buildFeedViewModel,
  executeQuickBooking,
} = require('../ui/screens/FeedScreen') as typeof import('../ui/screens/FeedScreen');

function makeTourist(id = 'tourist_1', nombre = 'Sofía'): User {
  return {
    id,
    nombre,
    email: `${id}@hype.test`,
    telefono: '+527441002030',
    rol: 'turista',
    tema: 'oscuro',
    bank: { clabeLast4: '1234', titular: nombre },
  };
}

function makeAdmin(): User {
  return {
    id: 'admin_1',
    nombre: 'Pedro Admin',
    email: 'admin@hype.test',
    telefono: '+527440000000',
    rol: 'admin_hype',
    tema: 'oscuro',
    bank: { clabeLast4: '9999', titular: 'Pedro Admin' },
  };
}

function collectText(node: any): string[] {
  if (node == null || typeof node === 'boolean') return [];
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (Array.isArray(node)) return node.flatMap(collectText);
  if (typeof node === 'object') {
    const out: string[] = [];
    if (node.props?.children !== undefined) {
      out.push(...collectText(node.props.children));
    }
    return out;
  }
  return [];
}

function collectStyles(node: any): any[] {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(collectStyles);
  const styles: any[] = [];
  if (node.props?.style) {
    const s = Array.isArray(node.props.style) ? node.props.style : [node.props.style];
    styles.push(...s.filter(Boolean));
  }
  if (node.props?.children) {
    styles.push(...collectStyles(node.props.children));
  }
  return styles;
}

describe('T12 UI FeedScreen (TDD)', () => {
  let catalog: CatalogManager;
  let wallet: WalletService;
  let touristService: TouristService;
  let taxiService: TaxiService;
  let calendarService: FeedCalendarService;
  let tourist: User;

  beforeEach(() => {
    catalog = new CatalogManager();
    wallet = new WalletService();
    touristService = new TouristService(catalog, wallet);
    taxiService = new TaxiService(wallet);
    calendarService = new FeedCalendarService(touristService, catalog);
    tourist = makeTourist();
  });

  it('uses Design v6 tokens (#0B0B0E bg, #8E8E93/#6E6E73 grey accent, #d4af37 gold, Montserrat, Liquid Glass)', () => {
    expect(FEED_V6_TOKENS.dark.background).toBe('#0B0B0E');
    expect(FEED_V6_TOKENS.dark.accent).toBe('#8E8E93');
    expect(FEED_V6_TOKENS.light.accent).toBe('#6E6E73');
    expect(FEED_V6_TOKENS.gold).toBe('#d4af37');
    expect(FEED_V6_TOKENS.fontFamily).toBe('Montserrat');
    expect(FEED_V6_TOKENS.liquidGlass.backdropFilter).toBe('blur(16px)');

    const tree = FeedScreen({
      user: tourist,
      catalogManager: catalog,
      walletService: wallet,
      touristService,
      taxiService,
      feedCalendarService: calendarService,
    });

    const styles = collectStyles(tree);
    const hasBg0B0B0E = styles.some((s) => s.backgroundColor === '#0B0B0E');
    const hasMontserrat = styles.some((s) => s.fontFamily === 'Montserrat');
    const hasGlass = styles.some(
      (s) =>
        typeof s.backgroundColor === 'string' &&
        s.backgroundColor.startsWith('rgba(') &&
        s.backdropFilter === 'blur(16px)'
    );

    expect(hasBg0B0B0E).toBe(true);
    expect(hasMontserrat).toBe(true);
    expect(hasGlass).toBe(true);
  });

  it('displays live widgets: WalletService balance, TaxiService ETA, and next booking from TouristService/FeedCalendarService', () => {
    wallet.setBalance(tourist.id, 1450);

    const admin = makeAdmin();
    const prov = catalog.onboardProvider(admin, {
      userId: 'prov_user_1',
      tipo: 'alimentos_bebidas',
      nombre: "Mariscos Rulo's",
      descripción: 'Mariscos frescos en Acapulco',
      fotos: ['rulos.jpg'],
      activo: true,
    });
    const svc = catalog.createService(admin, {
      providerId: prov.id,
      categoría: 'Restaurantes',
      título: 'Ceviche de pez vela',
      precioMXN: 250,
      horario: '2026-12-10 14:00',
      fotos: ['ceviche.jpg'],
      activo: true,
      ratingFuegos: 5,
    });
    catalog.setCategoryStatus(admin, 'Restaurantes', 'activa');

    // Create & pay a booking so next booking is populated
    const booking = touristService.createBooking(tourist, svc.id, '2026-12-10');
    touristService.payBookingWithWallet(tourist, booking.id);

    // Request & accept a taxi trip so Taxi ETA is live
    const trip = taxiService.requestTrip(tourist, {
      origen: { direccion: 'Hotel Princess', lat: 16.77, lng: -99.79 },
      destino: { direccion: 'Playa CICI', lat: 16.849, lng: -99.854 },
      precioMXN: 150,
    });
    const driver: User = {
      id: 'driver-mario-torres',
      nombre: 'Mario Torres',
      email: 'mario@hype.test',
      telefono: '+527441112233',
      rol: 'transportacion',
      tema: 'oscuro',
      bank: { clabeLast4: '4321', titular: 'Mario Torres' },
    };
    taxiService.acceptTrip(driver, trip.id);
    taxiService.updateDriverLocation(driver, trip.id, { lat: 16.81, lng: -99.82 });

    const vm = buildFeedViewModel({
      user: tourist,
      catalogManager: catalog,
      walletService: wallet,
      touristService,
      taxiService,
      feedCalendarService: calendarService,
    });

    // 1450 - 250 (booking) - 150 (taxi) = 1050
    expect(vm.walletBalanceMxn).toBe(1050);
    expect(vm.taxiWidget.hasActiveTrip).toBe(true);
    expect(vm.taxiWidget.estado).toBe('en_camino');
    expect(vm.taxiWidget.etaText).toMatch(/min/);
    expect(vm.taxiWidget.driverName).toBe('Mario Torres');

    expect(vm.nextBooking).not.toBeNull();
    expect(vm.nextBooking?.title).toBe('Ceviche de pez vela');
    expect(vm.nextBooking?.fecha).toBe('2026-12-10');
    expect(vm.nextBooking?.colorHex).toBe('#d4af37');
  });

  it('builds "Tu plan" checklist and "Anfitriones activos" using ONLY real active catalog (no invented mock catalog)', () => {
    // Empty catalog -> must NOT invent mock hosts or services
    const emptyVm = buildFeedViewModel({
      user: tourist,
      catalogManager: catalog,
      walletService: wallet,
      touristService,
      taxiService,
      feedCalendarService: calendarService,
    });

    expect(emptyVm.activeHosts).toEqual([]);
    expect(emptyVm.feedItems).toEqual([]);

    // Now add 1 active and 1 inactive provider
    const admin = makeAdmin();
    const activeProv = catalog.onboardProvider(admin, {
      userId: 'p1',
      tipo: 'xperience',
      nombre: 'One By Pro',
      descripción: 'Eventos oficiales',
      fotos: ['obp.jpg'],
      activo: true,
    });
    const inactiveProv = catalog.onboardProvider(admin, {
      userId: 'p2',
      tipo: 'alimentos_bebidas',
      nombre: 'Lugar Inactivo',
      descripción: 'No debe aparecer',
      fotos: [],
      activo: false,
    });

    catalog.createService(admin, {
      providerId: activeProv.id,
      categoría: 'Eventos',
      título: 'Sunset Session Acapulco',
      precioMXN: 350,
      horario: '2026-12-12 18:00',
      fotos: ['sunset.jpg'],
      activo: true,
      ratingFuegos: 4.8,
    });
    catalog.createService(admin, {
      providerId: inactiveProv.id,
      categoría: 'Restaurantes',
      título: 'Platillo Fantasma',
      precioMXN: 200,
      fotos: [],
      activo: true,
    });
    catalog.setCategoryStatus(admin, 'Eventos', 'activa');

    const populatedVm = buildFeedViewModel({
      user: tourist,
      catalogManager: catalog,
      walletService: wallet,
      touristService,
      taxiService,
      feedCalendarService: calendarService,
    });

    expect(populatedVm.activeHosts.map((h) => h.nombre)).toEqual(['One By Pro']);
    expect(populatedVm.activeHosts.some((h) => h.nombre === 'Lugar Inactivo')).toBe(false);
    expect(populatedVm.tuPlanChecklist.length).toBeGreaterThan(0);
    expect(
      populatedVm.tuPlanChecklist.some((item) => item.label.includes('Sunset Session Acapulco'))
    ).toBe(true);
  });

  it('wires quick booking flow to TouristService and WalletService', () => {
    wallet.setBalance(tourist.id, 1000);
    const admin = makeAdmin();
    const prov = catalog.onboardProvider(admin, {
      userId: 'p_quick',
      tipo: 'alimentos_bebidas',
      nombre: "Mariscos Rulo's",
      descripción: 'Playa CICI',
      fotos: [],
      activo: true,
    });
    const svc = catalog.createService(admin, {
      providerId: prov.id,
      categoría: 'Restaurantes',
      título: 'Campechana',
      precioMXN: 300,
      fotos: [],
      activo: true,
      ratingFuegos: 5,
    });
    catalog.setCategoryStatus(admin, 'Restaurantes', 'activa');

    const result = executeQuickBooking({
      user: tourist,
      serviceId: svc.id,
      fecha: '2026-12-15',
      touristService,
    });

    expect(result.success).toBe(true);
    expect(result.ticket?.ticketCode).toMatch(/^HYPE-[A-Z0-9]{6}$/);
    expect(wallet.getBalance(tourist.id)).toBe(700);
    expect(wallet.getBalance('p_quick')).toBe(270); // 90%
    expect(wallet.getHypeRevenueBalance()).toBe(30); // 10%
  });

  it('NEVER shows or offers an Admin area in Explorer Feed', () => {
    const tree = FeedScreen({
      user: tourist,
      catalogManager: catalog,
      walletService: wallet,
      touristService,
      taxiService,
      feedCalendarService: calendarService,
    });

    const allText = collectText(tree).join(' ').toLowerCase();
    expect(allText).not.toContain('admin');
    expect(allText).not.toContain('hype control');
    expect(allText).not.toContain('panel de mando');
    expect(allText).not.toContain('onboarding');
  });
});
