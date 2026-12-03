import { ClubService } from '../club/ClubService';
import { CatalogManager, MARISCOS_RULOS_MENU_ITEMS } from '../catalog/CatalogManager';
import { WalletService } from '../wallet/WalletService';
import { HypeControlService } from '../control/hypeControlService';
import { initializeFirebase } from '../firebase/config';
import { clearOddLogs } from '../observability/oddLogger';
import { clearGlobalTicketStore } from '../types/booking';
import { User, UserAccount } from '../types/user';
import {
  ALLY_VENUE_DESIGN_TOKENS,
  AllyVenueScreen,
  MAX_DISH_MEDIA_BYTES,
  closeTableTicket,
  getVenueCopy,
  isStaffOnlyView,
  loadRealVenueMenu,
  parseTableQrContext,
  scanStaffQrScoped,
  splitTableBill,
  submitVenueBookingWithAllergy,
  validateDishMediaSize,
} from '../ui/screens/AllyVenueScreen';

jest.mock('react-native', () => ({
  Platform: { OS: 'web' },
  StyleSheet: {
    create: <T extends Record<string, any>>(styles: T): T => styles,
  },
  ScrollView: 'ScrollView',
  View: 'View',
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  Modal: 'Modal',
}));

describe('T-12 UI: AllyVenueScreen (Carta Digital, Cocina, Mesas/Turnos, Escáner Staff)', () => {
  let catalog: CatalogManager;
  let walletService: WalletService;
  let clubService: ClubService;
  let hypeControlService: HypeControlService;
  let clubProviderId: string;

  const adminUser: User = {
    id: 'admin-pedro',
    nombre: 'Pedro Admin',
    email: 'pedro@hype.com',
    telefono: '7440000001',
    rol: 'admin_hype',
    tema: 'oscuro',
    bank: { clabeLast4: '0000', titular: 'Pedro Admin' },
  };

  const venueOwner: User = {
    id: 'u-rulos-owner',
    nombre: "Dueño Mariscos Rulo's",
    email: 'rulos@hype.com',
    telefono: '7441110000',
    rol: 'alimentos_bebidas',
    tema: 'oscuro',
    bank: { clabeLast4: '4321', titular: "Mariscos Rulo's SA" },
  };

  const otherAllyOwner: User = {
    id: 'u-other-ally',
    nombre: 'Otro Aliado',
    email: 'otro@hype.com',
    telefono: '7449990000',
    rol: 'alimentos_bebidas',
    tema: 'oscuro',
    bank: { clabeLast4: '9999', titular: 'Otro Aliado' },
  };

  const staffUser: User = {
    id: 'u-staff-rulos',
    nombre: 'Staff Puerta Rulos',
    email: 'staff@rulos.com',
    telefono: '7442220000',
    rol: 'staff_club',
    tema: 'oscuro',
    bank: { clabeLast4: '1111', titular: 'Staff Rulos' },
  };

  const explorerUser: User = {
    id: 'u-explorer-1',
    nombre: 'Ana Exploradora',
    email: 'ana@hype.com',
    telefono: '7443330000',
    rol: 'turista',
    tema: 'oscuro',
    bank: { clabeLast4: '2222', titular: 'Ana Exploradora' },
  };

  const venueOwnerAccount: UserAccount = {
    uid: venueOwner.id,
    display_name: venueOwner.nombre,
    email: venueOwner.email,
    phone: venueOwner.telefono,
    terms_accepted: true,
    account_status: 'active',
    roles: ['ally'],
    mode: 'aliado',
    concierge_access: false,
    allergies: [],
    theme: 'dark',
    wallet: {
      balance_mxn: 0,
      currency: 'MXN',
      is_closed_loop: true,
      updated_at: new Date().toISOString(),
    },
  } as UserAccount;

  const staffAccount: UserAccount = {
    ...venueOwnerAccount,
    uid: staffUser.id,
    display_name: staffUser.nombre,
    email: staffUser.email,
    roles: ['staff'],
    staff_ally_id: venueOwner.id,
  };

  beforeEach(() => {
    initializeFirebase({ useMocks: true });
    clearOddLogs();
    clearGlobalTicketStore();

    catalog = new CatalogManager();
    walletService = new WalletService();
    clubService = new ClubService(catalog, walletService);
    hypeControlService = new HypeControlService(walletService, catalog);

    const provider = catalog.onboardProvider(adminUser, {
      userId: venueOwner.id,
      tipo: 'alimentos_bebidas',
      nombre: "Mariscos Rulo's",
      descripción: 'Restaurante frente al mar en Acapulco',
      fotos: ['assets/rulos.jpg'],
      activo: true,
    });
    clubProviderId = provider.id;
  });

  describe('1. Design v6 Tokens & Liquid Glass', () => {
    it('enforces #0B0B0E background, #8E8E93 dark / #6E6E73 light, #d4af37 gold, Montserrat & blur(16px)', () => {
      expect(AllyVenueScreen).toBeDefined();
      expect(ALLY_VENUE_DESIGN_TOKENS.backgroundDark).toBe('#0B0B0E');
      expect(ALLY_VENUE_DESIGN_TOKENS.accentDark).toBe('#8E8E93');
      expect(ALLY_VENUE_DESIGN_TOKENS.accentLight).toBe('#6E6E73');
      expect(ALLY_VENUE_DESIGN_TOKENS.goldPriceAndStars).toBe('#d4af37');
      expect(ALLY_VENUE_DESIGN_TOKENS.fontFamily).toBe('Montserrat');
      expect(ALLY_VENUE_DESIGN_TOKENS.liquidGlassBlur).toBe('blur(16px)');
    });
  });

  describe('2. Carta digital: alergias obligatorias, media <= 8 MB, ES/EN y contexto QR mesa', () => {
    it('loads real menu items from ClubService and CatalogManager without inventing mock menus', async () => {
      // Empty when neither ClubService nor CatalogManager has items
      const emptyMenu = loadRealVenueMenu({
        clubId: clubProviderId,
        clubService,
        catalogManager: catalog,
        allyName: "Mariscos Rulo's",
      });
      expect(emptyMenu).toEqual([]);

      // Real drink added via ClubService appears in menu
      clubService.addDrinkToMenu(venueOwner, clubProviderId, {
        id: 'drk_real_1',
        clubId: clubProviderId,
        nombre: 'Ceviche de pez vela',
        categoria: 'otros',
        precioMXN: 250,
        foto: 'assets/ceviche.jpg',
        disponible: true,
      });

      const clubMenu = loadRealVenueMenu({
        clubId: clubProviderId,
        clubService,
      });
      expect(clubMenu).toHaveLength(1);
      expect(clubMenu[0].name).toBe('Ceviche de pez vela');
      expect(clubMenu[0].price_mxn).toBe(250);

      // Seeded CatalogManager venue menu loads real MARISCOS_RULOS_MENU_ITEMS
      await catalog.seedPilotProviders({
        rulosUserId: venueOwner.id,
        oneByProUserId: 'u_onebypro_seed',
      });
      const seededMenu = loadRealVenueMenu({
        clubService,
        catalogManager: catalog,
        allyName: "Mariscos Rulo's",
      });
      expect(seededMenu.length).toBe(MARISCOS_RULOS_MENU_ITEMS.length);
      expect(seededMenu[0].name).toBe(MARISCOS_RULOS_MENU_ITEMS[0].name);
    });

    it('enforces mandatory allergy selector via HypeControlService.createListingBooking', () => {
      expect(() =>
        submitVenueBookingWithAllergy(hypeControlService, {
          explorerId: explorerUser.id,
          hostId: venueOwner.id,
          listingId: 'lst_rulos_1',
          allergiesSelection: '',
          fecha: '2026-12-15',
          hora: '14:00',
          personas: 4,
          priceMxn: 1000,
        })
      ).toThrow(/alergias/i);

      const booking = submitVenueBookingWithAllergy(hypeControlService, {
        explorerId: explorerUser.id,
        hostId: venueOwner.id,
        listingId: 'lst_rulos_1',
        allergiesSelection: 'Mariscos, Nueces',
        fecha: '2026-12-15',
        hora: '14:00',
        personas: 4,
        priceMxn: 1000,
      });
      expect(booking.allergies).toEqual(['Mariscos', 'Nueces']);
      expect(booking.kitchenAllergyAlertSent).toBe(true);
    });

    it('enforces 8 MB limit on dish photo/video uploads', () => {
      expect(MAX_DISH_MEDIA_BYTES).toBe(8 * 1024 * 1024);

      const validPhoto = validateDishMediaSize({
        uri: 'file:///platillo.jpg',
        type: 'photo',
        sizeBytes: 2 * 1024 * 1024,
      });
      expect(validPhoto.valid).toBe(true);

      const exactLimitVideo = validateDishMediaSize({
        uri: 'file:///platillo.mp4',
        type: 'video',
        sizeBytes: 8 * 1024 * 1024,
      });
      expect(exactLimitVideo.valid).toBe(true);

      const oversizedVideo = validateDishMediaSize({
        uri: 'file:///platillo_4k.mp4',
        type: 'video',
        sizeBytes: 8 * 1024 * 1024 + 1,
      });
      expect(oversizedVideo.valid).toBe(false);
      expect(oversizedVideo.error).toMatch(/8\s*MB/i);
    });

    it('supports ES/EN language toggle and QR table context ("Estás en la mesa X")', () => {
      const mesa = parseTableQrContext('hype://table/Mesa-7');
      expect(mesa).toBe('Mesa-7');

      const esCopy = getVenueCopy('es');
      expect(esCopy.digitalMenu).toBe('Carta digital');
      expect(esCopy.kitchen).toBe('Cocina');
      expect(esCopy.tablesAndTurns).toBe('Mesas y turnos');
      expect(esCopy.tableContext(mesa!)).toBe('Estás en la mesa Mesa-7');

      const enCopy = getVenueCopy('en');
      expect(enCopy.digitalMenu).toBe('Digital Menu');
      expect(enCopy.kitchen).toBe('Kitchen');
      expect(enCopy.tablesAndTurns).toBe('Tables & Turns');
      expect(enCopy.tableContext(mesa!)).toBe('You are at table Mesa-7');
    });
  });

  describe('3. Cocina (pre-orders & allergies) + Mesas (bill split & ticket close) + Staff QR Scanner', () => {
    it('tracks pre-orders with allergy flags in Kitchen through HypeControlService', () => {
      walletService.setBalance(explorerUser.id, 5000);

      const booking = submitVenueBookingWithAllergy(hypeControlService, {
        explorerId: explorerUser.id,
        hostId: venueOwner.id,
        listingId: 'lst_rulos_1',
        allergiesSelection: 'Gluten',
        fecha: '2026-12-15',
        hora: '15:00',
        personas: 2,
        priceMxn: 500,
      });

      const preOrder = hypeControlService.createRestaurantPreOrder(explorerUser, {
        bookingId: booking.id,
        allyId: venueOwner.id,
        items: [{ dishId: 'rulos_01', name: 'Ceviche de pez vela', qty: 2, unitPriceMxn: 250 }],
      });

      expect(preOrder.allergies).toEqual(['Gluten']);
      expect(preOrder.status).toBe('preparando');

      const readyOrder = hypeControlService.markPreOrderReadyForArrival(venueOwner, preOrder.id);
      expect(readyOrder.status).toBe('listo_para_llegada');
    });

    it('splits table bill cleanly and closes ticket via ClubService + HypeControlService', () => {
      const split = splitTableBill(1250, 4);
      expect(split.totalMxn).toBe(1250);
      expect(split.diners).toBe(4);
      expect(split.perPersonMxn).toBe(312.5);

      walletService.setBalance(explorerUser.id, 3000);
      clubService.addDrinkToMenu(venueOwner, clubProviderId, {
        id: 'drk_camaron',
        clubId: clubProviderId,
        nombre: 'Aguachile',
        categoria: 'otros',
        precioMXN: 400,
        foto: 'assets/aguachile.jpg',
        disponible: true,
      });

      const order = clubService.createTableOrder(explorerUser, {
        bookingId: 'bk_table_4',
        clubId: clubProviderId,
        mesa: 'Mesa 4',
        items: [{ drinkId: 'drk_camaron', cantidad: 2 }],
      });

      hypeControlService.configureAllyPayout(venueOwner.id, {
        payoutMethod: 'spei_manual',
        clabeLast4: '4321',
        beneficiaryName: venueOwner.nombre,
      });

      const closed = closeTableTicket({
        clubService,
        hypeControlService,
        actorUser: venueOwner,
        clubId: clubProviderId,
        allyId: venueOwner.id,
        orderId: order.id,
        totalMxn: order.totalMXN,
        referenceId: order.id,
      });

      expect(closed.order?.estado).toBe('entregado');
      expect(closed.payout.pendingPayoutBalanceMxn).toBe(800);
    });

    it('scopes Staff QR scanner strictly to own ally and hides non-scanner views for staff', () => {
      expect(isStaffOnlyView(staffAccount, staffUser)).toBe(true);
      expect(isStaffOnlyView(venueOwnerAccount, venueOwner)).toBe(false);

      hypeControlService.createStaffSubAccount(venueOwner, staffUser.id, 'puerta');

      const ownBooking = hypeControlService.registerDirectBooking({
        explorerId: explorerUser.id,
        allyId: venueOwner.id,
        serviceName: "Mesa Mariscos Rulo's",
        fecha: '2026-12-15',
        hora: '14:00',
        personas: 2,
        netPriceMxn: 600,
        estado: 'pagada',
        ticketCode: 'HYPE-OWN01',
      });

      const otherBooking = hypeControlService.registerDirectBooking({
        explorerId: explorerUser.id,
        allyId: otherAllyOwner.id,
        serviceName: 'Otro Restaurante',
        fecha: '2026-12-15',
        hora: '16:00',
        personas: 2,
        netPriceMxn: 600,
        estado: 'pagada',
        ticketCode: 'HYPE-OTHR1',
      });

      // Rejects ticket belonging to another ally
      expect(() =>
        scanStaffQrScoped({
          hypeControlService,
          staffUser,
          ticketCode: `hype://ticket/${otherBooking.ticketCode}`,
        })
      ).toThrow(/otro aliado/i);

      // Accepts ticket belonging to own ally
      const scanRes = scanStaffQrScoped({
        hypeControlService,
        staffUser,
        ticketCode: `hype://ticket/${ownBooking.ticketCode}`,
      });
      expect(scanRes.valid).toBe(true);
      expect(scanRes.booking.estado).toBe('completada');
    });
  });
});
