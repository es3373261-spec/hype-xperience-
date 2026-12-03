import { HypeControlService } from '../control/hypeControlService';
import { RBAC } from '../auth/rbac';
import { WalletService } from '../wallet/WalletService';
import { CatalogManager } from '../catalog/CatalogManager';
import { User } from '../types/user';
import { initializeFirebase } from '../firebase/config';
import { clearOddLogs, emitOddLog, getOddLogs } from '../observability/oddLogger';

describe('T-11: Hype Control — panel de mando, Armar Xperience, sub-reservas + cascada, guías, alergias y pre-pedido (spec Borrador v6 §5/F6, §11, §12 T13–T20, §13, §14)', () => {
  let walletService: WalletService;
  let catalog: CatalogManager;
  let controlService: HypeControlService;

  const adminPedro: User = {
    id: 'uid_one_xperience',
    nombre: 'One Xperience (Pedro)',
    email: 'es3373261@gmail.com',
    telefono: '+527440000001',
    rol: 'admin_hype',
    tema: 'oscuro',
    bank: { clabeLast4: '0001', titular: 'One Xperience' },
  };

  const explorerSofia: User = {
    id: 'uid_sofia_mty',
    nombre: 'Sofía',
    email: 'sofia@ejemplo.com',
    telefono: '+528112345678',
    rol: 'turista',
    tema: 'oscuro',
    bank: { clabeLast4: '4321', titular: 'Sofía' },
  };

  const allyRulos: User = {
    id: 'uid_ally_rulos',
    nombre: "Mariscos Rulo's",
    email: 'rulos@acapulco.com',
    telefono: '+527441112233',
    rol: 'alimentos_bebidas',
    tema: 'oscuro',
    bank: { clabeLast4: '4567', titular: 'Mariscos Rulos SA de CV' },
  };

  const allyLucia: User = {
    id: 'uid_ally_lucia',
    nombre: 'Lucía Depto Costera',
    email: 'lucia@costera.com',
    telefono: '+527442223344',
    rol: 'alojamiento',
    tema: 'oscuro',
    bank: { clabeLast4: '8901', titular: 'Lucía Alojamiento' },
  };

  const allyDiego: User = {
    id: 'uid_ally_diego',
    nombre: 'Diego Yates Bahía',
    email: 'diego@bahia.com',
    telefono: '+527443334455',
    rol: 'xperience',
    tema: 'oscuro',
    bank: { clabeLast4: '2345', titular: 'Diego Tours' },
  };

  const driverMario: User = {
    id: 'uid_driver_mario',
    nombre: 'Mario Torres',
    email: 'mario@taxi.com',
    telefono: '+527445556677',
    rol: 'transportacion',
    tema: 'oscuro',
    bank: { clabeLast4: '6789', titular: 'Mario Torres' },
  };

  const staffPuertaRulos: User = {
    id: 'uid_staff_rulos_1',
    nombre: 'Carlos Puerta Rulos',
    email: 'carlos.staff@rulos.com',
    telefono: '+527449990001',
    rol: 'staff_club',
    tema: 'oscuro',
    bank: { clabeLast4: '0000', titular: 'Carlos Staff' },
  };

  const staffMuelleDiego: User = {
    id: 'uid_staff_diego_1',
    nombre: 'Luis Muelle Diego',
    email: 'luis.staff@bahia.com',
    telefono: '+527449990002',
    rol: 'staff_club',
    tema: 'oscuro',
    bank: { clabeLast4: '0000', titular: 'Luis Staff' },
  };

  beforeEach(() => {
    initializeFirebase({ useMocks: true });
    clearOddLogs();
    walletService = new WalletService();
    catalog = new CatalogManager();
    catalog.seedPilotProviders({
      rulosUserId: allyRulos.id,
      oneByProUserId: adminPedro.id,
    });
    controlService = new HypeControlService(walletService, catalog);
  });

  describe('T13 — Dispersión híbrida: spei_manual vs stripe_connect (spec §7.C.3, §12 T13, §13)', () => {
    it('1. T13 SPEI manual: dado un aliado con spei_manual y CLABE (últimos 4), acumula su saldo pendiente para el corte SPEI y ejecuta el corte programado', () => {
      controlService.configureAllyPayout(allyRulos.id, {
        payoutMethod: 'spei_manual',
        clabeLast4: '4567',
        beneficiaryName: 'Mariscos Rulos SA de CV',
      });

      const acc1 = controlService.recordAllyNetEarning(allyRulos.id, 1250, 'booking_101');
      const acc2 = controlService.recordAllyNetEarning(allyRulos.id, 3000, 'booking_102');

      expect(acc1.dispersedImmediately).toBe(false);
      expect(acc2.pendingPayoutBalanceMxn).toBe(4250);
      expect(getOddLogs('ally.payout_pending').length).toBeGreaterThanOrEqual(2);

      const batch = controlService.executeSpeiBatchCutoff(adminPedro, allyRulos.id);
      expect(batch.disbursedMxn).toBe(4250);
      expect(batch.pendingPayoutBalanceMxn).toBe(0);
      expect(batch.clabeLast4).toBe('4567');
    });

    it('2. T13 Stripe Connect: dado un aliado con stripe_connect, dispersa automáticamente tras validar QR o cerrar cuenta', () => {
      controlService.configureAllyPayout(allyDiego.id, {
        payoutMethod: 'stripe_connect',
        stripeConnectAccountId: 'acct_connect_diego_01',
      });

      const payout = controlService.triggerPostServicePayout(allyDiego.id, 2086, {
        trigger: 'qr_validated',
        referenceId: 'booking_201',
      });

      expect(payout.dispersedImmediately).toBe(true);
      expect(payout.dispersedAmountMxn).toBe(2086);
      expect(payout.pendingPayoutBalanceMxn).toBe(0);
      expect(payout.payoutMethod).toBe('stripe_connect');
    });
  });

  describe('T14 — Reseñas verificadas: solo completadas, estrellas 1.0–5.0, doble evaluación y réplica (spec §6 F10, §11, §12 T14)', () => {
    it('3. T14 Rechazo antes de completar: dada una reserva solo aceptada/pagada sin QR escaneado, la reseña se rechaza y emite review.rejected_not_completed', () => {
      const booking = controlService.registerDirectBooking({
        id: 'res_pending_qr',
        explorerId: explorerSofia.id,
        allyId: allyRulos.id,
        serviceName: 'Mesa Palapa frente al mar',
        fecha: '2026-12-05',
        hora: '14:00',
        personas: 2,
        netPriceMxn: 500,
        estado: 'pagada',
        qrScanned: false,
      });

      expect(() => {
        controlService.submitVerifiedReview({
          bookingId: booking.id,
          authorId: explorerSofia.id,
          authorName: explorerSofia.nombre,
          authorCity: 'Monterrey',
          rating: 5,
          comment: 'Intentando calificar antes de ir',
        });
      }).toThrow(/completad|escanead/i);

      expect(getOddLogs('review.rejected_not_completed')).toHaveLength(1);
    });

    it('4. T14 Reserva completada (QR escaneado): acepta reseña 1.0–5.0 estrellas, comentario y fotos, y permite réplica pública del aliado', () => {
      const booking = controlService.registerDirectBooking({
        id: 'res_completed_qr',
        explorerId: explorerSofia.id,
        allyId: allyRulos.id,
        serviceName: 'Ceviche y mesa',
        fecha: '2026-12-05',
        hora: '14:00',
        personas: 2,
        netPriceMxn: 500,
        estado: 'completada',
        qrScanned: true,
      });

      const review = controlService.submitVerifiedReview({
        bookingId: booking.id,
        authorId: explorerSofia.id,
        authorName: 'Sofía',
        authorCity: 'Monterrey',
        rating: 5,
        comment: 'La vista es tal cual las fotos y el ceviche impecable.',
        photos: ['https://storage.googleapis.com/hype/rev_1.jpg'],
      });

      expect(review.rating).toBe(5);
      expect(review.allyReply).toBeNull();
      expect(getOddLogs('review.created')).toHaveLength(1);

      const replied = controlService.replyToReview(
        allyRulos,
        review.id,
        '¡Gracias Sofía! Te esperamos pronto en acceso CICI.'
      );
      expect(replied.allyReply).toBe('¡Gracias Sofía! Te esperamos pronto en acceso CICI.');
      expect(getOddLogs('review.reply_posted')).toHaveLength(1);
    });

    it('5. T14 Doble evaluación en transporte: dado un viaje completado, explorador y conductor pueden calificarse entre sí', () => {
      controlService.registerCompletedTrip({
        tripId: 'trip_costera_01',
        explorerId: explorerSofia.id,
        driverId: driverMario.id,
        fareMxn: 140,
      });

      const explorerToDriver = controlService.submitTransportDualReview({
        tripId: 'trip_costera_01',
        fromUserId: explorerSofia.id,
        toUserId: driverMario.id,
        kind: 'transporte_conductor',
        rating: 4.8,
        comment: 'Unidad limpia y A/C al 100%.',
      });

      const driverToExplorer = controlService.submitTransportDualReview({
        tripId: 'trip_costera_01',
        fromUserId: driverMario.id,
        toUserId: explorerSofia.id,
        kind: 'transporte_pasajero',
        rating: 5.0,
        comment: 'Pasajera puntual y amable.',
      });

      expect(explorerToDriver.kind).toBe('transporte_conductor');
      expect(driverToExplorer.kind).toBe('transporte_pasajero');
      expect(getOddLogs('review.created')).toHaveLength(2);
    });
  });

  describe('T15 — Staff solo QR y aislamiento por aliado (spec §3, §6 F11, §12 T15)', () => {
    it('6. T15 Staff de otro aliado: rechaza escaneo de ticket de un aliado distinto y emite staff.scan_rejected_wrong_ally', () => {
      controlService.createStaffSubAccount(allyRulos, staffPuertaRulos.id, 'puerta');
      controlService.createStaffSubAccount(allyDiego, staffMuelleDiego.id, 'muelle');

      const bookingRulos = controlService.registerDirectBooking({
        id: 'res_rulos_qr',
        explorerId: explorerSofia.id,
        allyId: allyRulos.id,
        serviceName: 'Mesa Rulos',
        fecha: '2026-12-06',
        hora: '15:00',
        personas: 4,
        netPriceMxn: 1000,
        estado: 'pagada',
        ticketCode: 'HYPE-RUL777',
      });

      expect(() => {
        controlService.scanTicketByStaff(staffMuelleDiego, bookingRulos.ticketCode!);
      }).toThrow(/otro aliado|no pertenece/i);

      expect(getOddLogs('staff.scan_rejected_wrong_ally')).toHaveLength(1);
    });

    it('7. T15 Staff del propio aliado y RBAC: completa el ticket al escanearlo y bloquea acceso a finanzas y edición', () => {
      controlService.createStaffSubAccount(allyRulos, staffPuertaRulos.id, 'puerta');

      const bookingRulos = controlService.registerDirectBooking({
        id: 'res_rulos_own_qr',
        explorerId: explorerSofia.id,
        allyId: allyRulos.id,
        serviceName: 'Mesa Rulos',
        fecha: '2026-12-06',
        hora: '15:00',
        personas: 4,
        netPriceMxn: 1000,
        estado: 'pagada',
        ticketCode: 'HYPE-RUL888',
      });

      const scanResult = controlService.scanTicketByStaff(
        staffPuertaRulos,
        bookingRulos.ticketCode!
      );
      expect(scanResult.valid).toBe(true);
      expect(scanResult.booking.estado).toBe('completada');
      expect(scanResult.booking.qrScanned).toBe(true);

      expect(RBAC.canPerformAction(staffPuertaRulos, 'view_finances')).toBe(false);
      expect(RBAC.canPerformAction(staffPuertaRulos, 'view_payments')).toBe(false);
      expect(RBAC.canPerformAction(staffPuertaRulos, 'view_menu')).toBe(false);
      expect(RBAC.canPerformAction(staffPuertaRulos, 'create_staff')).toBe(false);
      expect(() => {
        controlService.getAllyFinancesForUser(staffPuertaRulos, allyRulos.id);
      }).toThrow(/no autorizado|finanzas/i);
    });
  });

  describe('T16 — Aura calificación eficiente y borrador 15% (spec §6 F5, §10, §12 T16)', () => {
    it('8. T16 Petición abierta: Aura hace máximo 2–3 preguntas breves en un solo mensaje (fechas/duración, personas, alergias)', () => {
      const qualification = controlService.qualifyOpenAuraPrompt(
        explorerSofia,
        'Hola Aura, quiero armar algo increíble para nuestro aniversario en Acapulco con cena y paseo'
      );

      expect(qualification.estado_cotizacion).toBe('recopilando_datos');
      expect(qualification.questionsAskedCount).toBeGreaterThanOrEqual(2);
      expect(qualification.questionsAskedCount).toBeLessThanOrEqual(3);
      expect(qualification.singleMessage).not.toContain('\n\n\n');
      expect(qualification.topicsCovered).toEqual(
        expect.arrayContaining(['fechas_duracion', 'personas', 'alergias'])
      );
      expect(getOddLogs('aura.qualified')).toHaveLength(1);
    });

    it('9. T16 Borrador de Aura: suma precios netos reales, calcula exactamente el 15% adicional de gestión Concierge y marca "sujeto a verificación del Concierge"', () => {
      const draft = controlService.createAuraDraft(explorerSofia, {
        occasion: 'Aniversario',
        days: 3,
        guests: 2,
        allergiesAndNotes: 'Alergia a nueces',
        items: [
          { day: 1, allyId: allyLucia.id, serviceName: 'Depto Costera', netPriceMxn: 4350 },
          { day: 2, allyId: allyDiego.id, serviceName: 'Paseo en Yate Bahía', netPriceMxn: 2086 },
          { day: 2, allyId: allyRulos.id, serviceName: 'Cena en la playa', netPriceMxn: 500 },
        ],
      });

      expect(draft.estado_cotizacion).toBe('borrador_listo');
      expect(draft.resumen_financiero.subtotal_aliados).toBe(6936);
      expect(draft.resumen_financiero.comision_concierge_15_pct).toBe(1040);
      expect(draft.resumen_financiero.total_cliente_mxn).toBe(7976);
      expect(draft.verificationNotice).toContain('sujeto a verificación del Concierge');
      expect(getOddLogs('aura.draft_created')).toHaveLength(1);
    });
  });

  describe('T17 — Pipeline Aura → Concierge y visto bueno de Pedro (spec §6 F5, §9, §12 T17)', () => {
    it('10. T17 Bandeja y revisión: un borrador confirmado entra como draft_from_aura, pasa a under_review y al aprobarse libera el link de pago consolidado (approved_payment_sent)', () => {
      const draft = controlService.createAuraDraft(explorerSofia, {
        occasion: 'Aniversario',
        days: 3,
        guests: 2,
        allergiesAndNotes: 'Alergia a nueces',
        items: [
          { day: 1, allyId: allyLucia.id, serviceName: 'Depto Costera', netPriceMxn: 4350 },
          { day: 2, allyId: allyDiego.id, serviceName: 'Paseo en Yate Bahía', netPriceMxn: 2086 },
          { day: 2, allyId: allyRulos.id, serviceName: 'Cena en la playa', netPriceMxn: 500 },
        ],
      });

      const req = controlService.submitAuraDraftToConcierge(explorerSofia, draft);
      expect(req.status).toBe('draft_from_aura');
      expect(getOddLogs('concierge.request_received')).toHaveLength(1);

      const reviewing = controlService.takeConciergeRequestForReview(adminPedro, req.id);
      expect(reviewing.status).toBe('under_review');
      expect(getOddLogs('concierge.request_reviewed')).toHaveLength(1);

      const approved = controlService.approveConciergeRequestAndSendPaymentLink(
        adminPedro,
        req.id
      );
      expect(approved.status).toBe('approved_payment_sent');
      expect(approved.paymentLinkCode).toMatch(/^HYPE-PAY-[A-Z0-9]{6}$/);
      expect(getOddLogs('concierge.request_approved')).toHaveLength(1);
      expect(getOddLogs('concierge.payment_link_sent')).toHaveLength(1);
    });

    it('11. T17 Pago consolidado: al pagar el link, el estado pasa a paid, cada aliado recibe su precio neto íntegro, Hype recibe el 15% y se crea una reserva aceptada por servicio', async () => {
      await walletService.rechargeWithStripe(explorerSofia, 10000);

      const draft = controlService.createAuraDraft(explorerSofia, {
        occasion: 'Aniversario',
        days: 3,
        guests: 2,
        allergiesAndNotes: 'Sin alergias',
        items: [
          { day: 1, allyId: allyLucia.id, serviceName: 'Depto Costera', netPriceMxn: 4350 },
          { day: 2, allyId: allyDiego.id, serviceName: 'Paseo en Yate Bahía', netPriceMxn: 2086 },
          { day: 2, allyId: allyRulos.id, serviceName: 'Cena en la playa', netPriceMxn: 500 },
        ],
      });

      const req = controlService.submitAuraDraftToConcierge(explorerSofia, draft);
      controlService.takeConciergeRequestForReview(adminPedro, req.id);
      const approved = controlService.approveConciergeRequestAndSendPaymentLink(
        adminPedro,
        req.id
      );

      const paidResult = controlService.payConsolidatedConciergeLink(
        explorerSofia,
        approved.paymentLinkCode!,
        'wallet'
      );

      expect(paidResult.request.status).toBe('paid');
      expect(paidResult.serviceBookings).toHaveLength(3);
      expect(paidResult.serviceBookings.every((b) => b.estado === 'aceptada')).toBe(true);
      expect(walletService.getBalance(allyLucia.id)).toBe(4350);
      expect(walletService.getBalance(allyDiego.id)).toBe(2086);
      expect(walletService.getBalance(allyRulos.id)).toBe(500);
      expect(walletService.getHypeRevenueBalance()).toBe(1040);
      expect(getOddLogs('concierge.request_paid')).toHaveLength(1);
    });
  });

  describe('T18 — Armar Xperience, sub-reservas directas, aislamiento y cancelación en cascada (spec §5/F6, §12 T18)', () => {
    it('12. T18 Sub-reservas directas y privacidad: al reservar y pagar un paquete Xperience, cada aliado recibe su sub-reserva directa sin esperar confirmación y no ve el precio total ni a los otros negocios', async () => {
      await walletService.rechargeWithStripe(explorerSofia, 5000);

      const pkg = controlService.assembleXperiencePackage(adminPedro, {
        title: 'Escapada Bahía & Sabores',
        days: 2,
        items: [
          {
            day: 1,
            allyId: allyLucia.id,
            serviceLabel: 'Estancia Depto Costera',
            fecha: '2026-12-10',
            hora: '15:00',
            personas: 2,
            meetingPoint: 'Lobby Torre Costera',
            netPriceMxn: 1450,
          },
          {
            day: 2,
            allyId: allyDiego.id,
            serviceLabel: 'Tour Bahía La Roqueta',
            fecha: '2026-12-11',
            hora: '11:00',
            personas: 2,
            meetingPoint: 'Muelle Parque de la Reina',
            netPriceMxn: 742,
          },
        ],
      });

      expect(pkg.totalPriceMxn).toBe(2192);
      expect(getOddLogs('experience.created')).toHaveLength(1);
      expect(getOddLogs('experience.published')).toHaveLength(1);

      const bookingResult = controlService.bookXperiencePackage(
        explorerSofia,
        pkg.id,
        'wallet'
      );

      expect(bookingResult.subBookings).toHaveLength(2);
      expect(bookingResult.subBookings.every((sb) => sb.estado === 'directa')).toBe(true);
      expect(getOddLogs('subbooking.created')).toHaveLength(2);

      const luciaView = controlService.getAllySubBookingsView(allyLucia, pkg.id);
      expect(luciaView).toHaveLength(1);
      expect(luciaView[0].partnerId).toBe(allyLucia.id);
      expect((luciaView[0] as unknown as Record<string, unknown>).packageTotalPriceMxn).toBeUndefined();
      expect((luciaView[0] as unknown as Record<string, unknown>).otherPartners).toBeUndefined();
    });

    it('13. T18 Cancelación en cascada: al cancelar un paquete antes de ser aceptado, todas sus sub-reservas pasan a cancelada y se reembolsa el 100% al Wallet del explorador', async () => {
      await walletService.rechargeWithStripe(explorerSofia, 3000);

      const pkg = controlService.assembleXperiencePackage(adminPedro, {
        title: 'Paquete Sol y Mar',
        days: 1,
        items: [
          {
            day: 1,
            allyId: allyLucia.id,
            serviceLabel: 'Day Pass Villa',
            fecha: '2026-12-12',
            hora: '10:00',
            personas: 2,
            meetingPoint: 'Recepción Villa',
            netPriceMxn: 1450,
          },
          {
            day: 1,
            allyId: allyDiego.id,
            serviceLabel: 'Sunset Yacht',
            fecha: '2026-12-12',
            hora: '16:30',
            personas: 2,
            meetingPoint: 'Muelle Principal',
            netPriceMxn: 742,
          },
        ],
      });

      const booked = controlService.bookXperiencePackage(explorerSofia, pkg.id, 'wallet');
      expect(walletService.getBalance(explorerSofia.id)).toBe(808); // 3000 - 2192

      const cancelled = controlService.cancelXperiencePackageCascade(
        explorerSofia,
        booked.packageBooking.id
      );

      expect(cancelled.packageBooking.estado).toBe('cancelada');
      expect(cancelled.subBookings.every((sb) => sb.estado === 'cancelada')).toBe(true);
      expect(cancelled.refundedAmountMxn).toBe(2192);
      expect(walletService.getBalance(explorerSofia.id)).toBe(3000);
      expect(getOddLogs('booking.cancelled_cascade')).toHaveLength(1);
      expect(getOddLogs('subbooking.cancelled_cascade')).toHaveLength(2);
    });

    it('14. Guías de turistas: Concierge asigna guía a un paquete y el guía ve solo sus tours asignados con clientes, horario y punto de encuentro, sin precios ni finanzas', () => {
      const guideUser: User = {
        id: 'uid_guide_ana',
        nombre: 'Ana Guía Acapulco',
        email: 'ana.guia@hype.com',
        telefono: '+527447778899',
        rol: 'xperience',
        tema: 'oscuro',
        bank: { clabeLast4: '1122', titular: 'Ana Guía' },
      };

      const guide = controlService.registerTourGuide(adminPedro, {
        userId: guideUser.id,
        nombre: guideUser.nombre,
        telefono: guideUser.telefono,
      });

      const pkg = controlService.assembleXperiencePackage(adminPedro, {
        title: 'Tour Histórico & Quebrada',
        days: 1,
        items: [
          {
            day: 1,
            allyId: allyDiego.id,
            serviceLabel: 'Recorrido Fuerte y Quebrada',
            fecha: '2026-12-15',
            hora: '17:00',
            personas: 4,
            meetingPoint: 'Parque de la Reina',
            netPriceMxn: 1400,
          },
        ],
      });

      controlService.assignGuideToPackage(adminPedro, guide.id, pkg.id, {
        clientNames: ['Sofía', 'Carlos'],
        horario: '17:00',
        meetingPoint: 'Parque de la Reina',
      });

      expect(getOddLogs('guide.assigned')).toHaveLength(1);

      const guideTours = controlService.getGuideAssignedToursView(guideUser.id);
      expect(guideTours).toHaveLength(1);
      expect(guideTours[0].meetingPoint).toBe('Parque de la Reina');
      expect(guideTours[0].clientNames).toEqual(['Sofía', 'Carlos']);
      expect((guideTours[0] as unknown as Record<string, unknown>).totalPriceMxn).toBeUndefined();
      expect((guideTours[0] as unknown as Record<string, unknown>).finances).toBeUndefined();
    });
  });

  describe('T19 — Guardia de auto-reserva (spec §6 F6.8, §12 T19, §13)', () => {
    it('15. T19 Auto-reserva de anuncio propio: dado un aliado que intenta reservar su propio anuncio, se rechaza con error claro y emite booking.self_booking_blocked', () => {
      expect(() => {
        controlService.createListingBooking({
          explorerId: allyRulos.id,
          hostId: allyRulos.id,
          listingId: 'listing_rulos_palapa',
          isVenue: true,
          allergiesSelection: 'Sin alergias',
          fecha: '2026-12-18',
          hora: '14:00',
          personas: 2,
          priceMxn: 500,
        });
      }).toThrow(/propio anuncio|auto-reserva/i);

      expect(getOddLogs('booking.self_booking_blocked')).toHaveLength(1);
    });

    it('16. T19 Auto-reserva de paquete propio: dado un aliado incluido en un paquete Xperience que intenta reservar ese paquete, se rechaza con error claro', () => {
      const pkg = controlService.assembleXperiencePackage(adminPedro, {
        title: 'Paquete con Rulos y Diego',
        days: 1,
        items: [
          {
            day: 1,
            allyId: allyRulos.id,
            serviceLabel: 'Comida en Rulos',
            fecha: '2026-12-19',
            hora: '14:00',
            personas: 2,
            meetingPoint: 'Acceso CICI',
            netPriceMxn: 500,
          },
          {
            day: 1,
            allyId: allyDiego.id,
            serviceLabel: 'Paseo en Lancha',
            fecha: '2026-12-19',
            hora: '16:30',
            personas: 2,
            meetingPoint: 'Muelle',
            netPriceMxn: 700,
          },
        ],
      });

      expect(() => {
        controlService.bookXperiencePackage(allyRulos, pkg.id, 'wallet');
      }).toThrow(/propio paquete|auto-reserva/i);

      expect(getOddLogs('booking.self_booking_blocked')).toHaveLength(1);
    });
  });

  describe('T20 — Alergias obligatorias y pre-pedido en restaurante (spec §6 F7, §12 T20, §13)', () => {
    it('17. T20 Reserva en venue sin selector de alergias: se rechaza exigiendo seleccionar alergias o "Sin alergias"', () => {
      expect(() => {
        controlService.createListingBooking({
          explorerId: explorerSofia.id,
          hostId: allyRulos.id,
          listingId: 'listing_rulos_mesa',
          isVenue: true,
          allergiesSelection: '',
          fecha: '2026-12-20',
          hora: '15:00',
          personas: 2,
          priceMxn: 500,
        });
      }).toThrow(/alergia/i);
    });

    it('18. T20 Reserva en venue con alergias o "Sin alergias": continúa, envía la alerta de alergias directo a cocina y emite allergy.flagged', () => {
      const bookingWithAllergy = controlService.createListingBooking({
        explorerId: explorerSofia.id,
        hostId: allyRulos.id,
        listingId: 'listing_rulos_mesa',
        isVenue: true,
        allergiesSelection: 'mariscos, nueces',
        fecha: '2026-12-20',
        hora: '15:00',
        personas: 2,
        priceMxn: 500,
      });

      expect(bookingWithAllergy.allergies).toEqual(['mariscos', 'nueces']);
      expect(bookingWithAllergy.kitchenAllergyAlertSent).toBe(true);
      expect(getOddLogs('allergy.flagged')).toHaveLength(1);
    });

    it('19. F7 Pre-pedido de comida con reserva de mesa: el explorador pre-ordena platillos al reservar, el restaurante lo prepara antes de que llegue y al llegar solo confirma', async () => {
      await walletService.rechargeWithStripe(explorerSofia, 2000);

      const booking = controlService.createListingBooking({
        explorerId: explorerSofia.id,
        hostId: allyRulos.id,
        listingId: 'listing_rulos_mesa',
        isVenue: true,
        allergiesSelection: 'gluten',
        fecha: '2026-12-21',
        hora: '14:30',
        personas: 2,
        priceMxn: 0,
      });

      const preorder = controlService.createRestaurantPreOrder(explorerSofia, {
        bookingId: booking.id,
        allyId: allyRulos.id,
        items: [
          { dishId: 'item_01', name: 'Ceviche de pez vela', qty: 2, unitPriceMxn: 250 },
        ],
      });

      expect(preorder.totalMxn).toBe(500);
      expect(preorder.allergies).toEqual(['gluten']);
      expect(preorder.status).toBe('preparando');
      expect(getOddLogs('preorder.created')).toHaveLength(1);

      const ready = controlService.markPreOrderReadyForArrival(allyRulos, preorder.id);
      expect(ready.status).toBe('listo_para_llegada');
      expect(getOddLogs('preorder.ready')).toHaveLength(1);

      const confirmed = controlService.confirmPreOrderOnArrival(explorerSofia, preorder.id);
      expect(confirmed.status).toBe('entregado_en_mesa');
    });
  });

  describe('Panel de mando Hype Control y observabilidad §13 (métricas, alertas y visto bueno Concierge)', () => {
    it('20. Gatekeeper Concierge (visto bueno de Pedro): toda acción que comprometa reserva, precio o disponibilidad queda pendiente de verificación hasta que Pedro la aprueba o rechaza', () => {
      const pendingAction = controlService.proposeConciergeAction({
        proposedBy: 'aura_engine',
        actionType: 'compromiso_disponibilidad_precio',
        detail: 'Bloquear 2 yates y 1 villa para grupo de 12 personas',
      });

      expect(pendingAction.status).toBe('pendiente_de_verificacion');
      expect(getOddLogs('concierge.pending_verification')).toHaveLength(1);

      const approved = controlService.resolveConciergeAction(
        adminPedro,
        pendingAction.id,
        'aprobado'
      );
      expect(approved.status).toBe('aprobado');
      expect(approved.approvedBy).toBe(adminPedro.id);
      expect(getOddLogs('concierge.action_approved')).toHaveLength(1);
    });

    it('21. Panel de mando §13: calcula métricas de conversión Aura→Concierge y tiempo medio de aprobación, y dispara alertas de bolsa de conductor < -$30 y anuncio sin disponibilidad', () => {
      const draft = controlService.createAuraDraft(explorerSofia, {
        occasion: 'Vacaciones',
        days: 2,
        guests: 2,
        allergiesAndNotes: 'Sin alergias',
        items: [
          { day: 1, allyId: allyLucia.id, serviceName: 'Depto', netPriceMxn: 2900 },
        ],
      });
      const req = controlService.submitAuraDraftToConcierge(explorerSofia, draft);
      controlService.takeConciergeRequestForReview(adminPedro, req.id);
      const approved = controlService.approveConciergeRequestAndSendPaymentLink(
        adminPedro,
        req.id
      );
      walletService.setBalance(explorerSofia.id, 5000);
      controlService.payConsolidatedConciergeLink(
        explorerSofia,
        approved.paymentLinkCode!,
        'wallet'
      );

      // Simular bolsa de conductor por debajo de -$30 y bloqueo de publicación sin disponibilidad
      emitOddLog('driver.online_paused', {
        driverId: driverMario.id,
        balanceMxn: -35,
      });
      emitOddLog('listing.publish_blocked', {
        listingId: 'listing_incomplete_01',
        reason: 'missing_calendar_availability',
      });

      const dashboard = controlService.getControlCenterSnapshot(adminPedro);
      expect(dashboard.metrics.auraDraftsCreated).toBe(1);
      expect(dashboard.metrics.auraDraftsConvertedToPaid).toBe(1);
      expect(dashboard.metrics.conciergeConversionRate).toBe(1);
      expect(dashboard.metrics.averageApprovalSeconds).toBeGreaterThanOrEqual(0);
      expect(dashboard.alerts.driverPoolBelowMinus30).toBe(true);
      expect(dashboard.alerts.listingPublishedWithoutAvailabilityBlocked).toBe(true);
    });
  });
});
