import React, { useMemo, useState } from 'react';
import {
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useLiquidGlassTheme } from '../../theme/liquidGlass';
import { themeTokens, themeTokensV5, typographyTokens } from '../../theme/tokens';
import { TaxiService, BOCHO_TAXI_ICON } from '../../taxi/TaxiService';
import { Trip, TripLocation } from '../../types/taxi';
import { User } from '../../types/user';
import { LiquidGlassCard, PrimaryButton } from '../components/LiquidGlassCard';

export type TaxiTier = 'Go' | 'Confort' | 'by Pro';

export interface FareQuoteBreakdown {
  tier: TaxiTier;
  baseMXN: number;
  distanceKm: number;
  durationMin: number;
  distanceCost: number;
  timeCost: number;
  rawSubtotal: number;
  multiplier: number;
  beforeMinAndRounding: number;
  minApplied: boolean;
  totalMXN: number;
  breakdownText: string;
}

export interface DriverCandidate {
  id: string;
  nombre: string;
  tipo: 'azul' | 'amarillo';
  distanceKm: number;
  enLinea: boolean;
  vacio: boolean;
}

export interface DriverBagState {
  balanceMXN: number;
  commissionRate: 0.05 | 0.1;
  onlineEnabled: boolean;
  lastDeductionMXN: number;
}

export interface DualRatingState {
  tripId: string;
  touristToDriverStars?: number;
  touristComment?: string;
  driverToTouristStars?: number;
  driverComment?: string;
}

export interface TripChatMessage {
  id: string;
  tripId: string;
  senderId: string;
  senderRole: 'turista' | 'transportacion';
  text: string;
  createdAt: string;
}

export const TAXI_UI_TOKENS = {
  backgroundDark: themeTokens.colors.background, // #0B0B0E
  accentDark: themeTokensV5.dark.accent, // #8E8E93
  accentLight: themeTokensV5.light.accent, // #6E6E73
  goldColor: '#d4af37',
  fontFamily: typographyTokens.appFontFamily, // Montserrat
  liquidGlass: true,
} as const;

export const DRIVER_BAG_PAUSE_THRESHOLD_MXN = -30;

// PENDIENTE DE PEDRO (spec §15): Piso de tarifa mínima — el Maestro da rango $90-$100; la demo usa $95 como valor central. Confirmar el piso exacto.
export const TAXI_TARIFF_PARAMS = {
  baseMXN: 35,
  perKmMXN: 12,
  perMinMXN: 2,
  minFareMXN: 95,
  multipliers: {
    Go: 1.0,
    Confort: 1.25,
    'by Pro': 1.5,
  } as Record<TaxiTier, number>,
};

export function canRequestTier(
  tier: TaxiTier,
  hasConciergePermission: boolean
): { allowed: boolean; reason?: string } {
  if (tier === 'by Pro' && !hasConciergePermission) {
    return {
      allowed: false,
      reason: 'Hype by Pro es de uso exclusivo del modo Concierge y traslados VIP.',
    };
  }
  return { allowed: true };
}

export function calculateTaxiFareQuote(params: {
  distanceKm: number;
  durationMin: number;
  tier: TaxiTier;
  hasConciergePermission?: boolean;
}): FareQuoteBreakdown {
  const gate = canRequestTier(params.tier, Boolean(params.hasConciergePermission));
  if (!gate.allowed) {
    throw new Error(gate.reason);
  }

  const baseMXN = TAXI_TARIFF_PARAMS.baseMXN;
  const distanceCost = params.distanceKm * TAXI_TARIFF_PARAMS.perKmMXN;
  const timeCost = params.durationMin * TAXI_TARIFF_PARAMS.perMinMXN;
  const rawSubtotal = baseMXN + distanceCost + timeCost;
  const multiplier = TAXI_TARIFF_PARAMS.multipliers[params.tier];
  const beforeMinAndRounding = rawSubtotal * multiplier;
  const minApplied = beforeMinAndRounding < TAXI_TARIFF_PARAMS.minFareMXN;
  const floored = Math.max(TAXI_TARIFF_PARAMS.minFareMXN, beforeMinAndRounding);
  const totalMXN = Math.round(floored / 5) * 5;

  const breakdownText =
    `Base $${baseMXN} + ${params.distanceKm} km ($${distanceCost}) + ` +
    `${params.durationMin} min ($${timeCost}) × ${multiplier}x (${params.tier})` +
    `${minApplied ? ` · Mínimo $${TAXI_TARIFF_PARAMS.minFareMXN}` : ''} → $${totalMXN} MXN`;

  return {
    tier: params.tier,
    baseMXN,
    distanceKm: params.distanceKm,
    durationMin: params.durationMin,
    distanceCost,
    timeCost,
    rawSubtotal,
    multiplier,
    beforeMinAndRounding,
    minApplied,
    totalMXN,
    breakdownText,
  };
}

export function selectNearestDriverWithCrossRule(
  candidates: DriverCandidate[],
  requestedTier: TaxiTier
): { driver: DriverCandidate | null; crossRuleTriggered: boolean; tripLabel: string } {
  const available = candidates
    .filter((c) => c.enLinea && c.vacio)
    .sort((a, b) => a.distanceKm - b.distanceKm);

  if (available.length === 0) {
    return { driver: null, crossRuleTriggered: false, tripLabel: requestedTier };
  }

  const nearestAzul = available.find((c) => c.tipo === 'azul') || null;
  const nearestAmarillo = available.find((c) => c.tipo === 'amarillo') || null;

  const crossRuleTriggered =
    requestedTier !== 'by Pro' &&
    Boolean(nearestAmarillo) &&
    (!nearestAzul || nearestAmarillo!.distanceKm < nearestAzul.distanceKm);

  const selected = crossRuleTriggered ? nearestAmarillo : nearestAzul || available[0];

  // PENDIENTE DE PEDRO (spec §15): Etiqueta de tipo de viaje — un Go asignado a conductor amarillo se muestra como "colectivo" pero se cobra por fórmula. Confirmar si debe mostrar el tier pedido (Go/Confort/by Pro).
  const tripLabel = crossRuleTriggered && requestedTier === 'Go' ? 'colectivo' : requestedTier;

  return {
    driver: selected,
    crossRuleTriggered,
    tripLabel,
  };
}

export function deductCashCommissionFromBag(
  bag: DriverBagState,
  fareMXN: number
): DriverBagState {
  // PENDIENTE DE PEDRO (spec §15): Bolsa del conductor y redondeo — viaje en efectivo de $210 al 5% descuenta $10.50; la bolsa se registra en entero ($250 -> $239). Confirmar redondeo de bolsa.
  const exactDeduction = Math.round(fareMXN * bag.commissionRate * 100) / 100;
  const nextBalance = Math.floor(bag.balanceMXN - exactDeduction);
  const onlineEnabled = nextBalance >= DRIVER_BAG_PAUSE_THRESHOLD_MXN;

  return {
    ...bag,
    balanceMXN: nextBalance,
    onlineEnabled,
    lastDeductionMXN: exactDeduction,
  };
}

export function submitTripRating(
  state: DualRatingState,
  role: 'turista' | 'transportacion',
  stars: number,
  comment?: string
): DualRatingState {
  if (stars < 1.0 || stars > 5.0) {
    throw new Error('La calificación debe estar entre 1.0 y 5.0 estrellas');
  }

  if (role === 'turista') {
    return {
      ...state,
      touristToDriverStars: stars,
      touristComment: comment,
    };
  }

  return {
    ...state,
    driverToTouristStars: stars,
    driverComment: comment,
  };
}

export function canViewPrivateTripChat(trip: Trip, viewerId: string): boolean {
  // PENDIENTE DE PEDRO (spec §15): Privacidad del chat de viaje — los mensajes solo los ven los dos participantes, ni siquiera Hype. Confirmar si Hype puede leer para soporte.
  return viewerId === trip.touristId || viewerId === trip.driverId;
}

export function sendPrivateTripChatMessage(
  messages: TripChatMessage[],
  params: {
    trip: Trip;
    senderId: string;
    senderRole: 'turista' | 'transportacion';
    text: string;
  }
): TripChatMessage[] {
  if (!canViewPrivateTripChat(params.trip, params.senderId)) {
    throw new Error('Chat privado: solo el turista y el conductor asignado pueden participar.');
  }
  const cleanText = params.text.trim();
  if (!cleanText) {
    return messages;
  }

  const nextMessage: TripChatMessage = {
    id: `msg_${params.trip.id}_${messages.length + 1}`,
    tripId: params.trip.id,
    senderId: params.senderId,
    senderRole: params.senderRole,
    text: cleanText,
    createdAt: new Date().toISOString(),
  };
  return [...messages, nextMessage];
}

export function buildTripWhatsAppHandoff(
  taxiService: TaxiService,
  params: { trip: Trip; actorUser: User }
): string | null {
  if (params.actorUser.id === params.trip.driverId) {
    return taxiService.getWhatsAppLinkForDriver(params.actorUser, params.trip.id);
  }
  return params.trip.whatsappThread || null;
}

export interface TaxiScreenProps {
  taxiService: TaxiService;
  currentUser: User;
  driverUser?: User;
  hasConciergePermission?: boolean;
  defaultOrigin?: TripLocation;
  defaultDestination?: TripLocation;
}

const DEFAULT_ORIGIN: TripLocation = {
  direccion: 'Playa CICI Acapulco, Costa Azul',
  lat: 16.84911,
  lng: -99.85405,
  nombre: 'Acceso CICI',
};

const DEFAULT_DESTINATION: TripLocation = {
  direccion: 'Av. Costera Miguel Alemán, Acapulco',
  lat: 16.8582,
  lng: -99.8631,
  nombre: 'Costera',
};

export const TaxiScreen: React.FC<TaxiScreenProps> = ({
  taxiService,
  currentUser,
  driverUser,
  hasConciergePermission = false,
  defaultOrigin = DEFAULT_ORIGIN,
  defaultDestination = DEFAULT_DESTINATION,
}) => {
  const { theme } = useLiquidGlassTheme();
  const [tier, setTier] = useState<TaxiTier>('Go');
  const [distanceKm, setDistanceKm] = useState('6.5');
  const [durationMin, setDurationMin] = useState('14');
  const [activeTrip, setActiveTrip] = useState<Trip | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<TripChatMessage[]>([]);
  const [driverBag, setDriverBag] = useState<DriverBagState>({
    balanceMXN: 250,
    commissionRate: 0.05,
    onlineEnabled: true,
    lastDeductionMXN: 0,
  });
  const [rating, setRating] = useState<DualRatingState>({ tripId: 'pending' });

  const uiConfig = useMemo(() => taxiService.getTaxiUiConfig(), [taxiService]);
  const accentColor = theme.isDark ? TAXI_UI_TOKENS.accentDark : TAXI_UI_TOKENS.accentLight;

  const quote = useMemo(() => {
    try {
      return calculateTaxiFareQuote({
        distanceKm: Number(distanceKm) || 0,
        durationMin: Number(durationMin) || 0,
        tier,
        hasConciergePermission,
      });
    } catch {
      return null;
    }
  }, [distanceKm, durationMin, tier, hasConciergePermission]);

  const handleRequestTrip = () => {
    setErrorMsg(null);
    try {
      if (!quote) {
        throw new Error('Hype by Pro es de uso exclusivo del modo Concierge y traslados VIP.');
      }
      const created = taxiService.requestTrip(currentUser, {
        origen: defaultOrigin,
        destino: defaultDestination,
        precioMXN: quote.totalMXN,
      });
      setActiveTrip(created);
      setRating({ tripId: created.id });
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo solicitar el viaje.');
    }
  };

  const handleAcceptPilotTrip = () => {
    if (!activeTrip || !driverUser) return;
    setErrorMsg(null);
    try {
      const accepted = taxiService.acceptTrip(driverUser, activeTrip.id);
      setActiveTrip({ ...accepted });
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo aceptar el viaje.');
    }
  };

  const handleCompleteTrip = () => {
    if (!activeTrip || !driverUser) return;
    setErrorMsg(null);
    try {
      const completed = taxiService.completeTrip(driverUser, activeTrip.id);
      setActiveTrip({ ...completed });
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo completar el viaje.');
    }
  };

  const handleSendChat = () => {
    if (!activeTrip) return;
    setErrorMsg(null);
    try {
      const role = currentUser.id === activeTrip.driverId ? 'transportacion' : 'turista';
      setChatMessages((prev) =>
        sendPrivateTripChatMessage(prev, {
          trip: activeTrip,
          senderId: currentUser.id,
          senderRole: role,
          text: chatInput,
        })
      );
      setChatInput('');
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo enviar el mensaje.');
    }
  };

  const handleOpenWhatsApp = () => {
    if (!activeTrip) return;
    const url = buildTripWhatsAppHandoff(taxiService, { trip: activeTrip, actorUser: currentUser });
    if (url) {
      Linking.openURL(url);
    }
  };

  const handleSimulateCashDeduction = () => {
    const fare = quote?.totalMXN || 210;
    setDriverBag((prev) => deductCashCommissionFromBag(prev, fare));
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.isDark ? TAXI_UI_TOKENS.backgroundDark : theme.background }]}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.title, { color: theme.textPrimary, fontFamily: TAXI_UI_TOKENS.fontFamily }]}>
        Hype Taxi · Bocho Azul
      </Text>
      <Text style={[styles.subtitle, { color: accentColor, fontFamily: TAXI_UI_TOKENS.fontFamily }]}>
        {uiConfig.vehicleDescription} ({BOCHO_TAXI_ICON})
      </Text>

      <LiquidGlassCard style={styles.card}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>1. Cotizador y Tier</Text>
        <View style={styles.tierRow}>
          {(['Go', 'Confort', 'by Pro'] as TaxiTier[]).map((t) => {
            const active = tier === t;
            return (
              <TouchableOpacity
                key={t}
                onPress={() => setTier(t)}
                style={[
                  styles.tierChip,
                  {
                    borderColor: active ? TAXI_UI_TOKENS.goldColor : theme.glassBorder,
                    backgroundColor: active ? theme.glassElevated : theme.glassSurface,
                  },
                ]}
              >
                <Text style={[styles.tierText, { color: active ? TAXI_UI_TOKENS.goldColor : theme.textPrimary }]}>
                  {t}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.inputRow}>
          <TextInput
            value={distanceKm}
            onChangeText={setDistanceKm}
            placeholder="Km"
            placeholderTextColor={accentColor}
            style={[styles.input, { color: theme.textPrimary, borderColor: theme.glassBorder }]}
          />
          <TextInput
            value={durationMin}
            onChangeText={setDurationMin}
            placeholder="Min"
            placeholderTextColor={accentColor}
            style={[styles.input, { color: theme.textPrimary, borderColor: theme.glassBorder }]}
          />
        </View>

        {quote ? (
          <View style={styles.quoteBox}>
            <Text style={[styles.priceGold, { color: TAXI_UI_TOKENS.goldColor }]}>
              ${quote.totalMXN} MXN
            </Text>
            <Text style={[styles.bodyText, { color: theme.textSecondary }]}>{quote.breakdownText}</Text>
          </View>
        ) : (
          <Text style={[styles.errorText, { color: '#f7768e' }]}>
            Hype by Pro requiere permiso de modo Concierge / VIP.
          </Text>
        )}

        <PrimaryButton label="Solicitar Hype Taxi" onPress={handleRequestTrip} style={{ marginTop: 10 }} />
      </LiquidGlassCard>

      {activeTrip && (
        <LiquidGlassCard style={styles.card}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
            2. Viaje {activeTrip.id} · {activeTrip.estado.toUpperCase()}
          </Text>
          <Text style={[styles.priceGold, { color: TAXI_UI_TOKENS.goldColor }]}>
            Tarifa congelada: ${activeTrip.precio} MXN
          </Text>
          <View style={styles.actionRow}>
            {driverUser && activeTrip.estado === 'solicitado' && (
              <PrimaryButton label="Aceptar (Chofer)" onPress={handleAcceptPilotTrip} />
            )}
            {driverUser && (activeTrip.estado === 'aceptado' || activeTrip.estado === 'en_camino') && (
              <PrimaryButton label="Completar Viaje" onPress={handleCompleteTrip} />
            )}
            {activeTrip.whatsappThread && (
              <PrimaryButton label="Abrir WhatsApp" onPress={handleOpenWhatsApp} />
            )}
          </View>

          {canViewPrivateTripChat(activeTrip, currentUser.id) && (
            <View style={styles.chatBox}>
              <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>Chat privado del viaje</Text>
              {chatMessages.map((m) => (
                <Text key={m.id} style={[styles.bodyText, { color: theme.textSecondary }]}>
                  [{m.senderRole}] {m.text}
                </Text>
              ))}
              <View style={styles.inputRow}>
                <TextInput
                  value={chatInput}
                  onChangeText={setChatInput}
                  placeholder="Mensaje privado..."
                  placeholderTextColor={accentColor}
                  style={[styles.input, { color: theme.textPrimary, borderColor: theme.glassBorder, flex: 1 }]}
                />
                <PrimaryButton label="Enviar" onPress={handleSendChat} />
              </View>
            </View>
          )}

          {activeTrip.estado === 'completado' && (
            <View style={styles.ratingBox}>
              <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>Calificación dual</Text>
              <Text style={[styles.starText, { color: TAXI_UI_TOKENS.goldColor }]}>
                ★ {rating.touristToDriverStars ?? '—'} / 5.0
              </Text>
              <PrimaryButton
                label="Calificar 5.0 ★"
                onPress={() => setRating((r) => submitTripRating(r, 'turista', 5.0, 'Excelente'))}
              />
            </View>
          )}
        </LiquidGlassCard>
      )}

      <LiquidGlassCard style={styles.card}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>3. Bolsa del Conductor (5% efectivo)</Text>
        <Text style={[styles.priceGold, { color: TAXI_UI_TOKENS.goldColor }]}>
          Saldo bolsa: ${driverBag.balanceMXN} MXN · {driverBag.onlineEnabled ? 'En línea' : 'PAUSADO (< -$30)'}
        </Text>
        <PrimaryButton
          label="Simular cobro efectivo 5%"
          onPress={handleSimulateCashDeduction}
          style={{ marginTop: 8 }}
        />
      </LiquidGlassCard>

      {errorMsg && <Text style={[styles.errorText, { color: '#f7768e' }]}>{errorMsg}</Text>}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 14 },
  title: { fontSize: 22, fontWeight: '700', fontFamily: TAXI_UI_TOKENS.fontFamily },
  subtitle: { fontSize: 13, fontFamily: TAXI_UI_TOKENS.fontFamily, marginBottom: 4 },
  card: { padding: 16, borderRadius: 16 },
  sectionTitle: { fontSize: 16, fontWeight: '700', fontFamily: TAXI_UI_TOKENS.fontFamily, marginBottom: 8 },
  tierRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  tierChip: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1 },
  tierText: { fontSize: 13, fontWeight: '600', fontFamily: TAXI_UI_TOKENS.fontFamily },
  inputRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minWidth: 80,
    fontFamily: TAXI_UI_TOKENS.fontFamily,
  },
  quoteBox: { marginTop: 6 },
  priceGold: { fontSize: 20, fontWeight: '700', fontFamily: TAXI_UI_TOKENS.fontFamily },
  starText: { fontSize: 16, fontWeight: '700', fontFamily: TAXI_UI_TOKENS.fontFamily, marginBottom: 6 },
  bodyText: { fontSize: 13, fontFamily: TAXI_UI_TOKENS.fontFamily, marginTop: 4 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  chatBox: { marginTop: 12 },
  ratingBox: { marginTop: 12 },
  errorText: { fontSize: 13, fontFamily: TAXI_UI_TOKENS.fontFamily, marginTop: 6 },
});
