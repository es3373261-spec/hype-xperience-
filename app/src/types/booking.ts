export type BookingState = 'pendiente' | 'pagada' | 'aceptada' | 'completada' | 'cancelada';

export type SubBookingState = 'directa' | 'cancelada' | 'completada';

export type PaymentMethodKind = 'tarjeta' | 'wallet' | 'mixto';

export interface Booking {
  id: string;
  userId: string;
  serviceId: string;
  fecha: string;
  hora?: string;
  personas?: number;
  estado: BookingState;
  monto: number;
  ticketCode?: string;
  walletTxId?: string;
  travelerId?: string;
  listingId?: string;
  paymentMethod?: PaymentMethodKind;
  walletPart?: number;
  subtotal?: number;
  taxes?: number;
  total?: number;
  hostPayout?: number;
  hypeFee?: number;
  commissionRate?: number;
  allergies?: string[];
  finalTicket?: number;
  tips?: number;
  qrScanned?: boolean;
  packageId?: string;
  conciergeRequestId?: string;
  kitchenAllergyAlertSent?: boolean;
}

export interface SubBooking {
  id: string;
  packageBookingId: string;
  packageId?: string;
  partnerId: string;
  serviceLabel: string;
  fecha: string;
  hora: string;
  personas: number;
  meetingPoint?: string;
  netPriceMxn?: number;
  estado: SubBookingState;
}

export interface VerifiedReview {
  id: string;
  bookingId?: string;
  tripId?: string;
  conciergeRequestId?: string;
  authorId: string;
  authorName?: string;
  authorCity?: string;
  targetUserId?: string;
  allyId?: string;
  kind: 'servicio' | 'transporte_conductor' | 'transporte_pasajero' | 'paquete_concierge';
  rating: number; // 1.0 - 5.0 estrellas (spec §11)
  comment: string;
  photos: string[];
  allyReply: string | null;
  createdAt: string;
}

export interface TourGuideAssignment {
  packageId: string;
  packageTitle: string;
  clientNames: string[];
  horario: string;
  meetingPoint: string;
}

export interface TourGuide {
  id: string;
  userId: string;
  nombre: string;
  telefono: string;
  assignedTours: TourGuideAssignment[];
}

export interface RestaurantPreOrderItem {
  dishId: string;
  name: string;
  qty: number;
  unitPriceMxn: number;
}

export interface RestaurantPreOrder {
  id: string;
  bookingId: string;
  explorerId: string;
  allyId: string;
  items: RestaurantPreOrderItem[];
  totalMxn: number;
  allergies: string[];
  status: 'preparando' | 'listo_para_llegada' | 'entregado_en_mesa';
  createdAt: string;
}

export interface ConciergeRequestItem {
  day: number;
  allyId: string;
  serviceName: string;
  netPriceMxn: number;
}

export type ConciergeRequestStatus =
  | 'draft_from_aura'
  | 'under_review'
  | 'approved_payment_sent'
  | 'paid';

export interface ConciergeRequest {
  id: string;
  explorerUid: string;
  status: ConciergeRequestStatus;
  occasion: string;
  days: number;
  guests: number;
  allergiesAndNotes: string;
  itineraryItems: ConciergeRequestItem[];
  financials: {
    alliesSubtotalMxn: number;
    conciergeCommissionRate: number;
    conciergeFeeMxn: number;
    finalClientTotalMxn: number;
  };
  paymentLinkCode?: string;
  createdAt: string;
  approvedAt?: string;
}

export interface ConciergeActionGate {
  id: string;
  actionType: string;
  detail: string;
  status: 'pendiente_de_verificacion' | 'aprobado' | 'rechazado';
  proposedBy: string;
  approvedBy?: string;
  createdAt: string;
}

export type TicketState = 'valido' | 'usado' | 'cancelado';

export interface HypeTicket {
  id: string;
  ticketCode: string; // ej. HYPE-CEQBU7
  bookingId: string;
  userId: string;
  serviceId: string;
  serviceTitle: string;
  providerName: string;
  fecha: string;
  precioMXN: number;
  qrPayload: string; // hype://ticket/HYPE-CEQBU7
  estado: TicketState;
  colorBadge: string; // '#d4af37' dorado
  escaneadoAt?: string;
  staffUserId?: string;
}

export interface CalendarEntry {
  id: string;
  tipo: 'reserva' | 'evento';
  título: string;
  fecha: string;
  colorHex: string; // '#d4af37' dorado para reservas, '#46578f' azul para eventos (spec §4 F1, §10 T10)
}

export const globalTicketStore = new Map<string, HypeTicket>();

export function clearGlobalTicketStore(): void {
  globalTicketStore.clear();
}
