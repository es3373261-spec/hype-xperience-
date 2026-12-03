import React from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { CatalogManager } from '../../catalog/CatalogManager';
import {
  CALENDAR_COLORS,
  FeedCalendarService,
} from '../../calendar/FeedCalendarService';
import { TaxiService } from '../../taxi/TaxiService';
import {
  glassmorphismTokens,
  themeTokensV5,
  typographyTokens,
  welcomeTokens,
} from '../../theme/tokens';
import { TouristService } from '../../tourist/TouristService';
import { Booking, CalendarEntry, HypeTicket } from '../../types/booking';
import { Provider, Service } from '../../types/catalog';
import { Trip, TripState } from '../../types/taxi';
import { User } from '../../types/user';
import { WalletService } from '../../wallet/WalletService';

/**
 * Design v6 tokens for Explorer Feed:
 * - Fondo #0B0B0E (oscuro) / #F5F2EA (claro)
 * - Acento gris #8E8E93 (oscuro) / #6E6E73 (claro)
 * - Dorado #d4af37 para precios, estrellas y reservas
 * - Tipografía Montserrat
 * - Superficie Liquid Glass (blur 16px)
 */
// PENDIENTE DE PEDRO (spec §15): Confirmar contraste del botón gris en modo oscuro (#8E8E93 vs #6E6E73).
export const FEED_V6_TOKENS = {
  dark: {
    background: themeTokensV5.dark.background, // '#0B0B0E'
    accent: themeTokensV5.dark.accent, // '#8E8E93'
    textPrimary: themeTokensV5.dark.textPrimary, // '#FFFFFF'
    textSecondary: themeTokensV5.dark.textSecondary, // '#A1A1AA'
    glassFill: themeTokensV5.dark.glassFill, // 'rgba(255, 255, 255, 0.08)'
    glassBorder: themeTokensV5.dark.glassBorder, // 'rgba(255, 255, 255, 0.16)'
  },
  light: {
    background: themeTokensV5.light.background, // '#F5F2EA'
    accent: themeTokensV5.light.accent, // '#6E6E73'
    textPrimary: themeTokensV5.light.textPrimary, // '#1A1B26'
    textSecondary: themeTokensV5.light.textSecondary, // '#6E6E73'
    glassFill: themeTokensV5.light.glassFill, // 'rgba(255, 255, 255, 0.65)'
    glassBorder: themeTokensV5.light.glassBorder, // 'rgba(255, 255, 255, 0.60)'
  },
  gold: CALENDAR_COLORS.reservaDorado, // '#d4af37'
  eventBlue: CALENDAR_COLORS.eventoAzul, // '#46578f'
  fontFamily: typographyTokens.appFontFamily, // 'Montserrat'
  liquidGlass: {
    backdropFilter: glassmorphismTokens.backdropFilter, // 'blur(16px)'
    blurRadiusPx: glassmorphismTokens.blurRadiusPx, // 16
  },
} as const;

export interface TaxiEtaWidgetState {
  hasActiveTrip: boolean;
  tripId?: string;
  estado?: TripState;
  etaText: string;
  driverName?: string;
  vehicleLabel: string;
}

export interface NextBookingWidgetState {
  id: string;
  title: string;
  fecha: string;
  colorHex: string;
  ticketCode?: string;
}

export interface TuPlanChecklistItem {
  id: string;
  label: string;
  completed: boolean;
  kind: 'booking' | 'taxi' | 'event';
  colorHex: string;
}

export interface ActiveHostItem {
  providerId: string;
  nombre: string;
  tipo: Provider['tipo'];
  serviceCount: number;
  topRating: number;
}

export interface FeedCatalogItem {
  service: Service;
  provider: Provider;
}

export interface FeedViewModel {
  greeting: string;
  walletBalanceMxn: number;
  taxiWidget: TaxiEtaWidgetState;
  nextBooking: NextBookingWidgetState | null;
  calendarHeaderText: string;
  calendarViewMode: 'semanal' | 'mensual';
  calendarEntries: CalendarEntry[];
  tuPlanChecklist: TuPlanChecklistItem[];
  activeHosts: ActiveHostItem[];
  feedItems: FeedCatalogItem[];
}

export interface FeedScreenProps {
  user: User;
  catalogManager: CatalogManager;
  walletService: WalletService;
  touristService: TouristService;
  taxiService: TaxiService;
  feedCalendarService: FeedCalendarService;
  onQuickBookResult?: (result: QuickBookingResult) => void;
  onCalendarNavigate?: (direction: 'prev' | 'next' | 'toggle') => void;
  onOpenTaxi?: () => void;
  onOpenWallet?: () => void;
}

export interface QuickBookingResult {
  success: boolean;
  booking?: Booking;
  ticket?: HypeTicket;
  error?: string;
}

function computeTaxiEtaWidget(trips: Trip[]): TaxiEtaWidgetState {
  const activeStates: TripState[] = ['en_camino', 'aceptado', 'solicitado'];
  const activeTrip = trips.find((t) => activeStates.includes(t.estado));

  if (!activeTrip) {
    return {
      hasActiveTrip: false,
      etaText: 'Sin viaje activo',
      vehicleLabel: 'Bocho Hype',
    };
  }

  let etaText = 'Buscando Bocho...';
  if (activeTrip.estado === 'aceptado') {
    etaText = '7 min';
  } else if (activeTrip.estado === 'en_camino') {
    etaText = '4 min';
  }

  return {
    hasActiveTrip: true,
    tripId: activeTrip.id,
    estado: activeTrip.estado,
    etaText,
    driverName: activeTrip.driverInfo?.nombre,
    vehicleLabel: activeTrip.driverInfo?.vehiculo.modelo || 'Volkswagen Sedan (Bocho)',
  };
}

function formatMxn(amount: number): string {
  // PENDIENTE DE PEDRO (spec §15): Definir regla de redondeo final a pesos enteros o $5.
  return `$${Math.round(amount).toLocaleString('en-US')} MXN`;
}

function formatStars(rating?: number): string {
  const clamped = Math.max(1, Math.min(5, Math.round(rating ?? 5)));
  return '★'.repeat(clamped);
}

/**
 * Construye el ViewModel del Feed del Explorador usando únicamente servicios reales.
 * Nunca inventa catálogo ni expone controles de administración.
 */
export function buildFeedViewModel(params: {
  user: User;
  catalogManager: CatalogManager;
  walletService: WalletService;
  touristService: TouristService;
  taxiService: TaxiService;
  feedCalendarService: FeedCalendarService;
}): FeedViewModel {
  const {
    user,
    catalogManager,
    walletService,
    touristService,
    taxiService,
    feedCalendarService,
  } = params;

  const walletBalanceMxn = walletService.getBalance(user.id);
  const trips = taxiService.getTouristTrips(user);
  const taxiWidget = computeTaxiEtaWidget(trips);

  const calendarEntries = feedCalendarService.getCalendarEntries(user, 'Feed');
  const tickets = touristService.getTouristTickets(user);

  const bookingEntries = calendarEntries.filter((e) => e.tipo === 'reserva');
  const firstBookingEntry = bookingEntries[0];
  const matchingTicket = firstBookingEntry
    ? tickets.find((t) => t.serviceTitle === firstBookingEntry.título)
    : tickets[0];

  const nextBooking: NextBookingWidgetState | null = firstBookingEntry
    ? {
        id: firstBookingEntry.id,
        title: firstBookingEntry.título,
        fecha: firstBookingEntry.fecha,
        colorHex: firstBookingEntry.colorHex,
        ticketCode: matchingTicket?.ticketCode,
      }
    : matchingTicket
      ? {
          id: matchingTicket.id,
          title: matchingTicket.serviceTitle,
          fecha: matchingTicket.fecha,
          colorHex: FEED_V6_TOKENS.gold,
          ticketCode: matchingTicket.ticketCode,
        }
      : null;

  // Catálogo real activo (sin mocks inventados)
  const feedItems = catalogManager.getTouristFeed();

  const hostMap = new Map<string, ActiveHostItem>();
  for (const item of feedItems) {
    const existing = hostMap.get(item.provider.id);
    const rating = item.service.ratingFuegos ?? 5;
    if (!existing) {
      hostMap.set(item.provider.id, {
        providerId: item.provider.id,
        nombre: item.provider.nombre,
        tipo: item.provider.tipo,
        serviceCount: 1,
        topRating: rating,
      });
    } else {
      existing.serviceCount += 1;
      if (rating > existing.topRating) {
        existing.topRating = rating;
      }
    }
  }
  const activeHosts = Array.from(hostMap.values());

  // Checklist "Tu plan" derivado exclusivamente de reservas, viajes y eventos reales del catálogo
  const tuPlanChecklist: TuPlanChecklistItem[] = [];
  for (const entry of calendarEntries) {
    tuPlanChecklist.push({
      id: entry.id,
      label: `${entry.título} · ${entry.fecha}`,
      completed: entry.tipo === 'reserva',
      kind: entry.tipo === 'reserva' ? 'booking' : 'event',
      colorHex: entry.colorHex,
    });
  }
  if (taxiWidget.hasActiveTrip) {
    tuPlanChecklist.push({
      id: `plan_taxi_${taxiWidget.tripId}`,
      label: `Taxi Bocho (${taxiWidget.etaText})`,
      completed: taxiWidget.estado === 'en_camino',
      kind: 'taxi',
      colorHex: FEED_V6_TOKENS.gold,
    });
  }

  return {
    greeting: `${welcomeTokens.greetingPrefix}, ${user.nombre}`,
    walletBalanceMxn,
    taxiWidget,
    nextBooking,
    calendarHeaderText: feedCalendarService.getHeaderText(),
    calendarViewMode: feedCalendarService.getViewMode(),
    calendarEntries,
    tuPlanChecklist,
    activeHosts,
    feedItems,
  };
}

/**
 * Flujo de reserva rápida conectado directamente a TouristService y WalletService.
 */
export function executeQuickBooking(params: {
  user: User;
  serviceId: string;
  fecha: string;
  touristService: TouristService;
}): QuickBookingResult {
  try {
    const booking = params.touristService.createBooking(
      params.user,
      params.serviceId,
      params.fecha
    );
    const payment = params.touristService.payBookingWithWallet(
      params.user,
      booking.id
    );
    return {
      success: true,
      booking: payment.booking,
      ticket: payment.ticket,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error al procesar reserva',
    };
  }
}

export const FeedScreen: React.FC<FeedScreenProps> = ({
  user,
  catalogManager,
  walletService,
  touristService,
  taxiService,
  feedCalendarService,
  onQuickBookResult,
  onCalendarNavigate,
  onOpenTaxi,
  onOpenWallet,
}) => {
  const isLight = user.tema === 'claro';
  const palette = isLight ? FEED_V6_TOKENS.light : FEED_V6_TOKENS.dark;

  const vm = buildFeedViewModel({
    user,
    catalogManager,
    walletService,
    touristService,
    taxiService,
    feedCalendarService,
  });

  const glassStyle = {
    backgroundColor: palette.glassFill,
    borderColor: palette.glassBorder,
    borderWidth: 1,
    borderRadius: 16,
    ...(Platform.OS === 'web'
      ? ({
          backdropFilter: FEED_V6_TOKENS.liquidGlass.backdropFilter,
          WebkitBackdropFilter: FEED_V6_TOKENS.liquidGlass.backdropFilter,
        } as any)
      : {}),
  };

  const baseTextStyle = {
    fontFamily: FEED_V6_TOKENS.fontFamily,
  };

  const handleQuickBook = (serviceId: string) => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const res = executeQuickBooking({
      user,
      serviceId,
      fecha: todayIso,
      touristService,
    });
    onQuickBookResult?.(res);
  };

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: palette.background }]}
      contentContainerStyle={styles.container}
    >
      {/* Saludo oficial (sin mención de área admin) */}
      <Text
        style={[
          styles.greeting,
          baseTextStyle,
          { color: palette.textPrimary },
        ]}
      >
        {vm.greeting}
      </Text>

      {/* Widgets en vivo: Wallet, Taxi ETA y Próxima Reserva */}
      <View style={styles.widgetsRow}>
        <TouchableOpacity
          style={[styles.widgetCard, glassStyle]}
          onPress={onOpenWallet}
          activeOpacity={0.85}
        >
          <Text
            style={[
              styles.widgetLabel,
              baseTextStyle,
              { color: palette.textSecondary },
            ]}
          >
            Wallet
          </Text>
          <Text
            style={[
              styles.widgetValue,
              baseTextStyle,
              { color: FEED_V6_TOKENS.gold },
            ]}
          >
            {formatMxn(vm.walletBalanceMxn)}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.widgetCard, glassStyle]}
          onPress={onOpenTaxi}
          activeOpacity={0.85}
        >
          <Text
            style={[
              styles.widgetLabel,
              baseTextStyle,
              { color: palette.textSecondary },
            ]}
          >
            Taxi Bocho ETA
          </Text>
          <Text
            style={[
              styles.widgetValue,
              baseTextStyle,
              { color: palette.textPrimary },
            ]}
          >
            {vm.taxiWidget.etaText}
          </Text>
          {vm.taxiWidget.driverName ? (
            <Text
              style={[
                styles.widgetSub,
                baseTextStyle,
                { color: palette.textSecondary },
              ]}
            >
              {vm.taxiWidget.driverName}
            </Text>
          ) : null}
        </TouchableOpacity>
      </View>

      <View style={[styles.card, glassStyle]}>
        <Text
          style={[
            styles.widgetLabel,
            baseTextStyle,
            { color: palette.textSecondary },
          ]}
        >
          Próxima reserva
        </Text>
        {vm.nextBooking ? (
          <View style={styles.rowBetween}>
            <View>
              <Text
                style={[
                  styles.cardTitle,
                  baseTextStyle,
                  { color: palette.textPrimary },
                ]}
              >
                {vm.nextBooking.title}
              </Text>
              <Text
                style={[
                  styles.widgetSub,
                  baseTextStyle,
                  { color: FEED_V6_TOKENS.gold },
                ]}
              >
                {vm.nextBooking.fecha}
                {vm.nextBooking.ticketCode ? ` · ${vm.nextBooking.ticketCode}` : ''}
              </Text>
            </View>
            <View
              style={[
                styles.dot,
                { backgroundColor: vm.nextBooking.colorHex },
              ]}
            />
          </View>
        ) : (
          <Text
            style={[
              styles.widgetSub,
              baseTextStyle,
              { color: palette.textSecondary },
            ]}
          >
            Sin reservas próximas
          </Text>
        )}
      </View>

      {/* Calendario del Feed (solo en Feed) */}
      <View style={[styles.card, glassStyle]}>
        <View style={styles.rowBetween}>
          <Text
            style={[
              styles.cardTitle,
              baseTextStyle,
              { color: palette.textPrimary },
            ]}
          >
            {vm.calendarHeaderText}
          </Text>
          <View style={styles.arrowGroup}>
            <TouchableOpacity
              style={[styles.circleArrow, { borderColor: palette.glassBorder }]}
              onPress={() => {
                feedCalendarService.navigatePrevious();
                onCalendarNavigate?.('prev');
              }}
            >
              <Text style={[baseTextStyle, { color: palette.textPrimary }]}>←</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.circleArrow, { borderColor: palette.glassBorder }]}
              onPress={() => {
                feedCalendarService.navigateNext();
                onCalendarNavigate?.('next');
              }}
            >
              <Text style={[baseTextStyle, { color: palette.textPrimary }]}>→</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.circleArrow, { borderColor: palette.glassBorder }]}
              onPress={() => {
                feedCalendarService.toggleViewMode();
                onCalendarNavigate?.('toggle');
              }}
            >
              <Text style={[baseTextStyle, { color: palette.textPrimary }]}>
                {vm.calendarViewMode === 'semanal' ? '↓' : '↑'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Tarjeta "Tu plan" checklist */}
      <View style={[styles.card, glassStyle]}>
        <Text
          style={[
            styles.cardTitle,
            baseTextStyle,
            { color: palette.textPrimary },
          ]}
        >
          Tu plan
        </Text>
        {vm.tuPlanChecklist.length === 0 ? (
          <Text
            style={[
              styles.widgetSub,
              baseTextStyle,
              { color: palette.textSecondary },
            ]}
          >
            Aún no tienes actividades en tu plan.
          </Text>
        ) : (
          vm.tuPlanChecklist.map((item) => (
            <View key={item.id} style={styles.checklistRow}>
              <View
                style={[styles.dot, { backgroundColor: item.colorHex }]}
              />
              <Text
                style={[
                  styles.checklistLabel,
                  baseTextStyle,
                  { color: palette.textPrimary },
                ]}
              >
                {item.completed ? '✓ ' : '○ '}
                {item.label}
              </Text>
            </View>
          ))
        )}
      </View>

      {/* Fila "Anfitriones activos" (solo catálogo real) */}
      <View style={[styles.card, glassStyle]}>
        <Text
          style={[
            styles.cardTitle,
            baseTextStyle,
            { color: palette.textPrimary },
          ]}
        >
          Anfitriones activos
        </Text>
        {vm.activeHosts.length === 0 ? (
          <Text
            style={[
              styles.widgetSub,
              baseTextStyle,
              { color: palette.textSecondary },
            ]}
          >
            No hay anfitriones activos aún.
          </Text>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.hostsRow}>
              {vm.activeHosts.map((host) => (
                <View
                  key={host.providerId}
                  style={[
                    styles.hostChip,
                    { borderColor: palette.glassBorder },
                  ]}
                >
                  <Text
                    style={[
                      styles.hostName,
                      baseTextStyle,
                      { color: palette.textPrimary },
                    ]}
                  >
                    {host.nombre}
                  </Text>
                  <Text
                    style={[
                      styles.starsText,
                      baseTextStyle,
                      { color: FEED_V6_TOKENS.gold },
                    ]}
                  >
                    {formatStars(host.topRating)}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>
        )}
      </View>

      {/* Catálogo real con reserva rápida */}
      {vm.feedItems.map(({ service, provider }) => (
        <View key={service.id} style={[styles.card, glassStyle]}>
          <View style={styles.rowBetween}>
            <Text
              style={[
                styles.widgetLabel,
                baseTextStyle,
                { color: palette.textSecondary },
              ]}
            >
              {provider.nombre} · {service.categoría}
            </Text>
            <Text
              style={[
                styles.starsText,
                baseTextStyle,
                { color: FEED_V6_TOKENS.gold },
              ]}
            >
              {formatStars(service.ratingFuegos)}
            </Text>
          </View>
          <Text
            style={[
              styles.cardTitle,
              baseTextStyle,
              { color: palette.textPrimary },
            ]}
          >
            {service.título}
          </Text>
          <View style={[styles.rowBetween, { marginTop: 10 }]}>
            <Text
              style={[
                styles.priceText,
                baseTextStyle,
                { color: FEED_V6_TOKENS.gold },
              ]}
            >
              {formatMxn(service.precioMXN)}
            </Text>
            <TouchableOpacity
              style={[
                styles.bookButton,
                { backgroundColor: palette.accent },
              ]}
              onPress={() => handleQuickBook(service.id)}
            >
              <Text
                style={[
                  styles.bookButtonText,
                  baseTextStyle,
                  { color: '#FFFFFF' },
                ]}
              >
                Reservar rápido
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      ))}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  container: {
    padding: 16,
    gap: 14,
  },
  greeting: {
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 4,
  },
  widgetsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  widgetCard: {
    flex: 1,
    padding: 14,
  },
  widgetLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  widgetValue: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 4,
  },
  widgetSub: {
    fontSize: 12,
    marginTop: 4,
  },
  card: {
    padding: 16,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  arrowGroup: {
    flexDirection: 'row',
    gap: 8,
  },
  circleArrow: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checklistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  checklistLabel: {
    fontSize: 13,
  },
  hostsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  hostChip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  hostName: {
    fontSize: 13,
    fontWeight: '600',
  },
  starsText: {
    fontSize: 12,
    fontWeight: '700',
  },
  priceText: {
    fontSize: 15,
    fontWeight: '700',
  },
  bookButton: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  bookButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
});

export default FeedScreen;
