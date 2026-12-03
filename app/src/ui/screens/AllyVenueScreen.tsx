import React, { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { CatalogManager } from '../../catalog/CatalogManager';
import { ClubService } from '../../club/ClubService';
import { HypeControlService } from '../../control/hypeControlService';
import { useLiquidGlassTheme } from '../../theme/liquidGlass';
import {
  glassmorphismTokens,
  maestroDarkTheme,
  maestroLightTheme,
  themeTokens,
  typographyTokens,
} from '../../theme/tokens';
import { Booking, RestaurantPreOrder } from '../../types/booking';
import { VenueMenuItem } from '../../types/catalog';
import { Order } from '../../types/club';
import { User, UserAccount } from '../../types/user';
import { LiquidGlassCard, PrimaryButton } from '../components/LiquidGlassCard';

export const MAX_DISH_MEDIA_BYTES = 8 * 1024 * 1024; // 8 MB

export const VENUE_ALLERGY_OPTIONS = [
  'Sin alergias',
  'Mariscos',
  'Nueces',
  'Gluten',
  'Lácteos',
  'Huevo',
] as const;

export const ALLY_VENUE_DESIGN_TOKENS = {
  backgroundDark: themeTokens.colors.background, // #0B0B0E
  accentDark: maestroDarkTheme.accent, // #8E8E93
  accentLight: maestroLightTheme.accent, // #6E6E73
  goldPriceAndStars: themeTokens.calendar.bookingColor, // #d4af37
  fontFamily: typographyTokens.appFontFamily, // Montserrat
  liquidGlassBlur: glassmorphismTokens.backdropFilter, // blur(16px)
} as const;

export type VenueLanguage = 'es' | 'en';
export type AllyVenueTab = 'carta' | 'cocina' | 'mesas' | 'escaner';

export interface DishMediaAttachment {
  uri: string;
  type: 'photo' | 'video';
  sizeBytes: number;
  fileName?: string;
}

export interface TableSplitResult {
  totalMxn: number;
  diners: number;
  perPersonMxn: number;
  remainderMxn: number;
}

export interface VenueTableSlot {
  label: string;
  capacity: number;
  turn?: string;
}

export interface AllyVenueScreenProps {
  account: UserAccount;
  legacyUser: User;
  allyId: string;
  allyName?: string;
  clubId?: string;
  clubService: ClubService;
  hypeControlService: HypeControlService;
  catalogManager?: CatalogManager;
  initialLanguage?: VenueLanguage;
  initialTableQr?: string;
  preOrders?: RestaurantPreOrder[];
  tables?: VenueTableSlot[];
}

export function getVenueCopy(lang: VenueLanguage) {
  if (lang === 'en') {
    return {
      digitalMenu: 'Digital Menu',
      kitchen: 'Kitchen',
      tablesAndTurns: 'Tables & Turns',
      staffScanner: 'Staff QR Scanner',
      tableContext: (mesa: string) => `You are at table ${mesa}`,
      noTableContext: 'No table QR scanned yet',
      emptyMenu: 'No dishes registered in the real catalog menu yet.',
      allergyTitle: 'Mandatory allergy selector',
      allergyConfirm: 'Confirm table booking & allergies',
      mediaTitle: 'Dish photo / video (max 8 MB)',
      mediaValid: 'Media attached within 8 MB limit.',
      mediaLimitError: 'File exceeds the 8 MB limit for dish photo/video.',
      kitchenEmpty: 'No pre-orders in kitchen queue.',
      markReady: 'Mark ready for arrival',
      confirmArrival: 'Deliver at table',
      splitBill: 'Split bill',
      closeTicket: 'Close ticket & release payout',
      staffOnlyNotice: 'Staff Mode: QR scanner scoped strictly to your assigned ally.',
      scanPlaceholder: 'hype://ticket/HYPE-XXXXXX',
      scanButton: 'Validate QR Ticket',
      ivaIncluded: 'VAT included',
    };
  }

  return {
    digitalMenu: 'Carta digital',
    kitchen: 'Cocina',
    tablesAndTurns: 'Mesas y turnos',
    staffScanner: 'Escáner QR Staff',
    tableContext: (mesa: string) => `Estás en la mesa ${mesa}`,
    noTableContext: 'Sin QR de mesa escaneado',
    emptyMenu: 'No hay platillos registrados en la carta real del catálogo.',
    allergyTitle: 'Selector de alergias obligatorio',
    allergyConfirm: 'Confirmar mesa y alergias',
    mediaTitle: 'Foto o video de platillo (máx. 8 MB)',
    mediaValid: 'Archivo adjunto dentro del límite de 8 MB.',
    mediaLimitError: 'El archivo supera el límite de 8 MB para foto o video de platillo.',
    kitchenEmpty: 'Sin pre-pedidos en cocina.',
    markReady: 'Marcar listo para llegada',
    confirmArrival: 'Entregado en mesa',
    splitBill: 'Dividir cuenta',
    closeTicket: 'Cerrar cuenta y liberar pago',
    staffOnlyNotice: 'Modo Staff: escáner QR limitado únicamente a tu aliado asignado.',
    scanPlaceholder: 'hype://ticket/HYPE-XXXXXX',
    scanButton: 'Validar Ticket QR',
    ivaIncluded: 'IVA incluido',
  };
}

export function parseTableQrContext(qrPayload?: string): string | null {
  if (!qrPayload || !qrPayload.trim()) {
    return null;
  }
  const trimmed = qrPayload.trim();
  if (trimmed.startsWith('hype://table/')) {
    const tableName = trimmed.slice('hype://table/'.length).trim();
    return tableName || null;
  }
  return trimmed;
}

export function validateDishMediaSize(media: DishMediaAttachment): {
  valid: boolean;
  error?: string;
} {
  if (!media.uri || media.sizeBytes <= 0) {
    return { valid: false, error: 'Archivo de media inválido.' };
  }
  // PENDIENTE DE PEDRO (spec §15): Confirmar si los videos > 8 MB se comprimen en cliente o se rechazan directo.
  if (media.sizeBytes > MAX_DISH_MEDIA_BYTES) {
    return {
      valid: false,
      error: 'El archivo supera el límite permitido de 8 MB para foto o video.',
    };
  }
  return { valid: true };
}

export function loadRealVenueMenu(params: {
  clubId?: string;
  clubService: ClubService;
  catalogManager?: CatalogManager;
  allyName?: string;
}): VenueMenuItem[] {
  const items: VenueMenuItem[] = [];

  if (params.clubId) {
    const clubDrinks = params.clubService.getClubMenu(params.clubId);
    for (const drink of clubDrinks) {
      if (!drink.disponible) continue;
      items.push({
        id: drink.id,
        name: drink.nombre,
        category: drink.categoria,
        price_mxn: drink.precioMXN,
        // PENDIENTE DE PEDRO (spec §15): Confirmar si precios de carta incluyen IVA (16%) en todos los venues o solo en Mariscos Rulo's.
        iva_included: true,
        image_url: drink.foto,
      });
    }
  }

  if (params.catalogManager && params.allyName) {
    const ally = params.catalogManager.getAllyByName(params.allyName);
    const venueMenu = ally?.vertical_config?.venue?.menu_items;
    if (Array.isArray(venueMenu)) {
      for (const dish of venueMenu) {
        if (!items.some((existing) => existing.id === dish.id)) {
          items.push({ ...dish });
        }
      }
    }
  }

  return items;
}

export function submitVenueBookingWithAllergy(
  hypeControlService: HypeControlService,
  params: {
    explorerId: string;
    hostId: string;
    listingId: string;
    allergiesSelection: string;
    fecha: string;
    hora: string;
    personas: number;
    priceMxn: number;
  }
): Booking {
  return hypeControlService.createListingBooking({
    ...params,
    isVenue: true,
  });
}

export function splitTableBill(totalMxn: number, diners: number): TableSplitResult {
  const safeDiners = Math.max(1, Math.floor(diners));
  const safeTotal = Math.max(0, totalMxn);
  // PENDIENTE DE PEDRO (spec §15): Confirmar regla de redondeo y propina sugerida al dividir cuenta en mesa.
  const perPersonMxn = Math.round((safeTotal / safeDiners) * 100) / 100;
  const remainderMxn = Math.round((safeTotal - perPersonMxn * safeDiners) * 100) / 100;
  return {
    totalMxn: safeTotal,
    diners: safeDiners,
    perPersonMxn,
    remainderMxn,
  };
}

export function closeTableTicket(params: {
  clubService: ClubService;
  hypeControlService: HypeControlService;
  actorUser: User;
  clubId: string;
  allyId: string;
  orderId?: string;
  totalMxn: number;
  referenceId: string;
}): {
  order?: Order;
  payout: ReturnType<HypeControlService['triggerPostServicePayout']>;
} {
  let updatedOrder: Order | undefined;
  if (params.orderId) {
    updatedOrder = params.clubService.updateOrderStatus(
      params.actorUser,
      params.clubId,
      params.orderId,
      'entregado'
    );
  }

  const payout = params.hypeControlService.triggerPostServicePayout(
    params.allyId,
    params.totalMxn,
    {
      trigger: 'account_closed',
      referenceId: params.referenceId,
    }
  );

  return { order: updatedOrder, payout };
}

export function scanStaffQrScoped(params: {
  hypeControlService: HypeControlService;
  staffUser: User;
  ticketCode: string;
}) {
  return params.hypeControlService.scanTicketByStaff(params.staffUser, params.ticketCode);
}

export function isStaffOnlyView(account: UserAccount, legacyUser: User): boolean {
  if (legacyUser.rol === 'staff_club') {
    return true;
  }
  return account.roles.includes('staff') && !account.roles.includes('ally');
}

export const AllyVenueScreen: React.FC<AllyVenueScreenProps> = ({
  account,
  legacyUser,
  allyId,
  allyName,
  clubId,
  clubService,
  hypeControlService,
  catalogManager,
  initialLanguage = 'es',
  initialTableQr,
  preOrders = [],
  tables = [],
}) => {
  const { theme } = useLiquidGlassTheme();
  const staffOnly = isStaffOnlyView(account, legacyUser);

  const [language, setLanguage] = useState<VenueLanguage>(initialLanguage);
  const [activeTab, setActiveTab] = useState<AllyVenueTab>(staffOnly ? 'escaner' : 'carta');
  const [selectedAllergy, setSelectedAllergy] = useState<string>('Sin alergias');
  const [tableContext] = useState<string | null>(() => parseTableQrContext(initialTableQr));
  const [mediaStatus, setMediaStatus] = useState<string | null>(null);
  const [dinersCount, setDinersCount] = useState<number>(2);
  const [ticketCodeInput, setTicketCodeInput] = useState<string>('');
  const [scanResultMsg, setScanResultMsg] = useState<string | null>(null);
  const [localPreOrders, setLocalPreOrders] = useState<RestaurantPreOrder[]>(preOrders);

  const copy = getVenueCopy(language);
  const accentColor = theme.isDark
    ? ALLY_VENUE_DESIGN_TOKENS.accentDark
    : ALLY_VENUE_DESIGN_TOKENS.accentLight;
  const screenBg = theme.isDark ? ALLY_VENUE_DESIGN_TOKENS.backgroundDark : theme.background;

  const menuItems = useMemo(
    () =>
      loadRealVenueMenu({
        clubId,
        clubService,
        catalogManager,
        allyName,
      }),
    [clubId, clubService, catalogManager, allyName]
  );

  const clubOrders: Order[] = useMemo(() => {
    if (staffOnly || !clubId) {
      return [];
    }
    try {
      return clubService.getClubOrders(legacyUser, clubId);
    } catch {
      return [];
    }
  }, [staffOnly, clubId, clubService, legacyUser]);

  const activeTotalMxn = useMemo(
    () => clubOrders.reduce((sum, ord) => sum + ord.totalMXN, 0),
    [clubOrders]
  );
  const splitPreview = splitTableBill(activeTotalMxn, dinersCount);

  const availableTabs: Array<{ key: AllyVenueTab; label: string }> = staffOnly
    ? [{ key: 'escaner', label: copy.staffScanner }]
    : [
        { key: 'carta', label: copy.digitalMenu },
        { key: 'cocina', label: copy.kitchen },
        { key: 'mesas', label: copy.tablesAndTurns },
        { key: 'escaner', label: copy.staffScanner },
      ];

  const handleValidateSampleMedia = (sizeBytes: number) => {
    const check = validateDishMediaSize({
      uri: 'file:///dish-preview.jpg',
      type: 'photo',
      sizeBytes,
    });
    setMediaStatus(check.valid ? copy.mediaValid : check.error || copy.mediaLimitError);
  };

  const handleMarkPreOrderReady = (preOrderId: string) => {
    const updated = hypeControlService.markPreOrderReadyForArrival(legacyUser, preOrderId);
    setLocalPreOrders((prev) => prev.map((p) => (p.id === preOrderId ? updated : p)));
  };

  const handleScanQr = () => {
    try {
      const result = scanStaffQrScoped({
        hypeControlService,
        staffUser: legacyUser,
        ticketCode: ticketCodeInput,
      });
      setScanResultMsg(`Acceso autorizado: ${result.booking.serviceName}`);
    } catch (err: any) {
      setScanResultMsg(err?.message || 'Ticket inválido');
    }
  };

  return (
    <ScrollView
      contentContainerStyle={[styles.container, { backgroundColor: screenBg }]}
    >
      <View style={styles.headerRow}>
        <View>
          <Text style={[styles.heading, { color: theme.textPrimary }]}>
            {allyName || account.display_name}
          </Text>
          <Text style={[styles.subHeading, { color: accentColor }]}>
            {tableContext ? copy.tableContext(tableContext) : copy.noTableContext}
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => setLanguage((prev) => (prev === 'es' ? 'en' : 'es'))}
          style={[styles.langToggle, { borderColor: accentColor }]}
        >
          <Text style={[styles.langText, { color: theme.textPrimary }]}>
            {language.toUpperCase()}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.tabRow}>
        {availableTabs.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              onPress={() => setActiveTab(tab.key)}
              style={[
                styles.tabChip,
                {
                  backgroundColor: active ? accentColor : theme.glassSurface,
                  borderColor: active ? accentColor : theme.glassBorder,
                },
              ]}
            >
              <Text style={[styles.tabLabel, { color: theme.textPrimary }]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {activeTab === 'carta' && !staffOnly && (
        <LiquidGlassCard elevated style={styles.card}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
            {copy.digitalMenu}
          </Text>
          <Text style={[styles.label, { color: accentColor }]}>{copy.allergyTitle}</Text>
          <View style={styles.chipRow}>
            {VENUE_ALLERGY_OPTIONS.map((opt) => {
              const selected = selectedAllergy === opt;
              return (
                <TouchableOpacity
                  key={opt}
                  onPress={() => setSelectedAllergy(opt)}
                  style={[
                    styles.chip,
                    {
                      borderColor: selected
                        ? ALLY_VENUE_DESIGN_TOKENS.goldPriceAndStars
                        : theme.glassBorder,
                    },
                  ]}
                >
                  <Text style={[styles.chipText, { color: theme.textPrimary }]}>{opt}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={[styles.label, { color: accentColor }]}>{copy.mediaTitle}</Text>
          <PrimaryButton
            label="Validar foto/video (<= 8 MB)"
            onPress={() => handleValidateSampleMedia(2 * 1024 * 1024)}
          />
          {mediaStatus && (
            <Text style={[styles.bodyText, { color: theme.textSecondary }]}>
              {mediaStatus}
            </Text>
          )}

          {menuItems.length === 0 ? (
            <Text style={[styles.bodyText, { color: theme.textSecondary }]}>
              {copy.emptyMenu}
            </Text>
          ) : (
            menuItems.slice(0, 20).map((item) => (
              <View key={item.id} style={styles.menuRow}>
                <Text style={[styles.menuName, { color: theme.textPrimary }]}>
                  {item.name}
                </Text>
                <Text
                  style={[
                    styles.priceGold,
                    { color: ALLY_VENUE_DESIGN_TOKENS.goldPriceAndStars },
                  ]}
                >
                  ${item.price_mxn} MXN · {copy.ivaIncluded}
                </Text>
              </View>
            ))
          )}
        </LiquidGlassCard>
      )}

      {activeTab === 'cocina' && !staffOnly && (
        <LiquidGlassCard elevated style={styles.card}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
            {copy.kitchen}
          </Text>
          {localPreOrders.length === 0 ? (
            <Text style={[styles.bodyText, { color: theme.textSecondary }]}>
              {copy.kitchenEmpty}
            </Text>
          ) : (
            localPreOrders.map((po) => (
              <View key={po.id} style={styles.kitchenRow}>
                <Text style={[styles.menuName, { color: theme.textPrimary }]}>
                  Reserva #{po.bookingId} · {po.status}
                </Text>
                <Text style={[styles.bodyText, { color: ALLY_VENUE_DESIGN_TOKENS.goldPriceAndStars }]}>
                  Alergias: {po.allergies.join(', ')}
                </Text>
                {po.status === 'preparando' && (
                  <PrimaryButton
                    label={copy.markReady}
                    onPress={() => handleMarkPreOrderReady(po.id)}
                  />
                )}
              </View>
            ))
          )}
        </LiquidGlassCard>
      )}

      {activeTab === 'mesas' && !staffOnly && (
        <LiquidGlassCard elevated style={styles.card}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
            {copy.tablesAndTurns}
          </Text>
          {tables.map((t) => (
            <Text key={t.label} style={[styles.bodyText, { color: theme.textSecondary }]}>
              {t.label} · Cap. {t.capacity} {t.turn ? `(${t.turn})` : ''}
            </Text>
          ))}
          <Text style={[styles.label, { color: accentColor }]}>
            {copy.splitBill}: {dinersCount} personas — ${splitPreview.perPersonMxn} MXN c/u
          </Text>
          <View style={styles.chipRow}>
            {[2, 4, 6].map((n) => (
              <TouchableOpacity
                key={n}
                onPress={() => setDinersCount(n)}
                style={[styles.chip, { borderColor: accentColor }]}
              >
                <Text style={[styles.chipText, { color: theme.textPrimary }]}>{n}x</Text>
              </TouchableOpacity>
            ))}
          </View>
          {clubId && clubOrders[0] && (
            <PrimaryButton
              label={copy.closeTicket}
              onPress={() =>
                closeTableTicket({
                  clubService,
                  hypeControlService,
                  actorUser: legacyUser,
                  clubId,
                  allyId,
                  orderId: clubOrders[0].id,
                  totalMxn: clubOrders[0].totalMXN,
                  referenceId: clubOrders[0].id,
                })
              }
            />
          )}
        </LiquidGlassCard>
      )}

      {activeTab === 'escaner' && (
        <LiquidGlassCard elevated style={styles.card}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
            {copy.staffScanner}
          </Text>
          <Text style={[styles.bodyText, { color: theme.textSecondary }]}>
            {copy.staffOnlyNotice}
          </Text>
          <TextInput
            value={ticketCodeInput}
            onChangeText={setTicketCodeInput}
            placeholder={copy.scanPlaceholder}
            placeholderTextColor={accentColor}
            style={[styles.input, { color: theme.textPrimary, borderColor: theme.glassBorder }]}
          />
          <PrimaryButton label={copy.scanButton} onPress={handleScanQr} />
          {scanResultMsg && (
            <Text style={[styles.bodyText, { color: ALLY_VENUE_DESIGN_TOKENS.goldPriceAndStars }]}>
              {scanResultMsg}
            </Text>
          )}
        </LiquidGlassCard>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  heading: {
    fontFamily: ALLY_VENUE_DESIGN_TOKENS.fontFamily,
    fontSize: 20,
    fontWeight: '700',
  },
  subHeading: {
    fontFamily: ALLY_VENUE_DESIGN_TOKENS.fontFamily,
    fontSize: 12,
    marginTop: 2,
  },
  langToggle: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  langText: {
    fontFamily: ALLY_VENUE_DESIGN_TOKENS.fontFamily,
    fontSize: 12,
    fontWeight: '700',
  },
  tabRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tabChip: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  tabLabel: {
    fontFamily: ALLY_VENUE_DESIGN_TOKENS.fontFamily,
    fontSize: 12,
    fontWeight: '600',
  },
  card: {
    gap: 10,
  },
  sectionTitle: {
    fontFamily: ALLY_VENUE_DESIGN_TOKENS.fontFamily,
    fontSize: 16,
    fontWeight: '700',
  },
  label: {
    fontFamily: ALLY_VENUE_DESIGN_TOKENS.fontFamily,
    fontSize: 12,
    fontWeight: '600',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  chipText: {
    fontFamily: ALLY_VENUE_DESIGN_TOKENS.fontFamily,
    fontSize: 12,
  },
  bodyText: {
    fontFamily: ALLY_VENUE_DESIGN_TOKENS.fontFamily,
    fontSize: 13,
    lineHeight: 19,
  },
  menuRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  menuName: {
    fontFamily: ALLY_VENUE_DESIGN_TOKENS.fontFamily,
    fontSize: 13,
    fontWeight: '600',
  },
  priceGold: {
    fontFamily: ALLY_VENUE_DESIGN_TOKENS.fontFamily,
    fontSize: 13,
    fontWeight: '700',
  },
  kitchenRow: {
    gap: 6,
    paddingVertical: 8,
  },
  input: {
    fontFamily: ALLY_VENUE_DESIGN_TOKENS.fontFamily,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
  },
});
