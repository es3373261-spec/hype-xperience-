import fs from 'fs';
import path from 'path';

jest.mock('react-native', () => {
  const React = require('react');
  const mockComponent = (name: string) =>
    React.forwardRef((props: any, ref: any) => React.createElement(name, { ...props, ref }, props.children));

  return {
    Platform: { OS: 'web', select: (obj: any) => obj.web ?? obj.default },
    StyleSheet: {
      create: <T extends Record<string, any>>(styles: T): T => styles,
    },
    View: mockComponent('View'),
    Text: mockComponent('Text'),
    TextInput: mockComponent('TextInput'),
    ScrollView: mockComponent('ScrollView'),
    TouchableOpacity: mockComponent('TouchableOpacity'),
    Modal: mockComponent('Modal'),
    Linking: {
      openURL: jest.fn().mockResolvedValue(true),
    },
  };
});

import { TaxiService } from '../taxi/TaxiService';
import { WalletService } from '../wallet/WalletService';
import { initializeFirebase } from '../firebase/config';
import { clearOddLogs } from '../observability/oddLogger';
import { User } from '../types/user';
import { TripLocation } from '../types/taxi';
import { themeTokens, themeTokensV5, typographyTokens } from '../theme/tokens';
import { LIQUID_GLASS_THEMES } from '../theme/liquidGlass';
import {
  TaxiScreen,
  TAXI_UI_TOKENS,
  TAXI_TARIFF_PARAMS,
  DRIVER_BAG_PAUSE_THRESHOLD_MXN,
  calculateTaxiFareQuote,
  canRequestTier,
  selectNearestDriverWithCrossRule,
  deductCashCommissionFromBag,
  submitTripRating,
  sendPrivateTripChatMessage,
  canViewPrivateTripChat,
  buildTripWhatsAppHandoff,
  DriverCandidate,
  DriverBagState,
  DualRatingState,
  TripChatMessage,
} from '../ui/screens/TaxiScreen';

describe('T-12 UI Taxi: TaxiScreen, cotizador, ciclo de vida, bolsa, chat, calificación y tokens v6', () => {
  let walletService: WalletService;
  let taxiService: TaxiService;

  const touristUser: User = {
    id: 'u-tourist-1',
    nombre: 'Carlos Turista',
    email: 'carlos@hype.com',
    telefono: '+527449876543',
    rol: 'turista',
    tema: 'oscuro',
    bank: { clabeLast4: '1122', titular: 'Carlos Turista' },
  };

  const driverUser: User = {
    id: 'driver-mario-torres',
    nombre: 'Mario Torres',
    email: 'mario@taxi.com',
    telefono: '+527441112233',
    rol: 'transportacion',
    tema: 'oscuro',
    bank: { clabeLast4: '3344', titular: 'Mario Torres' },
  };

  const adminUser: User = {
    id: 'admin-hype-1',
    nombre: 'Admin Hype',
    email: 'admin@hype.com',
    telefono: '+527440000000',
    rol: 'admin_hype',
    tema: 'oscuro',
    bank: { clabeLast4: '0000', titular: 'Admin Hype' },
  };

  const origen: TripLocation = {
    direccion: 'Playa CICI Acapulco, Costa Azul',
    lat: 16.84911,
    lng: -99.85405,
    nombre: 'Acceso CICI',
  };

  const destino: TripLocation = {
    direccion: 'Av. Costera Miguel Alemán 120',
    lat: 16.8582,
    lng: -99.8631,
    nombre: 'Costera',
  };

  beforeEach(() => {
    initializeFirebase({ useMocks: true });
    clearOddLogs();
    walletService = new WalletService();
    taxiService = new TaxiService(walletService);
    walletService.setBalance(touristUser.id, 1000);
  });

  describe('1. Cotizador de tarifa, tiers (Go / Confort / by Pro), regla cruzada y puerta Concierge', () => {
    it('calcula Costera Go (6.5 km / 14 min) en $140 MXN y Colosio Confort (9 km / 18 min) en $225 MXN', () => {
      const goQuote = calculateTaxiFareQuote({
        distanceKm: 6.5,
        durationMin: 14,
        tier: 'Go',
      });
      expect(goQuote.baseMXN).toBe(35);
      expect(goQuote.multiplier).toBe(1.0);
      expect(goQuote.totalMXN).toBe(140);

      const confortQuote = calculateTaxiFareQuote({
        distanceKm: 9,
        durationMin: 18,
        tier: 'Confort',
      });
      expect(confortQuote.multiplier).toBe(1.25);
      expect(confortQuote.totalMXN).toBe(225);
    });

    it('aplica el piso mínimo de $95 MXN en trayectos cortos', () => {
      const shortQuote = calculateTaxiFareQuote({
        distanceKm: 1.5,
        durationMin: 4,
        tier: 'Go',
      });
      expect(shortQuote.minApplied).toBe(true);
      expect(shortQuote.totalMXN).toBe(TAXI_TARIFF_PARAMS.minFareMXN);
      expect(shortQuote.totalMXN).toBe(95);
    });

    it('bloquea Hype by Pro sin permiso Concierge y lo permite con permiso Concierge', () => {
      const denied = canRequestTier('by Pro', false);
      expect(denied.allowed).toBe(false);
      expect(denied.reason).toMatch(/Concierge/i);

      expect(() =>
        calculateTaxiFareQuote({
          distanceKm: 8,
          durationMin: 15,
          tier: 'by Pro',
          hasConciergePermission: false,
        })
      ).toThrow(/Concierge/i);

      const allowedQuote = calculateTaxiFareQuote({
        distanceKm: 8,
        durationMin: 15,
        tier: 'by Pro',
        hasConciergePermission: true,
      });
      expect(allowedQuote.multiplier).toBe(1.5);
      expect(allowedQuote.totalMXN).toBeGreaterThan(0);
    });

    it('aplica la regla cruzada cuando el taxi amarillo vacío está más cerca que el azul', () => {
      const candidates: DriverCandidate[] = [
        { id: 'd-azul', nombre: 'Mario Azul', tipo: 'azul', distanceKm: 2.4, enLinea: true, vacio: true },
        { id: 'd-amarillo', nombre: 'Luis Amarillo', tipo: 'amarillo', distanceKm: 0.7, enLinea: true, vacio: true },
      ];

      const selection = selectNearestDriverWithCrossRule(candidates, 'Go');
      expect(selection.crossRuleTriggered).toBe(true);
      expect(selection.driver?.id).toBe('d-amarillo');
      expect(selection.tripLabel).toBe('colectivo');
    });
  });

  describe('2. Ciclo de vida conectado a TaxiService y enlace WhatsApp', () => {
    it('ejecuta requestTrip -> acceptTrip -> updateDriverLocation -> completeTrip y genera enlace WhatsApp', () => {
      const quote = calculateTaxiFareQuote({ distanceKm: 6.5, durationMin: 14, tier: 'Go' });
      const requested = taxiService.requestTrip(touristUser, {
        origen,
        destino,
        precioMXN: quote.totalMXN,
      });
      expect(requested.estado).toBe('solicitado');
      expect(requested.precio).toBe(140);

      const accepted = taxiService.acceptTrip(driverUser, requested.id);
      expect(accepted.estado).toBe('aceptado');
      expect(accepted.whatsappThread).toContain('https://wa.me/');

      const touristHandoff = buildTripWhatsAppHandoff(taxiService, {
        trip: accepted,
        actorUser: touristUser,
      });
      expect(touristHandoff).toBe(accepted.whatsappThread);

      const driverHandoff = buildTripWhatsAppHandoff(taxiService, {
        trip: accepted,
        actorUser: driverUser,
      });
      expect(driverHandoff).toContain('https://wa.me/527449876543');

      const enCamino = taxiService.updateDriverLocation(driverUser, accepted.id, {
        lat: 16.852,
        lng: -99.858,
      });
      expect(enCamino.estado).toBe('en_camino');

      const completed = taxiService.completeTrip(driverUser, accepted.id);
      expect(completed.estado).toBe('completado');
    });
  });

  describe('3. Bolsa del conductor, descuento 5% efectivo, calificación dual y chat privado', () => {
    it('descuenta 5% en efectivo de la bolsa ($250 -> $239) y pausa En línea por debajo de -$30 MXN', () => {
      const initialBag: DriverBagState = {
        balanceMXN: 250,
        commissionRate: 0.05,
        onlineEnabled: true,
        lastDeductionMXN: 0,
      };
      const afterCashTrip = deductCashCommissionFromBag(initialBag, 210);
      expect(afterCashTrip.lastDeductionMXN).toBe(10.5);
      expect(afterCashTrip.balanceMXN).toBe(239);
      expect(afterCashTrip.onlineEnabled).toBe(true);

      const lowBag: DriverBagState = {
        balanceMXN: -25,
        commissionRate: 0.05,
        onlineEnabled: true,
        lastDeductionMXN: 0,
      };
      const pausedBag = deductCashCommissionFromBag(lowBag, 200);
      expect(pausedBag.balanceMXN).toBeLessThan(DRIVER_BAG_PAUSE_THRESHOLD_MXN);
      expect(pausedBag.onlineEnabled).toBe(false);
    });

    it('soporta doble evaluación (1.0-5.0 estrellas) entre turista y conductor', () => {
      let rating: DualRatingState = { tripId: 'trip_1' };
      rating = submitTripRating(rating, 'turista', 5.0, 'Excelente bocho');
      rating = submitTripRating(rating, 'transportacion', 4.5, 'Pasajero puntual');

      expect(rating.touristToDriverStars).toBe(5.0);
      expect(rating.driverToTouristStars).toBe(4.5);
      expect(() => submitTripRating(rating, 'turista', 5.5)).toThrow();
    });

    it('mantiene privacidad total en el chat del viaje (solo turista y conductor, no admin/Hype)', () => {
      const trip = taxiService.requestTrip(touristUser, { origen, destino, precioMXN: 140 });
      const accepted = taxiService.acceptTrip(driverUser, trip.id);

      expect(canViewPrivateTripChat(accepted, touristUser.id)).toBe(true);
      expect(canViewPrivateTripChat(accepted, driverUser.id)).toBe(true);
      expect(canViewPrivateTripChat(accepted, adminUser.id)).toBe(false);

      let messages: TripChatMessage[] = [];
      messages = sendPrivateTripChatMessage(messages, {
        trip: accepted,
        senderId: touristUser.id,
        senderRole: 'turista',
        text: 'Estoy frente al acceso CICI',
      });
      messages = sendPrivateTripChatMessage(messages, {
        trip: accepted,
        senderId: driverUser.id,
        senderRole: 'transportacion',
        text: 'Llego en 3 minutos',
      });
      expect(messages).toHaveLength(2);

      expect(() =>
        sendPrivateTripChatMessage(messages, {
          trip: accepted,
          senderId: adminUser.id,
          senderRole: 'turista',
          text: 'Intento de lectura/envío externo',
        })
      ).toThrow(/privad/i);
    });
  });

  describe('4. Tokens Design System v6 y anotaciones PENDIENTE DE PEDRO (spec §15)', () => {
    it('usa los tokens v6 (#0B0B0E, #8E8E93 dark / #6E6E73 light, #d4af37 oro, Montserrat, Liquid Glass)', () => {
      expect(TaxiScreen).toBeDefined();
      expect(TAXI_UI_TOKENS.backgroundDark.toLowerCase()).toBe('#0b0b0e');
      expect(themeTokens.colors.background.toLowerCase()).toBe('#0b0b0e');
      expect(TAXI_UI_TOKENS.accentDark.toUpperCase()).toBe('#8E8E93');
      expect(themeTokensV5.dark.accent.toUpperCase()).toBe('#8E8E93');
      expect(TAXI_UI_TOKENS.accentLight.toUpperCase()).toBe('#6E6E73');
      expect(themeTokensV5.light.accent.toUpperCase()).toBe('#6E6E73');
      expect(TAXI_UI_TOKENS.goldColor.toLowerCase()).toBe('#d4af37');
      expect(TAXI_UI_TOKENS.fontFamily).toBe('Montserrat');
      expect(typographyTokens.appFontFamily).toBe('Montserrat');
      expect(TAXI_UI_TOKENS.liquidGlass).toBe(true);
      expect(LIQUID_GLASS_THEMES.dark.backdropFilter).toBe('blur(16px)');
    });

    it('anota las decisiones pendientes de Pedro (spec §15) en TaxiScreen.tsx', () => {
      const screenPath = path.resolve(__dirname, '../ui/screens/TaxiScreen.tsx');
      const source = fs.readFileSync(screenPath, 'utf8');
      const matches = source.match(/\/\/ PENDIENTE DE PEDRO \(spec §15\):/g) || [];
      expect(matches.length).toBeGreaterThanOrEqual(4);
      expect(source).toMatch(/PENDIENTE DE PEDRO \(spec §15\):.*tarifa mínima/i);
      expect(source).toMatch(/PENDIENTE DE PEDRO \(spec §15\):.*etiqueta/i);
      expect(source).toMatch(/PENDIENTE DE PEDRO \(spec §15\):.*bolsa/i);
      expect(source).toMatch(/PENDIENTE DE PEDRO \(spec §15\):.*privacidad del chat/i);
    });
  });
});
