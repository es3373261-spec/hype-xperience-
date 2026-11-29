import { CatalogManager } from '../catalog/CatalogManager';
import { WalletService } from '../wallet/WalletService';
import { RBAC } from '../auth/rbac';
import { User } from '../types/user';
import {
  Booking,
  BookingState,
  ConciergeActionGate,
  ConciergeRequest,
  ConciergeRequestItem,
  PaymentMethodKind,
  RestaurantPreOrder,
  RestaurantPreOrderItem,
  SubBooking,
  TourGuide,
  TourGuideAssignment,
  VerifiedReview,
} from '../types/booking';
import { emitOddLog, getOddLogs } from '../observability/oddLogger';
import { getFirebaseInstance } from '../firebase/config';

export type PayoutMethod = 'spei_manual' | 'stripe_connect';

export interface AllyPayoutConfig {
  allyId: string;
  payoutMethod: PayoutMethod;
  clabeLast4?: string;
  beneficiaryName?: string;
  stripeConnectAccountId?: string;
  pendingPayoutBalanceMxn: number;
}

export interface AuraQualificationOutput {
  mensaje_conversacional: string;
  estado_cotizacion: 'recopilando_datos';
  questionsAskedCount: number;
  singleMessage: string;
  topicsCovered: Array<'fechas_duracion' | 'personas' | 'alergias'>;
}

export interface AuraDraftOutput {
  mensaje_conversacional: string;
  estado_cotizacion: 'borrador_listo';
  verificationNotice: string;
  datos_cliente: {
    ocasion: string;
    dias: number;
    personas: number;
    alergias_notas: string;
  };
  itineraryItems: ConciergeRequestItem[];
  resumen_financiero: {
    subtotal_aliados: number;
    comision_concierge_15_pct: number;
    total_cliente_mxn: number;
  };
}

export interface AssembledXperienceItem {
  day: number;
  allyId: string;
  serviceLabel: string;
  fecha: string;
  hora: string;
  personas: number;
  meetingPoint: string;
  netPriceMxn: number;
}

export interface AssembledXperiencePackage {
  id: string;
  title: string;
  days: number;
  items: AssembledXperienceItem[];
  totalPriceMxn: number;
  status: 'publicado';
  createdBy: string;
  createdAt: string;
}

export interface ControlCenterSnapshot {
  metrics: {
    auraDraftsCreated: number;
    auraDraftsConvertedToPaid: number;
    conciergeConversionRate: number;
    averageApprovalSeconds: number;
  };
  alerts: {
    driverPoolBelowMinus30: boolean;
    listingPublishedWithoutAvailabilityBlocked: boolean;
    conciergeInventingService: boolean;
    paymentChargedWithoutBooking: boolean;
    withdrawalExceedsBalance: boolean;
    facebookLoginDown: boolean;
  };
}

export class HypeControlService {
  private walletService: WalletService;
  private catalog?: CatalogManager;
  private payoutConfigs: Map<string, AllyPayoutConfig> = new Map();
  private directBookings: Map<string, Booking & { allyId: string; serviceName: string }> = new Map();
  private ticketToBookingId: Map<string, string> = new Map();
  private reviews: Map<string, VerifiedReview> = new Map();
  private completedTrips: Map<
    string,
    { tripId: string; explorerId: string; driverId: string; fareMxn: number }
  > = new Map();
  private staffAssignments: Map<string, { allyId: string; station: 'puerta' | 'muelle' | 'recepcion' }> =
    new Map();
  private conciergeRequests: Map<string, ConciergeRequest> = new Map();
  private paymentLinkToRequestId: Map<string, string> = new Map();
  private xperiencePackages: Map<string, AssembledXperiencePackage> = new Map();
  private packageBookings: Map<string, Booking> = new Map();
  private subBookingsByPackageBooking: Map<string, SubBooking[]> = new Map();
  private guides: Map<string, TourGuide> = new Map();
  private guidesByUserId: Map<string, string> = new Map();
  private preOrders: Map<string, RestaurantPreOrder> = new Map();
  private conciergeActions: Map<string, ConciergeActionGate> = new Map();
  private nextId = 1;

  constructor(walletService: WalletService, catalog?: CatalogManager) {
    this.walletService = walletService;
    this.catalog = catalog;
  }

  public getCatalog(): CatalogManager | undefined {
    return this.catalog;
  }

  // =========================================================================
  // T13 — Dispersión híbrida (spei_manual vs stripe_connect)
  // =========================================================================
  configureAllyPayout(
    allyId: string,
    config: {
      payoutMethod: PayoutMethod;
      clabeLast4?: string;
      beneficiaryName?: string;
      stripeConnectAccountId?: string;
    }
  ): AllyPayoutConfig {
    if (config.payoutMethod === 'spei_manual' && (!config.clabeLast4 || config.clabeLast4.length !== 4)) {
      throw new Error('SPEI manual requiere los últimos 4 dígitos de la CLABE (nunca la CLABE completa)');
    }
    if (config.payoutMethod === 'stripe_connect' && !config.stripeConnectAccountId) {
      throw new Error('Stripe Connect requiere stripeConnectAccountId');
    }

    const existing = this.payoutConfigs.get(allyId);
    const updated: AllyPayoutConfig = {
      allyId,
      payoutMethod: config.payoutMethod,
      clabeLast4: config.clabeLast4,
      beneficiaryName: config.beneficiaryName,
      stripeConnectAccountId: config.stripeConnectAccountId,
      pendingPayoutBalanceMxn: existing ? existing.pendingPayoutBalanceMxn : 0,
    };
    this.payoutConfigs.set(allyId, updated);
    return updated;
  }

  recordAllyNetEarning(
    allyId: string,
    netAmountMxn: number,
    referenceId: string
  ): {
    allyId: string;
    payoutMethod: PayoutMethod;
    dispersedImmediately: boolean;
    pendingPayoutBalanceMxn: number;
  } {
    const cfg = this.payoutConfigs.get(allyId) || {
      allyId,
      payoutMethod: 'spei_manual' as PayoutMethod,
      pendingPayoutBalanceMxn: 0,
    };

    cfg.pendingPayoutBalanceMxn += netAmountMxn;
    this.payoutConfigs.set(allyId, cfg);

    emitOddLog('ally.payout_pending', {
      allyId,
      netAmountMxn,
      pendingPayoutBalanceMxn: cfg.pendingPayoutBalanceMxn,
      referenceId,
      payoutMethod: cfg.payoutMethod,
    });

    return {
      allyId,
      payoutMethod: cfg.payoutMethod,
      dispersedImmediately: false,
      pendingPayoutBalanceMxn: cfg.pendingPayoutBalanceMxn,
    };
  }

  executeSpeiBatchCutoff(
    adminUser: User,
    allyId: string
  ): {
    allyId: string;
    disbursedMxn: number;
    pendingPayoutBalanceMxn: number;
    clabeLast4?: string;
  } {
    if (!RBAC.hasConciergeAccess(adminUser)) {
      throw new Error('No autorizado: solo Concierge / Super Admin puede ejecutar cortes SPEI');
    }
    const cfg = this.payoutConfigs.get(allyId);
    if (!cfg || cfg.payoutMethod !== 'spei_manual') {
      throw new Error('El aliado no está configurado para dispersión SPEI manual');
    }

    const disbursedMxn = cfg.pendingPayoutBalanceMxn;
    cfg.pendingPayoutBalanceMxn = 0;
    this.payoutConfigs.set(allyId, cfg);

    const currentBal = this.walletService.getBalance(allyId);
    this.walletService.setBalance(allyId, currentBal + disbursedMxn);

    return {
      allyId,
      disbursedMxn,
      pendingPayoutBalanceMxn: 0,
      clabeLast4: cfg.clabeLast4,
    };
  }

  triggerPostServicePayout(
    allyId: string,
    netAmountMxn: number,
    context: { trigger: 'qr_validated' | 'account_closed'; referenceId: string }
  ): {
    allyId: string;
    payoutMethod: PayoutMethod;
    dispersedImmediately: boolean;
    dispersedAmountMxn: number;
    pendingPayoutBalanceMxn: number;
  } {
    const cfg = this.payoutConfigs.get(allyId) || {
      allyId,
      payoutMethod: 'spei_manual' as PayoutMethod,
      pendingPayoutBalanceMxn: 0,
    };

    if (cfg.payoutMethod === 'stripe_connect') {
      const currentBal = this.walletService.getBalance(allyId);
      this.walletService.setBalance(allyId, currentBal + netAmountMxn);

      return {
        allyId,
        payoutMethod: 'stripe_connect',
        dispersedImmediately: true,
        dispersedAmountMxn: netAmountMxn,
        pendingPayoutBalanceMxn: cfg.pendingPayoutBalanceMxn,
      };
    }

    const acc = this.recordAllyNetEarning(allyId, netAmountMxn, context.referenceId);
    return {
      allyId,
      payoutMethod: 'spei_manual',
      dispersedImmediately: false,
      dispersedAmountMxn: 0,
      pendingPayoutBalanceMxn: acc.pendingPayoutBalanceMxn,
    };
  }

  // =========================================================================
  // T14 — Reseñas verificadas (1.0–5.0 estrellas, completadas, doble eval, réplica)
  // =========================================================================
  registerDirectBooking(params: {
    id?: string;
    explorerId: string;
    allyId: string;
    serviceName: string;
    fecha: string;
    hora: string;
    personas: number;
    netPriceMxn: number;
    estado: BookingState;
    qrScanned?: boolean;
    ticketCode?: string;
  }): Booking & { allyId: string; serviceName: string } {
    const id = params.id || `res_${Date.now()}_${this.nextId++}`;
    const ticketCode = params.ticketCode || `HYPE-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    const record: Booking & { allyId: string; serviceName: string } = {
      id,
      userId: params.explorerId,
      travelerId: params.explorerId,
      serviceId: params.serviceName,
      allyId: params.allyId,
      serviceName: params.serviceName,
      fecha: params.fecha,
      hora: params.hora,
      personas: params.personas,
      estado: params.estado,
      monto: params.netPriceMxn,
      qrScanned: Boolean(params.qrScanned),
      ticketCode,
    };

    this.directBookings.set(id, record);
    this.ticketToBookingId.set(ticketCode, id);
    return record;
  }

  submitVerifiedReview(params: {
    bookingId: string;
    authorId: string;
    authorName?: string;
    authorCity?: string;
    rating: number;
    comment: string;
    photos?: string[];
  }): VerifiedReview {
    const booking = this.directBookings.get(params.bookingId);
    if (!booking) {
      throw new Error('Reserva no encontrada');
    }

    if (booking.estado !== 'completada' && !booking.qrScanned) {
      emitOddLog('review.rejected_not_completed', {
        bookingId: booking.id,
        authorId: params.authorId,
        estado: booking.estado,
        qrScanned: booking.qrScanned,
      });
      throw new Error('Solo se pueden calificar reservas completadas con código QR escaneado');
    }

    if (params.rating < 1.0 || params.rating > 5.0) {
      throw new Error('La calificación debe estar entre 1.0 y 5.0 estrellas');
    }

    const review: VerifiedReview = {
      id: `rev_${Date.now()}_${this.nextId++}`,
      bookingId: booking.id,
      authorId: params.authorId,
      authorName: params.authorName,
      authorCity: params.authorCity,
      allyId: booking.allyId,
      kind: 'servicio',
      rating: params.rating,
      comment: params.comment,
      photos: params.photos || [],
      allyReply: null,
      createdAt: new Date().toISOString(),
    };

    this.reviews.set(review.id, review);
    emitOddLog('review.created', {
      reviewId: review.id,
      bookingId: booking.id,
      allyId: booking.allyId,
      rating: review.rating,
      kind: review.kind,
    });

    return review;
  }

  replyToReview(allyUser: User, reviewId: string, replyText: string): VerifiedReview {
    if (!RBAC.canPerformAction(allyUser, 'reply_verified_reviews')) {
      throw new Error('No autorizado para responder reseñas');
    }
    const review = this.reviews.get(reviewId);
    if (!review) {
      throw new Error('Reseña no encontrada');
    }
    if (allyUser.rol !== 'admin_hype' && review.allyId && review.allyId !== allyUser.id) {
      throw new Error('Solo el aliado dueño del servicio puede responder a esta reseña');
    }

    review.allyReply = replyText;
    this.reviews.set(reviewId, review);

    emitOddLog('review.reply_posted', {
      reviewId,
      allyId: allyUser.id,
      replyText,
    });

    return review;
  }

  registerCompletedTrip(params: {
    tripId: string;
    explorerId: string;
    driverId: string;
    fareMxn: number;
  }): void {
    this.completedTrips.set(params.tripId, params);
  }

  submitTransportDualReview(params: {
    tripId: string;
    fromUserId: string;
    toUserId: string;
    kind: 'transporte_conductor' | 'transporte_pasajero';
    rating: number;
    comment: string;
  }): VerifiedReview {
    const trip = this.completedTrips.get(params.tripId);
    if (!trip) {
      emitOddLog('review.rejected_not_completed', {
        tripId: params.tripId,
        authorId: params.fromUserId,
      });
      throw new Error('Solo se puede evaluar un viaje completado');
    }

    if (params.rating < 1.0 || params.rating > 5.0) {
      throw new Error('La calificación debe estar entre 1.0 y 5.0 estrellas');
    }

    const review: VerifiedReview = {
      id: `rev_trp_${Date.now()}_${this.nextId++}`,
      tripId: params.tripId,
      authorId: params.fromUserId,
      targetUserId: params.toUserId,
      kind: params.kind,
      rating: params.rating,
      comment: params.comment,
      photos: [],
      allyReply: null,
      createdAt: new Date().toISOString(),
    };

    this.reviews.set(review.id, review);
    emitOddLog('review.created', {
      reviewId: review.id,
      tripId: params.tripId,
      authorId: params.fromUserId,
      targetUserId: params.toUserId,
      kind: params.kind,
      rating: params.rating,
    });

    return review;
  }

  // =========================================================================
  // T15 — Staff solo QR y aislamiento por aliado
  // =========================================================================
  createStaffSubAccount(
    allyOwner: User,
    staffUserId: string,
    station: 'puerta' | 'muelle' | 'recepcion'
  ): { staffUserId: string; allyId: string; station: string } {
    if (allyOwner.rol === 'staff_club' || allyOwner.rol === 'turista') {
      throw new Error('No autorizado: solo el dueño del aliado puede crear sub-cuentas Staff');
    }

    this.staffAssignments.set(staffUserId, {
      allyId: allyOwner.id,
      station,
    });

    emitOddLog('staff.created', {
      allyId: allyOwner.id,
      staffUserId,
      station,
    });

    return {
      staffUserId,
      allyId: allyOwner.id,
      station,
    };
  }

  scanTicketByStaff(
    staffUser: User,
    ticketCode: string
  ): { valid: boolean; booking: Booking & { allyId: string; serviceName: string } } {
    const cleanCode = ticketCode.replace(/^hype:\/\/ticket\//, '');
    const assignment = this.staffAssignments.get(staffUser.id);
    if (!assignment) {
      throw new Error('Staff no asignado a ningún aliado');
    }

    const bookingId = this.ticketToBookingId.get(cleanCode);
    const booking = bookingId ? this.directBookings.get(bookingId) : undefined;
    if (!booking) {
      throw new Error('Ticket no encontrado');
    }

    if (booking.allyId !== assignment.allyId) {
      emitOddLog('staff.scan_rejected_wrong_ally', {
        staffUserId: staffUser.id,
        staffAllyId: assignment.allyId,
        ticketAllyId: booking.allyId,
        ticketCode: cleanCode,
      });
      throw new Error('Acceso rechazado: el ticket pertenece a otro aliado');
    }

    if (booking.qrScanned) {
      emitOddLog('ticket.rejected', {
        ticketCode: cleanCode,
        motivo: 'ya_usado',
      });
      throw new Error('Ticket ya utilizado');
    }

    booking.qrScanned = true;
    booking.estado = 'completada';
    this.directBookings.set(booking.id, booking);

    emitOddLog('ticket.scanned', {
      ticketCode: cleanCode,
      bookingId: booking.id,
      staffUserId: staffUser.id,
      allyId: assignment.allyId,
    });

    return {
      valid: true,
      booking,
    };
  }

  getAllyFinancesForUser(user: User, allyId: string): { balanceMxn: number; pendingSpeiMxn: number } {
    if (user.rol === 'staff_club' || !RBAC.canPerformAction(user, 'view_finances')) {
      throw new Error('No autorizado: Staff solo tiene acceso al escáner QR, no a finanzas ni edición');
    }
    if (user.rol !== 'admin_hype' && user.id !== allyId) {
      throw new Error('No autorizado para ver finanzas de otro aliado');
    }
    const cfg = this.payoutConfigs.get(allyId);
    return {
      balanceMxn: this.walletService.getBalance(allyId),
      pendingSpeiMxn: cfg ? cfg.pendingPayoutBalanceMxn : 0,
    };
  }

  // =========================================================================
  // T16 — Aura calificación eficiente y borrador 15%
  // =========================================================================
  qualifyOpenAuraPrompt(explorer: User, prompt: string): AuraQualificationOutput {
    const singleMessage =
      `Hola ${explorer.nombre}, para diseñar tu Xperience ideal en Acapulco solo necesito confirmar 3 datos rápidos: ` +
      `1) ¿En qué fechas exactas viajan y cuántos días durará su estancia? ` +
      `2) ¿Para cuántas personas armamos el plan? ` +
      `3) ¿Alguien tiene alergias alimentarias o restricciones médicas para restaurantes y actividades?`;

    emitOddLog('aura.qualified', {
      explorerId: explorer.id,
      prompt,
      questionsCount: 3,
    });

    return {
      mensaje_conversacional: singleMessage,
      estado_cotizacion: 'recopilando_datos',
      questionsAskedCount: 3,
      singleMessage,
      topicsCovered: ['fechas_duracion', 'personas', 'alergias'],
    };
  }

  createAuraDraft(
    explorer: User,
    params: {
      occasion: string;
      days: number;
      guests: number;
      allergiesAndNotes: string;
      items: ConciergeRequestItem[];
    }
  ): AuraDraftOutput {
    const subtotalAliados = params.items.reduce((sum, item) => sum + item.netPriceMxn, 0);
    // Spec §7.B.2 & §12 T09/T16: 15% adicional sobre el subtotal neto de los aliados (ej. $6,936 -> $1,040, total $7,976)
    const comisionConcierge = Math.round(subtotalAliados * 0.15);
    const totalClienteMxn = subtotalAliados + comisionConcierge;

    const verificationNotice =
      'Borrador de Xperience sujeto a verificación del Concierge antes de liberar el link de pago.';

    emitOddLog('aura.draft_created', {
      explorerId: explorer.id,
      occasion: params.occasion,
      subtotalAliados,
      comisionConcierge,
      totalClienteMxn,
    });

    return {
      mensaje_conversacional: `He preparado tu borrador para ${params.occasion} (${params.days} días, ${params.guests} personas). ${verificationNotice}`,
      estado_cotizacion: 'borrador_listo',
      verificationNotice,
      datos_cliente: {
        ocasion: params.occasion,
        dias: params.days,
        personas: params.guests,
        alergias_notas: params.allergiesAndNotes,
      },
      itineraryItems: params.items,
      resumen_financiero: {
        subtotal_aliados: subtotalAliados,
        comision_concierge_15_pct: comisionConcierge,
        total_cliente_mxn: totalClienteMxn,
      },
    };
  }

  // =========================================================================
  // T17 — Pipeline Aura → Concierge (draft_from_aura -> under_review -> approved_payment_sent -> paid)
  // =========================================================================
  submitAuraDraftToConcierge(explorer: User, draft: AuraDraftOutput): ConciergeRequest {
    const id = `creq_${Date.now()}_${this.nextId++}`;
    const req: ConciergeRequest = {
      id,
      explorerUid: explorer.id,
      status: 'draft_from_aura',
      occasion: draft.datos_cliente.ocasion,
      days: draft.datos_cliente.dias,
      guests: draft.datos_cliente.personas,
      allergiesAndNotes: draft.datos_cliente.alergias_notas,
      itineraryItems: draft.itineraryItems,
      financials: {
        alliesSubtotalMxn: draft.resumen_financiero.subtotal_aliados,
        conciergeCommissionRate: 0.15,
        conciergeFeeMxn: draft.resumen_financiero.comision_concierge_15_pct,
        finalClientTotalMxn: draft.resumen_financiero.total_cliente_mxn,
      },
      createdAt: new Date().toISOString(),
    };

    this.conciergeRequests.set(id, req);
    getFirebaseInstance().firestore.collection('concierge_requests').doc(id).set(req);

    emitOddLog('concierge.request_received', {
      requestId: id,
      explorerUid: explorer.id,
      status: req.status,
      totalMxn: req.financials.finalClientTotalMxn,
    });

    return req;
  }

  takeConciergeRequestForReview(conciergeUser: User, requestId: string): ConciergeRequest {
    if (!RBAC.hasConciergeAccess(conciergeUser)) {
      throw new Error('Acceso denegado: se requiere permiso explícito de Concierge');
    }
    const req = this.conciergeRequests.get(requestId);
    if (!req) {
      throw new Error('Solicitud de Concierge no encontrada');
    }

    req.status = 'under_review';
    this.conciergeRequests.set(requestId, req);

    emitOddLog('concierge.request_reviewed', {
      requestId,
      reviewerId: conciergeUser.id,
      status: req.status,
    });

    return req;
  }

  approveConciergeRequestAndSendPaymentLink(
    conciergeUser: User,
    requestId: string
  ): ConciergeRequest {
    if (!RBAC.hasConciergeAccess(conciergeUser)) {
      throw new Error('Acceso denegado: se requiere permiso explícito de Concierge');
    }
    const req = this.conciergeRequests.get(requestId);
    if (!req) {
      throw new Error('Solicitud de Concierge no encontrada');
    }

    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    const paymentLinkCode = `HYPE-PAY-${code}`;

    req.status = 'approved_payment_sent';
    req.paymentLinkCode = paymentLinkCode;
    req.approvedAt = new Date().toISOString();
    this.conciergeRequests.set(requestId, req);
    this.paymentLinkToRequestId.set(paymentLinkCode, requestId);

    emitOddLog('concierge.request_approved', {
      requestId,
      approvedBy: conciergeUser.id,
      paymentLinkCode,
    });
    emitOddLog('concierge.payment_link_sent', {
      requestId,
      paymentLinkCode,
      finalClientTotalMxn: req.financials.finalClientTotalMxn,
    });

    return req;
  }

  payConsolidatedConciergeLink(
    explorer: User,
    paymentLinkCode: string,
    method: PaymentMethodKind = 'wallet'
  ): {
    request: ConciergeRequest;
    serviceBookings: Booking[];
  } {
    const requestId = this.paymentLinkToRequestId.get(paymentLinkCode);
    const req = requestId ? this.conciergeRequests.get(requestId) : undefined;
    if (!req) {
      throw new Error('Link de pago consolidado inválido o no encontrado');
    }
    if (req.status === 'paid') {
      throw new Error('Este link de pago consolidado ya fue pagado');
    }

    const totalToPay = req.financials.finalClientTotalMxn;
    if (method === 'wallet') {
      const currentBal = this.walletService.getBalance(explorer.id);
      if (currentBal < totalToPay) {
        emitOddLog('wallet.payment_rejected', {
          userId: explorer.id,
          monto: totalToPay,
          saldoActual: currentBal,
        });
        throw new Error('Saldo insuficiente — agrega dinero en tu Wallet');
      }
      this.walletService.setBalance(explorer.id, currentBal - totalToPay);
    }

    // Cada aliado recibe su precio neto íntegro y Hype recibe el 15% de gestión (spec §6 F5.7, §12 T09/T17)
    const serviceBookings: Booking[] = [];
    for (const item of req.itineraryItems) {
      const allyBal = this.walletService.getBalance(item.allyId);
      this.walletService.setBalance(item.allyId, allyBal + item.netPriceMxn);

      const booking: Booking = {
        id: `bk_conc_${Date.now()}_${this.nextId++}`,
        userId: explorer.id,
        travelerId: explorer.id,
        serviceId: item.serviceName,
        fecha: new Date().toISOString().slice(0, 10),
        personas: req.guests,
        estado: 'aceptada',
        monto: item.netPriceMxn,
        hostPayout: item.netPriceMxn,
        conciergeRequestId: req.id,
        paymentMethod: method,
      };
      serviceBookings.push(booking);
    }

    const hypeBal = this.walletService.getBalance('admin_hype');
    this.walletService.setBalance('admin_hype', hypeBal + req.financials.conciergeFeeMxn);

    req.status = 'paid';
    this.conciergeRequests.set(req.id, req);

    emitOddLog('concierge.request_paid', {
      requestId: req.id,
      explorerUid: explorer.id,
      paymentLinkCode,
      totalPaidMxn: totalToPay,
      alliesSubtotalMxn: req.financials.alliesSubtotalMxn,
      conciergeFeeMxn: req.financials.conciergeFeeMxn,
      bookingsCreated: serviceBookings.length,
    });

    return {
      request: req,
      serviceBookings,
    };
  }

  // =========================================================================
  // T18 — Armar Xperience, sub-reservas directas, cascada y guías (spec §5/F6)
  // =========================================================================
  assembleXperiencePackage(
    conciergeUser: User,
    params: {
      title: string;
      days: number;
      items: AssembledXperienceItem[];
    }
  ): AssembledXperiencePackage {
    if (!RBAC.hasConciergeAccess(conciergeUser)) {
      throw new Error('Solo Concierge / Pedro puede ensamblar paquetes Xperience');
    }
    if (params.items.length === 0) {
      throw new Error('Un paquete Xperience requiere al menos un servicio');
    }

    const totalPriceMxn = params.items.reduce((sum, item) => sum + item.netPriceMxn, 0);
    const id = `HYPE-PKG-${this.nextId++}`;
    const pkg: AssembledXperiencePackage = {
      id,
      title: params.title,
      days: params.days,
      items: params.items,
      totalPriceMxn,
      status: 'publicado',
      createdBy: conciergeUser.id,
      createdAt: new Date().toISOString(),
    };

    this.xperiencePackages.set(id, pkg);
    emitOddLog('experience.created', {
      packageId: id,
      title: params.title,
      totalPriceMxn,
    });
    emitOddLog('experience.published', {
      packageId: id,
      servicesCount: params.items.length,
    });

    return pkg;
  }

  bookXperiencePackage(
    explorer: User,
    packageId: string,
    paymentMethod: PaymentMethodKind = 'wallet'
  ): {
    packageBooking: Booking;
    subBookings: SubBooking[];
  } {
    const pkg = this.xperiencePackages.get(packageId);
    if (!pkg) {
      throw new Error('Paquete Xperience no encontrado');
    }

    // T19: Guardia de auto-reserva en paquetes
    const isPartnerInPackage = pkg.items.some((item) => item.allyId === explorer.id);
    if (isPartnerInPackage || pkg.createdBy === explorer.id) {
      emitOddLog('booking.self_booking_blocked', {
        userId: explorer.id,
        packageId,
        reason: 'ally_cannot_book_own_package',
      });
      throw new Error('Auto-reserva bloqueada: un aliado no puede reservar su propio paquete');
    }

    if (paymentMethod === 'wallet') {
      const bal = this.walletService.getBalance(explorer.id);
      if (bal < pkg.totalPriceMxn) {
        emitOddLog('wallet.payment_rejected', {
          userId: explorer.id,
          monto: pkg.totalPriceMxn,
          saldoActual: bal,
        });
        throw new Error('Saldo insuficiente — agrega dinero en tu Wallet');
      }
      this.walletService.setBalance(explorer.id, bal - pkg.totalPriceMxn);
    }

    const packageBookingId = `HYPE-J8537${this.nextId++}`;
    const packageBooking: Booking = {
      id: packageBookingId,
      userId: explorer.id,
      travelerId: explorer.id,
      serviceId: pkg.id,
      packageId: pkg.id,
      fecha: pkg.items[0].fecha,
      hora: pkg.items[0].hora,
      personas: pkg.items[0].personas,
      estado: 'pendiente',
      monto: pkg.totalPriceMxn,
      total: pkg.totalPriceMxn,
      paymentMethod,
    };
    this.packageBookings.set(packageBookingId, packageBooking);

    emitOddLog('booking.created', {
      bookingId: packageBookingId,
      packageId: pkg.id,
      userId: explorer.id,
      monto: pkg.totalPriceMxn,
    });

    const subBookings: SubBooking[] = pkg.items.map((item) => {
      const sb: SubBooking = {
        id: `sub_${Date.now()}_${this.nextId++}`,
        packageBookingId,
        packageId: pkg.id,
        partnerId: item.allyId,
        serviceLabel: item.serviceLabel,
        fecha: item.fecha,
        hora: item.hora,
        personas: item.personas,
        meetingPoint: item.meetingPoint,
        netPriceMxn: item.netPriceMxn,
        estado: 'directa',
      };
      emitOddLog('subbooking.created', {
        subBookingId: sb.id,
        packageBookingId,
        partnerId: item.allyId,
        estado: 'directa',
      });
      return sb;
    });

    this.subBookingsByPackageBooking.set(packageBookingId, subBookings);

    return {
      packageBooking,
      subBookings,
    };
  }

  getAllySubBookingsView(allyUser: User, packageId: string): SubBooking[] {
    const result: SubBooking[] = [];
    for (const list of this.subBookingsByPackageBooking.values()) {
      for (const sb of list) {
        if (sb.packageId === packageId && sb.partnerId === allyUser.id) {
          // Aislamiento estricto: el aliado solo ve su sub-reserva, nunca el total del paquete ni otros aliados (§6 F6.5)
          result.push({
            id: sb.id,
            packageBookingId: sb.packageBookingId,
            partnerId: sb.partnerId,
            serviceLabel: sb.serviceLabel,
            fecha: sb.fecha,
            hora: sb.hora,
            personas: sb.personas,
            meetingPoint: sb.meetingPoint,
            estado: sb.estado,
          });
        }
      }
    }
    return result;
  }

  cancelXperiencePackageCascade(
    actorUser: User,
    packageBookingId: string
  ): {
    packageBooking: Booking;
    subBookings: SubBooking[];
    refundedAmountMxn: number;
  } {
    const packageBooking = this.packageBookings.get(packageBookingId);
    if (!packageBooking) {
      throw new Error('Reserva de paquete no encontrada');
    }
    if (packageBooking.userId !== actorUser.id && !RBAC.hasConciergeAccess(actorUser)) {
      throw new Error('No autorizado para cancelar este paquete');
    }
    if (packageBooking.estado === 'aceptada' || packageBooking.estado === 'completada') {
      throw new Error('No se puede cancelar con reembolso automático un paquete ya aceptado o completado');
    }

    packageBooking.estado = 'cancelada';
    this.packageBookings.set(packageBookingId, packageBooking);

    const subBookings = this.subBookingsByPackageBooking.get(packageBookingId) || [];
    for (const sb of subBookings) {
      sb.estado = 'cancelada';
      emitOddLog('subbooking.cancelled_cascade', {
        subBookingId: sb.id,
        packageBookingId,
        partnerId: sb.partnerId,
      });
    }

    const refundedAmountMxn = packageBooking.monto;
    const currentExplorerBal = this.walletService.getBalance(packageBooking.userId);
    this.walletService.setBalance(packageBooking.userId, currentExplorerBal + refundedAmountMxn);

    emitOddLog('booking.cancelled_cascade', {
      bookingId: packageBookingId,
      userId: packageBooking.userId,
      refundedAmountMxn,
      cancelledSubBookingsCount: subBookings.length,
    });

    return {
      packageBooking,
      subBookings,
      refundedAmountMxn,
    };
  }

  registerTourGuide(
    conciergeUser: User,
    params: { userId: string; nombre: string; telefono: string }
  ): TourGuide {
    if (!RBAC.hasConciergeAccess(conciergeUser)) {
      throw new Error('Solo Pedro / Concierge puede dar de alta cuentas de Guía de turistas');
    }
    const id = `guide_${Date.now()}_${this.nextId++}`;
    const guide: TourGuide = {
      id,
      userId: params.userId,
      nombre: params.nombre,
      telefono: params.telefono,
      assignedTours: [],
    };
    this.guides.set(id, guide);
    this.guidesByUserId.set(params.userId, id);
    return guide;
  }

  assignGuideToPackage(
    conciergeUser: User,
    guideId: string,
    packageId: string,
    assignmentInfo: { clientNames: string[]; horario: string; meetingPoint: string }
  ): TourGuide {
    if (!RBAC.hasConciergeAccess(conciergeUser)) {
      throw new Error('Solo Concierge puede asignar guías a paquetes');
    }
    const guide = this.guides.get(guideId);
    if (!guide) {
      throw new Error('Guía no encontrado');
    }
    const pkg = this.xperiencePackages.get(packageId);
    if (!pkg) {
      throw new Error('Paquete no encontrado');
    }

    const assignment: TourGuideAssignment = {
      packageId: pkg.id,
      packageTitle: pkg.title,
      clientNames: assignmentInfo.clientNames,
      horario: assignmentInfo.horario,
      meetingPoint: assignmentInfo.meetingPoint,
    };
    guide.assignedTours.push(assignment);
    this.guides.set(guideId, guide);

    emitOddLog('guide.assigned', {
      guideId,
      userId: guide.userId,
      packageId: pkg.id,
      meetingPoint: assignmentInfo.meetingPoint,
    });

    return guide;
  }

  getGuideAssignedToursView(guideUserId: string): TourGuideAssignment[] {
    const guideId = this.guidesByUserId.get(guideUserId);
    const guide = guideId ? this.guides.get(guideId) : undefined;
    if (!guide) {
      return [];
    }
    // El guía solo ve sus tours asignados con clientes, horario y punto de encuentro; sin precios ni finanzas (§3, §6 F6.6)
    return guide.assignedTours.map((t) => ({
      packageId: t.packageId,
      packageTitle: t.packageTitle,
      clientNames: [...t.clientNames],
      horario: t.horario,
      meetingPoint: t.meetingPoint,
    }));
  }

  // =========================================================================
  // T19 & T20 — Auto-reserva bloqueada, alergias obligatorias y pre-pedido (spec §6 F6.8, F7)
  // =========================================================================
  createListingBooking(params: {
    explorerId: string;
    hostId: string;
    listingId: string;
    isVenue: boolean;
    allergiesSelection?: string;
    fecha: string;
    hora: string;
    personas: number;
    priceMxn: number;
  }): Booking {
    // T19: Guardia de auto-reserva
    if (params.explorerId === params.hostId) {
      emitOddLog('booking.self_booking_blocked', {
        userId: params.explorerId,
        listingId: params.listingId,
        reason: 'ally_cannot_book_own_listing',
      });
      throw new Error('Auto-reserva bloqueada: un aliado no puede reservar su propio anuncio');
    }

    // T20: Selector de alergias obligatorio en venues
    let parsedAllergies: string[] = [];
    let kitchenAllergyAlertSent = false;

    if (params.isVenue) {
      const raw = (params.allergiesSelection || '').trim();
      if (!raw) {
        throw new Error(
          'Selector de alergias obligatorio: debes indicar tus alergias o seleccionar "Sin alergias"'
        );
      }

      if (raw.toLowerCase() === 'sin alergias') {
        parsedAllergies = ['Sin alergias'];
      } else {
        parsedAllergies = raw
          .split(',')
          .map((a) => a.trim())
          .filter(Boolean);
      }
      kitchenAllergyAlertSent = true;

      emitOddLog('allergy.flagged', {
        explorerId: params.explorerId,
        listingId: params.listingId,
        allergies: parsedAllergies,
      });
    }

    const booking: Booking = {
      id: `bk_lst_${Date.now()}_${this.nextId++}`,
      userId: params.explorerId,
      travelerId: params.explorerId,
      serviceId: params.listingId,
      listingId: params.listingId,
      fecha: params.fecha,
      hora: params.hora,
      personas: params.personas,
      estado: 'pagada',
      monto: params.priceMxn,
      allergies: parsedAllergies,
      kitchenAllergyAlertSent,
    };

    this.directBookings.set(booking.id, {
      ...booking,
      allyId: params.hostId,
      serviceName: params.listingId,
    });

    emitOddLog('booking.created', {
      bookingId: booking.id,
      userId: params.explorerId,
      listingId: params.listingId,
      monto: params.priceMxn,
    });

    return booking;
  }

  createRestaurantPreOrder(
    explorer: User,
    params: {
      bookingId: string;
      allyId: string;
      items: RestaurantPreOrderItem[];
    }
  ): RestaurantPreOrder {
    const booking = this.directBookings.get(params.bookingId);
    if (!booking) {
      throw new Error('Reserva de mesa no encontrada para el pre-pedido');
    }

    const totalMxn = params.items.reduce((sum, i) => sum + i.qty * i.unitPriceMxn, 0);
    const bal = this.walletService.getBalance(explorer.id);
    if (bal < totalMxn) {
      emitOddLog('wallet.payment_rejected', {
        userId: explorer.id,
        monto: totalMxn,
        saldoActual: bal,
      });
      throw new Error('Saldo insuficiente — agrega dinero en tu Wallet');
    }
    this.walletService.setBalance(explorer.id, bal - totalMxn);

    const preOrder: RestaurantPreOrder = {
      id: `pre_${Date.now()}_${this.nextId++}`,
      bookingId: booking.id,
      explorerId: explorer.id,
      allyId: params.allyId,
      items: params.items,
      totalMxn,
      allergies: booking.allergies || ['Sin alergias'],
      status: 'preparando',
      createdAt: new Date().toISOString(),
    };

    this.preOrders.set(preOrder.id, preOrder);

    emitOddLog('preorder.created', {
      preOrderId: preOrder.id,
      bookingId: booking.id,
      allyId: params.allyId,
      totalMxn,
      allergies: preOrder.allergies,
    });

    return preOrder;
  }

  markPreOrderReadyForArrival(allyUser: User, preOrderId: string): RestaurantPreOrder {
    const preOrder = this.preOrders.get(preOrderId);
    if (!preOrder) {
      throw new Error('Pre-pedido no encontrado');
    }
    if (allyUser.rol !== 'admin_hype' && preOrder.allyId !== allyUser.id) {
      throw new Error('No autorizado para actualizar este pre-pedido');
    }

    preOrder.status = 'listo_para_llegada';
    this.preOrders.set(preOrderId, preOrder);

    emitOddLog('preorder.ready', {
      preOrderId,
      bookingId: preOrder.bookingId,
      allyId: preOrder.allyId,
    });

    return preOrder;
  }

  confirmPreOrderOnArrival(explorer: User, preOrderId: string): RestaurantPreOrder {
    const preOrder = this.preOrders.get(preOrderId);
    if (!preOrder) {
      throw new Error('Pre-pedido no encontrado');
    }
    if (preOrder.explorerId !== explorer.id) {
      throw new Error('Solo el explorador titular puede confirmar su llegada en mesa');
    }

    preOrder.status = 'entregado_en_mesa';
    this.preOrders.set(preOrderId, preOrder);
    return preOrder;
  }

  // =========================================================================
  // Panel de mando §13 y visto bueno de Pedro (Concierge Gatekeeper)
  // =========================================================================
  proposeConciergeAction(params: {
    proposedBy: string;
    actionType: string;
    detail: string;
  }): ConciergeActionGate {
    const id = `cact_${Date.now()}_${this.nextId++}`;
    const action: ConciergeActionGate = {
      id,
      actionType: params.actionType,
      detail: params.detail,
      status: 'pendiente_de_verificacion',
      proposedBy: params.proposedBy,
      createdAt: new Date().toISOString(),
    };
    this.conciergeActions.set(id, action);

    emitOddLog('concierge.pending_verification', {
      actionId: id,
      actionType: params.actionType,
      proposedBy: params.proposedBy,
    });

    return action;
  }

  resolveConciergeAction(
    conciergeUser: User,
    actionId: string,
    decision: 'aprobado' | 'rechazado'
  ): ConciergeActionGate {
    if (!RBAC.hasConciergeAccess(conciergeUser)) {
      throw new Error('Solo Pedro / Concierge puede aprobar o rechazar acciones comprometidas');
    }
    const action = this.conciergeActions.get(actionId);
    if (!action) {
      throw new Error('Acción de Concierge no encontrada');
    }

    action.status = decision;
    action.approvedBy = conciergeUser.id;
    this.conciergeActions.set(actionId, action);

    if (decision === 'aprobado') {
      emitOddLog('concierge.action_approved', {
        actionId,
        approvedBy: conciergeUser.id,
      });
    } else {
      emitOddLog('concierge.action_rejected', {
        actionId,
        rejectedBy: conciergeUser.id,
      });
    }

    return action;
  }

  getControlCenterSnapshot(conciergeUser: User): ControlCenterSnapshot {
    if (!RBAC.hasConciergeAccess(conciergeUser)) {
      throw new Error('Solo Super Admin / Concierge puede abrir el panel de mando Hype Control');
    }

    const draftsCreated = getOddLogs('aura.draft_created').length;
    const paidConcierge = getOddLogs('concierge.request_paid').length;
    const conversionRate = draftsCreated > 0 ? paidConcierge / draftsCreated : 0;

    let totalApprovalMs = 0;
    let approvedCount = 0;
    for (const req of this.conciergeRequests.values()) {
      if (req.approvedAt) {
        const diff = Math.max(
          0,
          new Date(req.approvedAt).getTime() - new Date(req.createdAt).getTime()
        );
        totalApprovalMs += diff;
        approvedCount++;
      }
    }

    const driverPausedLogs = getOddLogs('driver.online_paused');
    const publishBlockedLogs = getOddLogs('listing.publish_blocked');
    const hallucinationLogs = [
      ...getOddLogs('aura.hallucination_blocked'),
      ...getOddLogs('concierge.hallucination_blocked'),
    ];
    const paymentLogs = getOddLogs('wallet.payment');
    const withdrawalRejectedLogs = getOddLogs('wallet.withdrawal_rejected');
    const fbDownLogs = getOddLogs('auth.facebook_login_down');

    return {
      metrics: {
        auraDraftsCreated: draftsCreated,
        auraDraftsConvertedToPaid: paidConcierge,
        conciergeConversionRate: conversionRate,
        averageApprovalSeconds:
          approvedCount > 0 ? totalApprovalMs / 1000 / approvedCount : 0,
      },
      alerts: {
        driverPoolBelowMinus30: driverPausedLogs.some(
          (l) => typeof l.payload.balanceMxn === 'number' && l.payload.balanceMxn < -30
        ),
        listingPublishedWithoutAvailabilityBlocked: publishBlockedLogs.length > 0,
        conciergeInventingService: hallucinationLogs.length > 0,
        paymentChargedWithoutBooking: paymentLogs.some(
          (l) => !l.payload.bookingId && !l.payload.orderId && !l.payload.tripId
        ),
        withdrawalExceedsBalance: withdrawalRejectedLogs.some(
          (l) => l.payload.reason === 'exceeds_balance'
        ),
        facebookLoginDown: fbDownLogs.length > 0,
      },
    };
  }
}
