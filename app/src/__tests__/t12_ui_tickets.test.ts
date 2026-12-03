import React from 'react';
import { initializeFirebase } from '../firebase/config';
import { CatalogManager } from '../catalog/CatalogManager';
import { WalletService } from '../wallet/WalletService';
import { TouristService } from '../tourist/TouristService';
import { ClubService } from '../club/ClubService';
import { HypeControlService } from '../control/hypeControlService';
import { User } from '../types/user';
import { getOddLogs } from '../observability/oddLogger';
import {
  TicketsScreen,
  buildTicketsViewModel,
  executeCascadePackageCancellation,
  executeWaiterCall,
  executeVerifiedReviewSubmission,
  getTicketsV6DesignTokens,
} from '../ui/screens/TicketsScreen';

jest.mock('react-native', () => {
  const ReactActual = require('react');
  const mk = (name: string) =>
    ({ children, ...props }: any) =>
      ReactActual.createElement(name, props, children);

  return {
    Platform: { OS: 'web' },
    StyleSheet: {
      create: (styles: Record<string, any>) => styles,
    },
    View: mk('View'),
    Text: mk('Text'),
    ScrollView: mk('ScrollView'),
    TouchableOpacity: mk('TouchableOpacity'),
    TextInput: mk('TextInput'),
    Modal: mk('Modal'),
  };
});

function collectElements(node: any, out: any[] = []): any[] {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, out);
    return out;
  }
  if (node.type) {
    out.push(node);
    if (typeof node.type === 'function') {
      try {
        const rendered = node.type(node.props || {});
        collectElements(rendered, out);
      } catch {
        // Ignore components that require full React runtime if any
      }
    }
  }
  if (node.props && node.props.children) {
    collectElements(node.props.children, out);
  }
  return out;
}

function collectText(node: any): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  if (typeof node === 'object') {
    if (typeof node.type === 'function') {
      try {
        return collectText(node.type(node.props || {}));
      } catch {
        return '';
      }
    }
    if (node.props && node.props.children !== undefined) {
      return collectText(node.props.children);
    }
  }
  return '';
}

describe('T-12 UI: TicketsScreen (TDD)', () => {
  let catalog: CatalogManager;
  let walletService: WalletService;
  let touristService: TouristService;
  let clubService: ClubService;
  let controlService: HypeControlService;

  const tourist: User = {
    id: 'usr_turista_tickets_1',
    nombre: 'Sofía Turista',
    email: 'sofia@hype.mx',
    telefono: '7441000001',
    rol: 'turista',
    tema: 'oscuro',
    bank: { clabeLast4: '1111', titular: 'Sofía Turista' },
  };

  const otherTourist: User = {
    id: 'usr_turista_other',
    nombre: 'Carlos Otro',
    email: 'carlos@hype.mx',
    telefono: '7441000002',
    rol: 'turista',
    tema: 'oscuro',
    bank: { clabeLast4: '2222', titular: 'Carlos Otro' },
  };

  const adminUser: User = {
    id: 'usr_admin_hype',
    nombre: 'Admin Hype',
    email: 'admin@hype.mx',
    telefono: '7441000000',
    rol: 'admin_hype',
    tema: 'oscuro',
    bank: { clabeLast4: '0000', titular: 'Admin Hype' },
  };

  const allyUser: User = {
    id: 'usr_ally_rulos',
    nombre: "Mariscos Rulo's",
    email: 'rulos@hype.mx',
    telefono: '7441000003',
    rol: 'alimentos_bebidas',
    tema: 'oscuro',
    bank: { clabeLast4: '3333', titular: "Mariscos Rulo's" },
  };

  const conciergeUser: User = {
    id: 'usr_pedro_concierge',
    nombre: 'Pedro Concierge',
    email: 'pedro@hype.mx',
    telefono: '7441000004',
    rol: 'admin_hype',
    tema: 'oscuro',
    bank: { clabeLast4: '4444', titular: 'Pedro Concierge' },
  };

  const staffUser: User = {
    id: 'usr_staff_rulos',
    nombre: 'Staff Puerta Rulos',
    email: 'staff@rulos.mx',
    telefono: '7441000005',
    rol: 'staff_club',
    tema: 'oscuro',
    bank: { clabeLast4: '5555', titular: 'Staff Puerta Rulos' },
  };

  let serviceId: string;

  beforeEach(() => {
    jest.spyOn(React, 'useState').mockImplementation(((init: any) => [
      typeof init === 'function' ? init() : init,
      jest.fn(),
    ]) as any);
    jest.spyOn(React, 'useMemo').mockImplementation((fn: any) => fn());
    jest.spyOn(React, 'useContext').mockImplementation(((ctx: any) => ctx._currentValue) as any);
    initializeFirebase({ mode: 'mock' });
    catalog = new CatalogManager();
    walletService = new WalletService();
    touristService = new TouristService(catalog, walletService);
    clubService = new ClubService(catalog, walletService);
    controlService = new HypeControlService(walletService, catalog);

    const provider = catalog.onboardProvider(adminUser, {
      userId: allyUser.id,
      tipo: 'alimentos_bebidas',
      nombre: "Mariscos Rulo's",
      descripción: 'Mariscos frescos en playa Acapulco',
      fotos: [],
      activo: true,
    });

    const service = catalog.createService(allyUser, {
      providerId: provider.id,
      título: 'Mesa VIP + Ceviche de Pez Vela',
      categoría: 'Restaurantes',
      precioMXN: 500,
      horario: '14:00',
      cupo: 10,
      fotos: [],
      activo: true,
    });
    serviceId = service.id;

    walletService.setBalance(tourist.id, 5000);
    walletService.setBalance(otherTourist.id, 5000);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('lists ONLY real user bookings/tickets from TouristService / HypeControlService (no invented mock tickets)', () => {
    // Initially empty -> no invented mock tickets
    const emptyVm = buildTicketsViewModel({
      user: tourist,
      touristService,
      directBookings: [],
      packageBookings: [],
    });
    expect(emptyVm.items).toHaveLength(0);

    // Create real booking & pay for tourist, plus one for another tourist
    const b1 = touristService.createBooking(tourist, serviceId, '2026-12-20');
    const paid1 = touristService.payBookingWithWallet(tourist, b1.id);

    const bOther = touristService.createBooking(otherTourist, serviceId, '2026-12-21');
    touristService.payBookingWithWallet(otherTourist, bOther.id);

    const vm = buildTicketsViewModel({
      user: tourist,
      touristService,
      directBookings: [],
      packageBookings: [],
    });

    expect(vm.items).toHaveLength(1);
    expect(vm.items[0].ticketCode).toBe(paid1.ticket.ticketCode);
    expect(vm.items[0].title).toBe('Mesa VIP + Ceviche de Pez Vela');
    expect(vm.items[0].amountMxn).toBe(500);
  });

  it('shows digital folio and QR reservation code for paid tickets', () => {
    const b1 = touristService.createBooking(tourist, serviceId, '2026-12-20');
    const paid1 = touristService.payBookingWithWallet(tourist, b1.id);

    const vm = buildTicketsViewModel({
      user: tourist,
      touristService,
    });

    expect(vm.items[0].digitalFolio).toContain(paid1.booking.id);
    expect(vm.items[0].qrPayload).toBe(`hype://ticket/${paid1.ticket.ticketCode}`);

    const tree = React.createElement(TicketsScreen, {
      user: tourist,
      touristService,
      clubService,
      controlService,
    });
    const text = collectText(tree);
    expect(text).toContain(paid1.ticket.ticketCode);
    expect(text).toContain(paid1.booking.id);
    expect(text).toContain('Recibo digital');
  });

  it('supports cascade cancellation for packages with 100% refund to Wallet', () => {
    const pkg = controlService.assembleXperiencePackage(conciergeUser, {
      title: 'Fin de Semana Acapulco VIP',
      days: 2,
      items: [
        {
          day: 1,
          allyId: allyUser.id,
          serviceLabel: "Comida en Mariscos Rulo's",
          fecha: '2026-12-22',
          hora: '15:00',
          personas: 2,
          meetingPoint: 'Playa acceso CICI',
          netPriceMxn: 1000,
        },
        {
          day: 2,
          allyId: 'usr_ally_yate',
          serviceLabel: 'Paseo en Yate Bahía',
          fecha: '2026-12-23',
          hora: '11:00',
          personas: 2,
          meetingPoint: 'Club de Yates',
          netPriceMxn: 1000,
        },
      ],
    });

    const booked = controlService.bookXperiencePackage(tourist, pkg.id, 'wallet');
    expect(walletService.getBalance(tourist.id)).toBe(3000);

    const vmBefore = buildTicketsViewModel({
      user: tourist,
      touristService,
      packageBookings: [{ ...booked, title: pkg.title }],
    });
    expect(vmBefore.items[0].canCancelCascade).toBe(true);

    const cancelRes = executeCascadePackageCancellation({
      controlService,
      actorUser: tourist,
      packageBookingId: booked.packageBooking.id,
    });

    expect(cancelRes.refundedAmountMxn).toBe(2000);
    expect(cancelRes.packageBooking.estado).toBe('cancelada');
    expect(cancelRes.subBookings.every((sb) => sb.estado === 'cancelada')).toBe(true);
    expect(walletService.getBalance(tourist.id)).toBe(5000);
  });

  it('enables waiter call action ONLY on accepted venue reservations and logs ODD event', () => {
    const acceptedBooking = controlService.registerDirectBooking({
      explorerId: tourist.id,
      allyId: allyUser.id,
      serviceName: "Mesa Playa Mariscos Rulo's",
      fecha: '2026-12-20',
      hora: '16:00',
      personas: 4,
      netPriceMxn: 800,
      estado: 'aceptada',
    });

    const pendingBooking = controlService.registerDirectBooking({
      explorerId: tourist.id,
      allyId: allyUser.id,
      serviceName: 'Reserva Pendiente',
      fecha: '2026-12-21',
      hora: '17:00',
      personas: 2,
      netPriceMxn: 400,
      estado: 'pendiente',
    });

    const vm = buildTicketsViewModel({
      user: tourist,
      touristService,
      directBookings: [acceptedBooking, pendingBooking],
    });

    const acceptedItem = vm.items.find((i) => i.bookingId === acceptedBooking.id)!;
    const pendingItem = vm.items.find((i) => i.bookingId === pendingBooking.id)!;

    expect(acceptedItem.canCallWaiter).toBe(true);
    expect(pendingItem.canCallWaiter).toBe(false);

    const waiterResult = executeWaiterCall({
      user: tourist,
      bookingId: acceptedBooking.id,
      allyId: allyUser.id,
      mesa: 'Mesa 4',
    });

    expect(waiterResult.notified).toBe(true);
    expect(waiterResult.message).toContain('Mesero');

    const logs = getOddLogs();
    expect(logs.some((l) => l.event === 'venue.waiter_called' && l.payload.bookingId === acceptedBooking.id)).toBe(true);
  });

  it('blocks review submission before completion and allows it after QR scan', () => {
    controlService.createStaffSubAccount(allyUser, staffUser.id, 'puerta');

    const direct = controlService.registerDirectBooking({
      explorerId: tourist.id,
      allyId: allyUser.id,
      serviceName: "Cena en Mariscos Rulo's",
      fecha: '2026-12-20',
      hora: '19:00',
      personas: 2,
      netPriceMxn: 950,
      estado: 'aceptada',
      qrScanned: false,
    });

    const vmBefore = buildTicketsViewModel({
      user: tourist,
      touristService,
      directBookings: [direct],
    });
    expect(vmBefore.items[0].canReview).toBe(false);

    expect(() =>
      executeVerifiedReviewSubmission({
        controlService,
        bookingId: direct.id,
        author: tourist,
        rating: 5,
        comment: 'Intentando antes de escanear QR',
      })
    ).toThrow(/completadas|QR/i);

    // Staff scans QR -> marks qrScanned = true and estado = 'completada'
    const scanRes = controlService.scanTicketByStaff(staffUser, direct.ticketCode!);
    expect(scanRes.valid).toBe(true);

    const vmAfter = buildTicketsViewModel({
      user: tourist,
      touristService,
      directBookings: [scanRes.booking],
    });
    expect(vmAfter.items[0].canReview).toBe(true);

    const review = executeVerifiedReviewSubmission({
      controlService,
      bookingId: direct.id,
      author: tourist,
      rating: 5,
      comment: 'Excelente servicio y ceviche frente al mar',
    });
    expect(review.rating).toBe(5);
    expect(review.bookingId).toBe(direct.id);
  });

  it('applies Design v6 tokens (#0B0B0E, #8E8E93 dark / #6E6E73 light, #d4af37 gold, Montserrat, Liquid Glass)', () => {
    const darkTokens = getTicketsV6DesignTokens('dark');
    expect(darkTokens.background).toBe('#0B0B0E');
    expect(darkTokens.accent).toBe('#8E8E93');
    expect(darkTokens.gold).toBe('#d4af37');
    expect(darkTokens.fontFamily).toBe('Montserrat');
    expect(darkTokens.backdropFilter).toBe('blur(16px)');

    const lightTokens = getTicketsV6DesignTokens('light');
    expect(lightTokens.accent).toBe('#6E6E73');
    expect(lightTokens.gold).toBe('#d4af37');
    expect(lightTokens.fontFamily).toBe('Montserrat');

    const b1 = touristService.createBooking(tourist, serviceId, '2026-12-20');
    touristService.payBookingWithWallet(tourist, b1.id);

    const tree = React.createElement(TicketsScreen, {
      user: tourist,
      touristService,
      clubService,
      controlService,
    });
    const elements = collectElements(tree);
    const serialized = JSON.stringify(elements);
    expect(serialized).toContain('#0B0B0E');
    expect(serialized).toContain('#d4af37');
    expect(serialized).toContain('Montserrat');
    expect(serialized).toContain('blur(16px)');
  });
});
