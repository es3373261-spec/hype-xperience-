import React, { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { TouristService } from '../../tourist/TouristService';
import { ClubService } from '../../club/ClubService';
import { HypeControlService } from '../../control/hypeControlService';
import {
  Booking,
  BookingState,
  HypeTicket,
  SubBooking,
  VerifiedReview,
} from '../../types/booking';
import { User } from '../../types/user';
import {
  LiquidGlassThemeMode,
  useLiquidGlassTheme,
} from '../../theme/liquidGlass';
import {
  themeTokens,
  themeTokensV5,
  typographyTokens,
} from '../../theme/tokens';
import { emitOddLog } from '../../observability/oddLogger';
import { LiquidGlassCard, PrimaryButton } from '../components/LiquidGlassCard';

// PENDIENTE DE PEDRO (spec §15): Confirmar ventana límite de cancelación en cascada con reembolso 100% para paquetes Xperience.
// PENDIENTE DE PEDRO (spec §15): Confirmar canal/SLA de notificación al mesero en venue (push staff vs alerta en cocina).
// PENDIENTE DE PEDRO (spec §15): Confirmar si el folio digital requiere enlace a facturación CFDI o solo recibo informativo.

export const GOLD_ACCENT_HEX = '#d4af37';

export interface TicketsV6DesignTokens {
  mode: 'dark' | 'light';
  background: string;
  accent: string;
  gold: string;
  textPrimary: string;
  textSecondary: string;
  glassFill: string;
  glassBorder: string;
  backdropFilter: 'blur(16px)';
  fontFamily: 'Montserrat';
}

export function getTicketsV6DesignTokens(
  mode: LiquidGlassThemeMode = 'dark'
): TicketsV6DesignTokens {
  const isLight = mode === 'light' || mode === 'mono_light';
  const v5 = isLight ? themeTokensV5.light : themeTokensV5.dark;

  return {
    mode: isLight ? 'light' : 'dark',
    background: isLight ? themeTokensV5.light.background : themeTokens.colors.background,
    accent: v5.accent,
    gold: GOLD_ACCENT_HEX,
    textPrimary: v5.textPrimary,
    textSecondary: v5.textSecondary,
    glassFill: v5.glassFill,
    glassBorder: v5.glassBorder,
    backdropFilter: 'blur(16px)',
    fontFamily: typographyTokens.appFontFamily as 'Montserrat',
  };
}

export type DirectBookingItem = Booking & {
  allyId: string;
  serviceName: string;
  mesa?: string;
};

export interface PackageBookingBundle {
  packageBooking: Booking;
  subBookings: SubBooking[];
  title?: string;
}

export interface TicketDisplayItem {
  id: string;
  bookingId: string;
  kind: 'ticket' | 'direct_booking' | 'package';
  title: string;
  providerName: string;
  fecha: string;
  hora?: string;
  amountMxn: number;
  estado: BookingState | 'valido' | 'usado' | 'cancelado';
  ticketCode: string;
  qrPayload: string;
  digitalFolio: string;
  qrScanned: boolean;
  allyId?: string;
  mesa?: string;
  subBookings?: SubBooking[];
  canCancelCascade: boolean;
  canCallWaiter: boolean;
  canReview: boolean;
}

export interface TicketsViewModel {
  items: TicketDisplayItem[];
}

export function buildTicketsViewModel(params: {
  user: User;
  touristService: TouristService;
  directBookings?: DirectBookingItem[];
  packageBookings?: PackageBookingBundle[];
}): TicketsViewModel {
  const { user, touristService, directBookings = [], packageBookings = [] } = params;
  const items: TicketDisplayItem[] = [];
  const seenBookingIds = new Set<string>();

  // 1. Real HypeTickets from TouristService
  const userTickets: HypeTicket[] = touristService.getTouristTickets(user);
  for (const t of userTickets) {
    seenBookingIds.add(t.bookingId);
    const linkedBooking = touristService.getBookingById(t.bookingId);
    const isScannedOrCompleted =
      t.estado === 'usado' ||
      linkedBooking?.estado === 'completada' ||
      Boolean(linkedBooking?.qrScanned);
    const bookingEstado = linkedBooking?.estado;

    items.push({
      id: t.id,
      bookingId: t.bookingId,
      kind: 'ticket',
      title: t.serviceTitle,
      providerName: t.providerName,
      fecha: t.fecha,
      hora: linkedBooking?.hora,
      amountMxn: t.precioMXN,
      estado: bookingEstado || t.estado,
      ticketCode: t.ticketCode,
      qrPayload: t.qrPayload,
      digitalFolio: `FOLIO-${t.bookingId}-${t.ticketCode}`,
      qrScanned: isScannedOrCompleted,
      canCancelCascade: false,
      canCallWaiter: bookingEstado === 'aceptada',
      canReview: isScannedOrCompleted,
    });
  }

  // 2. Real Direct Bookings from HypeControlService (owned by user)
  for (const db of directBookings) {
    if (db.userId !== user.id && db.travelerId !== user.id) continue;
    if (seenBookingIds.has(db.id)) continue;
    seenBookingIds.add(db.id);

    const ticketCode = db.ticketCode || `HYPE-${db.id.slice(-6).toUpperCase()}`;
    const isCompleted = db.estado === 'completada' || Boolean(db.qrScanned);

    items.push({
      id: db.id,
      bookingId: db.id,
      kind: 'direct_booking',
      title: db.serviceName,
      providerName: db.allyId,
      fecha: db.fecha,
      hora: db.hora,
      amountMxn: db.monto,
      estado: db.estado,
      ticketCode,
      qrPayload: `hype://ticket/${ticketCode}`,
      digitalFolio: `FOLIO-${db.id}-${ticketCode}`,
      qrScanned: Boolean(db.qrScanned),
      allyId: db.allyId,
      mesa: db.mesa,
      canCancelCascade: false,
      canCallWaiter: db.estado === 'aceptada',
      canReview: isCompleted,
    });
  }

  // 3. Real Xperience Package Bookings from HypeControlService (owned by user)
  for (const pkg of packageBookings) {
    const pb = pkg.packageBooking;
    if (pb.userId !== user.id && pb.travelerId !== user.id) continue;
    if (seenBookingIds.has(pb.id)) continue;
    seenBookingIds.add(pb.id);

    const ticketCode = pb.ticketCode || pb.id;
    const isCancellable =
      pb.estado !== 'aceptada' &&
      pb.estado !== 'completada' &&
      pb.estado !== 'cancelada';

    items.push({
      id: pb.id,
      bookingId: pb.id,
      kind: 'package',
      title: pkg.title || `Paquete Xperience (${pkg.subBookings.length} servicios)`,
      providerName: 'Hype Xperience Concierge',
      fecha: pb.fecha,
      hora: pb.hora,
      amountMxn: pb.monto,
      estado: pb.estado,
      ticketCode,
      qrPayload: `hype://ticket/${ticketCode}`,
      digitalFolio: `FOLIO-PKG-${pb.id}`,
      qrScanned: Boolean(pb.qrScanned),
      subBookings: pkg.subBookings,
      canCancelCascade: isCancellable,
      canCallWaiter: false,
      canReview: pb.estado === 'completada' || Boolean(pb.qrScanned),
    });
  }

  return { items };
}

export function executeCascadePackageCancellation(params: {
  controlService: HypeControlService;
  actorUser: User;
  packageBookingId: string;
}): {
  packageBooking: Booking;
  subBookings: SubBooking[];
  refundedAmountMxn: number;
} {
  return params.controlService.cancelXperiencePackageCascade(
    params.actorUser,
    params.packageBookingId
  );
}

export function executeWaiterCall(params: {
  user: User;
  bookingId: string;
  allyId?: string;
  mesa?: string;
}): { notified: boolean; message: string } {
  emitOddLog('venue.waiter_called', {
    bookingId: params.bookingId,
    userId: params.user.id,
    allyId: params.allyId || 'venue_default',
    mesa: params.mesa || 'asignada',
  });

  return {
    notified: true,
    message: params.mesa
      ? `Mesero notificado para ${params.mesa}`
      : 'Mesero notificado para tu reserva',
  };
}

export function executeVerifiedReviewSubmission(params: {
  controlService: HypeControlService;
  bookingId: string;
  author: User;
  rating: number;
  comment: string;
}): VerifiedReview {
  return params.controlService.submitVerifiedReview({
    bookingId: params.bookingId,
    authorId: params.author.id,
    authorName: params.author.nombre,
    rating: params.rating,
    comment: params.comment,
  });
}

export interface TicketsScreenProps {
  user: User;
  touristService: TouristService;
  clubService?: ClubService;
  controlService?: HypeControlService;
  directBookings?: DirectBookingItem[];
  packageBookings?: PackageBookingBundle[];
  onRefresh?: () => void;
}

export const TicketsScreen: React.FC<TicketsScreenProps> = ({
  user,
  touristService,
  clubService: _clubService,
  controlService,
  directBookings = [],
  packageBookings = [],
  onRefresh,
}) => {
  const { mode } = useLiquidGlassTheme();
  const v6 = getTicketsV6DesignTokens(mode);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [waiterCalledIds, setWaiterCalledIds] = useState<Record<string, string>>({});
  const [reviewBookingId, setReviewBookingId] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewComment, setReviewComment] = useState<string>('');
  const [submittedReviews, setSubmittedReviews] = useState<Record<string, VerifiedReview>>({});

  const viewModel = useMemo(
    () =>
      buildTicketsViewModel({
        user,
        touristService,
        directBookings,
        packageBookings,
      }),
    [user, touristService, directBookings, packageBookings]
  );

  const handleCancelPackage = (packageBookingId: string) => {
    if (!controlService) return;
    try {
      const res = executeCascadePackageCancellation({
        controlService,
        actorUser: user,
        packageBookingId,
      });
      setStatusMessage(
        `Paquete cancelado en cascada. Reembolso 100%: $${res.refundedAmountMxn} MXN en tu Wallet.`
      );
      onRefresh?.();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Error al cancelar paquete');
    }
  };

  const handleCallWaiter = (item: TicketDisplayItem) => {
    const res = executeWaiterCall({
      user,
      bookingId: item.bookingId,
      allyId: item.allyId,
      mesa: item.mesa,
    });
    setWaiterCalledIds((prev) => ({ ...prev, [item.bookingId]: res.message }));
    setStatusMessage(res.message);
  };

  const handleSubmitReview = (bookingId: string) => {
    if (!controlService) return;
    try {
      const review = executeVerifiedReviewSubmission({
        controlService,
        bookingId,
        author: user,
        rating: reviewRating,
        comment: reviewComment.trim() || 'Excelente experiencia',
      });
      setSubmittedReviews((prev) => ({ ...prev, [bookingId]: review }));
      setReviewBookingId(null);
      setReviewComment('');
      setStatusMessage('Reseña verificada publicada.');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'No se pudo enviar la reseña');
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: v6.background }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text
          style={[
            styles.screenTitle,
            { color: v6.textPrimary, fontFamily: v6.fontFamily },
          ]}
        >
          Tickets y Folios Digitales
        </Text>

        {statusMessage && (
          <LiquidGlassCard style={styles.statusBanner}>
            <Text
              style={[
                styles.bodyText,
                { color: v6.gold, fontFamily: v6.fontFamily },
              ]}
            >
              {statusMessage}
            </Text>
          </LiquidGlassCard>
        )}

        {viewModel.items.length === 0 ? (
          <LiquidGlassCard style={styles.card}>
            <Text
              style={[
                styles.bodyText,
                { color: v6.textSecondary, fontFamily: v6.fontFamily },
              ]}
            >
              No tienes reservas ni tickets activos todavía. Explora Acapulco para reservar tu próxima experiencia.
            </Text>
          </LiquidGlassCard>
        ) : (
          viewModel.items.map((item) => {
            const existingReview = submittedReviews[item.bookingId];
            const waiterMsg = waiterCalledIds[item.bookingId];

            return (
              <LiquidGlassCard key={item.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text
                    style={[
                      styles.badge,
                      { color: v6.accent, fontFamily: v6.fontFamily },
                    ]}
                  >
                    {item.kind === 'package'
                      ? 'PAQUETE XPERIENCE'
                      : `ESTADO: ${String(item.estado).toUpperCase()}`}
                  </Text>
                  <Text
                    style={[
                      styles.priceText,
                      { color: v6.gold, fontFamily: v6.fontFamily },
                    ]}
                  >
                    ${item.amountMxn} MXN
                  </Text>
                </View>

                <Text
                  style={[
                    styles.cardTitle,
                    { color: v6.textPrimary, fontFamily: v6.fontFamily },
                  ]}
                >
                  {item.title}
                </Text>

                <Text
                  style={[
                    styles.bodyText,
                    { color: v6.textSecondary, fontFamily: v6.fontFamily },
                  ]}
                >
                  {item.providerName} · {item.fecha}
                  {item.hora ? ` · ${item.hora}` : ''}
                </Text>

                {/* Digital Folio & QR Code */}
                <View
                  style={[
                    styles.folioBox,
                    {
                      borderColor: v6.glassBorder,
                      backgroundColor: v6.glassFill,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.codeText,
                      { color: v6.textPrimary, fontFamily: v6.fontFamily },
                    ]}
                  >
                    QR: {item.ticketCode} ({item.qrPayload})
                  </Text>
                  <Text
                    style={[
                      styles.folioText,
                      { color: v6.textSecondary, fontFamily: v6.fontFamily },
                    ]}
                  >
                    Folio digital: {item.digitalFolio}
                  </Text>
                  <Text
                    style={[
                      styles.disclaimer,
                      { color: v6.textSecondary, fontFamily: v6.fontFamily },
                    ]}
                  >
                    Recibo digital · No es un comprobante fiscal
                  </Text>
                </View>

                {/* Sub-bookings list for packages */}
                {item.subBookings && item.subBookings.length > 0 && (
                  <View style={styles.subList}>
                    {item.subBookings.map((sb) => (
                      <Text
                        key={sb.id}
                        style={[
                          styles.subItemText,
                          { color: v6.textSecondary, fontFamily: v6.fontFamily },
                        ]}
                      >
                        • {sb.serviceLabel} ({sb.fecha} {sb.hora}) — {sb.estado}
                      </Text>
                    ))}
                  </View>
                )}

                {/* Cascade Cancellation (100% refund) for Packages */}
                {item.canCancelCascade && controlService && (
                  <PrimaryButton
                    label="Cancelar paquete (reembolso 100%)"
                    onPress={() => handleCancelPackage(item.bookingId)}
                    style={styles.actionBtn}
                  />
                )}

                {/* Waiter Call on Accepted Venue Reservations */}
                {item.canCallWaiter && (
                  <View style={styles.actionSection}>
                    <PrimaryButton
                      label={waiterMsg ? 'Mesero en camino' : 'Llamar mesero'}
                      disabled={Boolean(waiterMsg)}
                      onPress={() => handleCallWaiter(item)}
                      style={styles.actionBtn}
                    />
                  </View>
                )}

                {/* Verified Review Section */}
                {existingReview ? (
                  <View style={styles.reviewBox}>
                    <Text
                      style={[
                        styles.starText,
                        { color: v6.gold, fontFamily: v6.fontFamily },
                      ]}
                    >
                      {'★'.repeat(Math.round(existingReview.rating))} ({existingReview.rating.toFixed(1)})
                    </Text>
                    <Text
                      style={[
                        styles.bodyText,
                        { color: v6.textPrimary, fontFamily: v6.fontFamily },
                      ]}
                    >
                      {existingReview.comment}
                    </Text>
                  </View>
                ) : !item.canReview ? (
                  <Text
                    style={[
                      styles.blockedReviewText,
                      { color: v6.textSecondary, fontFamily: v6.fontFamily },
                    ]}
                  >
                    Reseña bloqueada hasta completar la experiencia y escanear el código QR.
                  </Text>
                ) : reviewBookingId === item.bookingId ? (
                  <View style={styles.reviewBox}>
                    <View style={styles.starsRow}>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <TouchableOpacity
                          key={star}
                          onPress={() => setReviewRating(star)}
                          style={styles.starBtn}
                        >
                          <Text
                            style={[
                              styles.starText,
                              {
                                color: star <= reviewRating ? v6.gold : v6.textSecondary,
                                fontFamily: v6.fontFamily,
                              },
                            ]}
                          >
                            ★
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <TextInput
                      value={reviewComment}
                      onChangeText={setReviewComment}
                      placeholder="Cuéntanos tu experiencia..."
                      placeholderTextColor={v6.textSecondary}
                      style={[
                        styles.reviewInput,
                        {
                          color: v6.textPrimary,
                          borderColor: v6.glassBorder,
                          fontFamily: v6.fontFamily,
                        },
                      ]}
                    />
                    <PrimaryButton
                      label="Enviar reseña verificada"
                      onPress={() => handleSubmitReview(item.bookingId)}
                      style={styles.actionBtn}
                    />
                  </View>
                ) : (
                  <PrimaryButton
                    label="Calificar experiencia"
                    onPress={() => setReviewBookingId(item.bookingId)}
                    style={styles.actionBtn}
                  />
                )}
              </LiquidGlassCard>
            );
          })
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scroll: {
    padding: 16,
    paddingBottom: 96,
  },
  screenTitle: {
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 14,
  },
  statusBanner: {
    marginBottom: 12,
  },
  card: {
    marginBottom: 14,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  badge: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  priceText: {
    fontSize: 15,
    fontWeight: '700',
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 4,
  },
  bodyText: {
    fontSize: 13,
    lineHeight: 19,
  },
  folioBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  codeText: {
    fontSize: 13,
    fontWeight: '700',
  },
  folioText: {
    fontSize: 12,
    marginTop: 3,
  },
  disclaimer: {
    fontSize: 11,
    marginTop: 4,
  },
  subList: {
    marginTop: 8,
  },
  subItemText: {
    fontSize: 12,
    marginBottom: 2,
  },
  actionSection: {
    marginTop: 8,
  },
  actionBtn: {
    marginTop: 10,
  },
  blockedReviewText: {
    fontSize: 12,
    marginTop: 10,
    fontStyle: 'italic',
  },
  reviewBox: {
    marginTop: 10,
  },
  starsRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  starBtn: {
    marginRight: 8,
  },
  starText: {
    fontSize: 18,
    fontWeight: '700',
  },
  reviewInput: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    fontSize: 13,
    marginBottom: 8,
  },
});
