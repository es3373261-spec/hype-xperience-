import React, { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  CatalogManager,
  CreateListingInput,
  calculateAllyCommissionInfo,
} from '../../catalog/CatalogManager';
import { ClubService } from '../../club/ClubService';
import { AuthService } from '../../auth/AuthService';
import { HypeControlService } from '../../control/hypeControlService';
import {
  maestroDarkTheme,
  maestroLightTheme,
  typographyTokens,
  glassmorphismTokens,
  themeTokens,
} from '../../theme/tokens';
import { useLiquidGlassTheme } from '../../theme/liquidGlass';
import {
  Ally,
  AllyCategory,
  Listing,
  ListingPricedDate,
} from '../../types/catalog';
import { VerifiedReview } from '../../types/booking';
import { Order } from '../../types/club';
import { User, UserAccount } from '../../types/user';
import { LiquidGlassCard, PrimaryButton } from '../components/LiquidGlassCard';

// ---------------------------------------------------------------------------
// Design v6 Tokens & Constants
// ---------------------------------------------------------------------------

export const ALLY_DESIGN_TOKENS = {
  darkBackground: maestroDarkTheme.background, // #0B0B0E
  darkAccent: maestroDarkTheme.accent, // #8E8E93
  lightAccent: maestroLightTheme.accent, // #6E6E73
  goldColor: themeTokens.calendar.bookingColor, // #d4af37 for prices & stars
  fontFamily: typographyTokens.appFontFamily, // Montserrat
  liquidGlassBlur: glassmorphismTokens.backdropFilter, // blur(16px)
} as const;

export const ALLY_QUESTIONNAIRE_PROMPT = '¿Qué tipo de aliado eres?';
export const ALLY_CHANGE_ROLE_LABEL = 'Cambiar tipo de aliado';

/**
 * Admin / Concierge areas are NEVER shown or offered in AllyDashboardScreen.
 */
export const ADMIN_AREA_LABELS = [
  'Concierge',
  'Admin',
  'Despacho en vivo',
  'Cuentas registradas',
  'Admin Hype',
] as const;

export type AllyOnboardingRoleId =
  | 'restaurante'
  | 'bar_club'
  | 'alojamiento'
  | 'experiencias_tours'
  | 'transporte';

export interface AllyOnboardingRoleOption {
  id: AllyOnboardingRoleId;
  label: string;
  allyCategory: AllyCategory;
  question1: string;
  question2: string;
  tools: string[];
}

export const ALLY_ONBOARDING_ROLES: readonly AllyOnboardingRoleOption[] = [
  {
    id: 'restaurante',
    label: 'Restaurante',
    allyCategory: 'venue',
    question1: '¿Cuál es tu dirección o zona en Acapulco?',
    question2: '¿Cuál es tu horario de servicio?',
    tools: ['Hoy', 'Anuncios', 'Mi oferta', 'Cocina', 'Mesas', 'Avisos', 'Analítica', 'Reseñas'],
  },
  {
    id: 'bar_club',
    label: 'Bar/Club',
    allyCategory: 'venue',
    question1: '¿Dónde está ubicado tu venue o club?',
    question2: '¿Cuál es tu horario nocturno y política de mesas?',
    tools: ['Hoy', 'Anuncios', 'Mi oferta', 'Cocina', 'Mesas', 'Avisos', 'Analítica', 'Reseñas'],
  },
  {
    id: 'alojamiento',
    label: 'Alojamiento',
    allyCategory: 'accommodation',
    question1: '¿Cuál es la ubicación aproximada de la propiedad?',
    question2: '¿Cuál es el horario de check-in y check-out?',
    tools: ['Hoy', 'Anuncios', 'Mi oferta', 'Calendario', 'Avisos', 'Analítica', 'Reseñas'],
  },
  {
    id: 'experiencias_tours',
    label: 'Experiencias y Tours',
    allyCategory: 'tour',
    question1: '¿Cuál es el punto de salida o muelle?',
    question2: '¿Cuál es el cupo máximo por horario?',
    tools: ['Hoy', 'Anuncios', 'Mi oferta', 'Itinerario', 'Avisos', 'Analítica', 'Reseñas'],
  },
  {
    id: 'transporte',
    label: 'Transporte',
    allyCategory: 'transport',
    question1: '¿Qué categoría de vehículo operas (Go / Confort / by Pro)?',
    question2: '¿Cuál es el año y placas de tu vehículo?',
    tools: ['Hoy', 'Anuncios', 'Mi oferta', 'Viajes', 'Avisos', 'Analítica', 'Reseñas'],
  },
] as const;

export interface AllyOnboardingDraft {
  roleId: AllyOnboardingRoleId;
  businessName: string;
  answer1: string;
  answer2: string;
}

export interface AllyNotificationItem {
  id: string;
  recipientUid: string;
  type: 'reserva_nueva' | 'resena_nueva' | 'saldo_bajo' | 'llamada_mesero';
  message: string;
  read: boolean;
  createdAt: string;
}

export interface AllyAnalyticsSummary {
  isEmpty: boolean;
  totalOrders: number;
  totalRevenueMxn: number;
  netRevenueMxn: number;
  commissionRate: number;
  topItems: Array<{ name: string; quantity: number; revenueMxn: number }>;
  peakHours: Array<{ hour: string; count: number }>;
}

// ---------------------------------------------------------------------------
// Pure Helpers / Service Adapters (Tested in t12_ui_ally_dashboard.test.ts)
// ---------------------------------------------------------------------------

export function getAllyToolsForRole(roleId: AllyOnboardingRoleId): string[] {
  const role = ALLY_ONBOARDING_ROLES.find((r) => r.id === roleId);
  return role ? [...role.tools] : ['Hoy', 'Anuncios', 'Mi oferta', 'Avisos', 'Analítica', 'Reseñas'];
}

export function createAllyOnboardingDraft(roleId: AllyOnboardingRoleId): AllyOnboardingDraft {
  return {
    roleId,
    businessName: '',
    answer1: '',
    answer2: '',
  };
}

export async function submitAllyOnboarding(
  catalog: CatalogManager,
  account: UserAccount,
  draft: AllyOnboardingDraft
): Promise<Ally> {
  const roleConfig =
    ALLY_ONBOARDING_ROLES.find((r) => r.id === draft.roleId) || ALLY_ONBOARDING_ROLES[0];
  const businessName = draft.businessName.trim() || account.display_name;

  return catalog.registerAlly(account, {
    ally_category: roleConfig.allyCategory,
    ally_subcategory: roleConfig.id,
    profile: {
      business_name: businessName,
      avatar_url: 'assets/ally_default.jpg',
      description: `${roleConfig.label} · ${draft.answer1 || 'Acapulco'} · ${draft.answer2 || '24/7'}`,
      location: {
        lat: 16.8531,
        lng: -99.8237,
        address: draft.answer1 || 'Acapulco, Guerrero',
      },
      languages: ['es'],
      gallery_photos: ['assets/ally_cover.jpg'],
    },
    payout_config: {
      payout_method: 'spei_manual',
      spei_clabe_last4: account.bank?.clabeLast4 || '0000',
      spei_beneficiary_name: account.bank?.titular || businessName,
      pending_payout_balance_mxn: 0,
      driver_commission_pool_mxn: 0,
    },
    vertical_config:
      roleConfig.allyCategory === 'venue'
        ? {
            venue: {
              requires_mandatory_bottle: false,
              supports_allergies_alert: true,
              menu_items: [],
            },
          }
        : {},
  });
}

export function addPricedDateToListing(
  listing: Listing,
  pricedDate: ListingPricedDate
): Listing {
  const exists = listing.pricedDates.some((d) => d.date === pricedDate.date);
  const nextDates = exists
    ? listing.pricedDates.map((d) => (d.date === pricedDate.date ? pricedDate : d))
    : [...listing.pricedDates, pricedDate];
  return {
    ...listing,
    pricedDates: nextDates,
  };
}

export async function createAndPublishAllyListing(
  catalog: CatalogManager,
  account: UserAccount,
  input: CreateListingInput
): Promise<{
  listing: Listing;
  publishResult: { published: boolean; status: Listing['status']; missing: string[] };
}> {
  const listing = await catalog.createListing(account, input);
  const publishResult = await catalog.publishListing(listing.id);
  const updatedListing =
    publishResult.published
      ? { ...listing, status: 'publicado' as const }
      : listing;
  return { listing: updatedListing, publishResult };
}

export function buildAllyNotificationsFeed(
  allyOwnerUid: string,
  allNotifications: AllyNotificationItem[]
): { unreadCount: number; items: AllyNotificationItem[] } {
  const scoped = allNotifications
    .filter((n) => n.recipientUid === allyOwnerUid)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const unreadCount = scoped.filter((n) => !n.read).length;
  return { unreadCount, items: scoped };
}

export function buildAllyAnalyticsSummary(params: {
  account: UserAccount;
  clubService?: ClubService;
  providerId?: string;
  allyActivatedAt?: string;
  referenceDate?: Date;
}): AllyAnalyticsSummary {
  const { account, clubService, providerId, allyActivatedAt, referenceDate } = params;
  const commissionInfo = calculateAllyCommissionInfo(
    allyActivatedAt || account.created_at || new Date().toISOString(),
    referenceDate
  );

  if (!clubService || !providerId) {
    return {
      isEmpty: true,
      totalOrders: 0,
      totalRevenueMxn: 0,
      netRevenueMxn: 0,
      commissionRate: commissionInfo.rate,
      topItems: [],
      peakHours: [],
    };
  }

  const ownerUser: User = {
    id: account.uid,
    nombre: account.display_name,
    email: account.email,
    telefono: account.phone,
    rol: 'alimentos_bebidas',
    tema: account.theme === 'light' ? 'claro' : 'oscuro',
    bank: account.bank || { clabeLast4: '0000', titular: account.display_name },
  };

  let orders: Order[] = [];
  try {
    orders = clubService.getClubOrders(ownerUser, providerId);
  } catch {
    orders = [];
  }

  if (orders.length === 0) {
    return {
      isEmpty: true,
      totalOrders: 0,
      totalRevenueMxn: 0,
      netRevenueMxn: 0,
      commissionRate: commissionInfo.rate,
      topItems: [],
      peakHours: [],
    };
  }

  let totalRevenueMxn = 0;
  const itemTotals = new Map<string, { name: string; quantity: number; revenueMxn: number }>();
  const hourBuckets = new Map<string, number>();

  for (const order of orders) {
    totalRevenueMxn += order.totalMXN;
    const hourKey = `${String(new Date(order.fecha).getUTCHours()).padStart(2, '0')}:00`;
    hourBuckets.set(hourKey, (hourBuckets.get(hourKey) || 0) + 1);

    for (const item of order.items) {
      const existing = itemTotals.get(item.nombre) || {
        name: item.nombre,
        quantity: 0,
        revenueMxn: 0,
      };
      existing.quantity += item.cantidad;
      existing.revenueMxn += item.subtotalMXN;
      itemTotals.set(item.nombre, existing);
    }
  }

  // PENDIENTE DE PEDRO (spec §15): §15.13 redondeo del precio final con comisión (peso entero vs $5) y desglose por platillo vs pedido.
  const netRevenueMxn = Math.round(totalRevenueMxn * commissionInfo.netRate * 100) / 100;

  const topItems = Array.from(itemTotals.values()).sort((a, b) => b.quantity - a.quantity);
  const peakHours = Array.from(hourBuckets.entries())
    .map(([hour, count]) => ({ hour, count }))
    .sort((a, b) => b.count - a.count);

  return {
    isEmpty: false,
    totalOrders: orders.length,
    totalRevenueMxn,
    netRevenueMxn,
    commissionRate: commissionInfo.rate,
    topItems,
    peakHours,
  };
}

export function replyToAllyReview(
  controlService: HypeControlService,
  account: UserAccount,
  reviewId: string,
  replyText: string
): VerifiedReview {
  const allyUser: User = {
    id: account.uid,
    nombre: account.display_name,
    email: account.email,
    telefono: account.phone,
    rol: 'alimentos_bebidas',
    tema: account.theme === 'light' ? 'claro' : 'oscuro',
    bank: account.bank || { clabeLast4: '0000', titular: account.display_name },
  };
  return controlService.replyToReview(allyUser, reviewId, replyText);
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export interface AllyDashboardScreenProps {
  account: UserAccount;
  catalog?: CatalogManager;
  clubService?: ClubService;
  authService?: AuthService;
  controlService?: HypeControlService;
  providerId?: string;
  initialRoleId?: AllyOnboardingRoleId;
  notifications?: AllyNotificationItem[];
  reviews?: VerifiedReview[];
}

export const AllyDashboardScreen: React.FC<AllyDashboardScreenProps> = ({
  account,
  catalog: externalCatalog,
  clubService,
  controlService,
  providerId,
  initialRoleId,
  notifications = [],
  reviews = [],
}) => {
  const { theme } = useLiquidGlassTheme();
  const catalog = useMemo(() => externalCatalog || new CatalogManager(), [externalCatalog]);

  const [selectedRoleId, setSelectedRoleId] = useState<AllyOnboardingRoleId | null>(
    initialRoleId || null
  );
  const [onboardingComplete, setOnboardingComplete] = useState<boolean>(Boolean(initialRoleId));
  const [draft, setDraft] = useState<AllyOnboardingDraft>(() =>
    createAllyOnboardingDraft(initialRoleId || 'restaurante')
  );
  const [registeredAlly, setRegisteredAlly] = useState<Ally | null>(null);

  const tools = useMemo(
    () => (selectedRoleId ? getAllyToolsForRole(selectedRoleId) : []),
    [selectedRoleId]
  );
  const [activeTab, setActiveTab] = useState<string>('Hoy');

  // Listings state
  const [listings, setListings] = useState<Listing[]>([]);
  const [listingTitle, setListingTitle] = useState('');
  const [listingPrice, setListingPrice] = useState('350');
  const [listingDate, setListingDate] = useState('');
  const [listingFeedback, setListingFeedback] = useState<string | null>(null);

  // Offer editor state
  const [offerPriceInput, setOfferPriceInput] = useState('350');
  const [offerStatus, setOfferStatus] = useState<string | null>(null);

  // Review reply state
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [localReviews, setLocalReviews] = useState<VerifiedReview[]>(reviews);

  const notificationsFeed = useMemo(
    () => buildAllyNotificationsFeed(account.uid, notifications),
    [account.uid, notifications]
  );

  const analyticsSummary = useMemo(
    () =>
      buildAllyAnalyticsSummary({
        account,
        clubService,
        providerId,
        allyActivatedAt: registeredAlly?.ally_activated_at,
      }),
    [account, clubService, providerId, registeredAlly?.ally_activated_at]
  );

  const activeAccent = theme.isDark
    ? ALLY_DESIGN_TOKENS.darkAccent
    : ALLY_DESIGN_TOKENS.lightAccent;

  const handleSelectRole = (roleId: AllyOnboardingRoleId) => {
    setSelectedRoleId(roleId);
    setDraft(createAllyOnboardingDraft(roleId));
    setActiveTab('Hoy');
  };

  const handleCompleteOnboarding = async () => {
    if (!selectedRoleId) return;
    const ally = await submitAllyOnboarding(catalog, account, draft);
    setRegisteredAlly(ally);
    setOnboardingComplete(true);
    setActiveTab('Hoy');
  };

  const handleChangeAllyType = () => {
    // Re-runs questionnaire without mixing tools
    setOnboardingComplete(false);
    setSelectedRoleId(null);
    setActiveTab('Hoy');
  };

  const handleCreateListing = async () => {
    const roleConfig =
      ALLY_ONBOARDING_ROLES.find((r) => r.id === selectedRoleId) || ALLY_ONBOARDING_ROLES[0];
    const allyId = registeredAlly?.allyId || `ally_${account.uid}`;
    const priceNum = Number(listingPrice) || 0;
    const pricedDates: ListingPricedDate[] = listingDate.trim()
      ? [{ date: listingDate.trim(), priceMxn: priceNum }]
      : [];

    const { listing, publishResult } = await createAndPublishAllyListing(catalog, account, {
      allyId,
      category: roleConfig.allyCategory,
      title: listingTitle.trim() || 'Nuevo Anuncio',
      description: 'Servicio disponible en Acapulco',
      photos: ['assets/listing_default.jpg'],
      priceMxn: priceNum,
      pricedDates,
    });

    setListings((prev) => [listing, ...prev]);
    if (publishResult.published) {
      setListingFeedback('Anuncio publicado en el catálogo.');
    } else {
      setListingFeedback(`En progreso: ${publishResult.missing.join(' · ')}`);
    }
  };

  const handleSaveOffer = async () => {
    if (!registeredAlly) {
      setOfferStatus('Completa el alta de aliado para guardar cambios.');
      return;
    }
    const priceNum = Number(offerPriceInput);
    await catalog.updateAllyProfileAndOffer(account, registeredAlly.allyId, {
      priceMxn: Number.isFinite(priceNum) ? priceNum : undefined,
    });
    setOfferStatus('Perfil y oferta actualizados 24/7.');
  };

  const handleReplyReview = (reviewId: string) => {
    const text = (replyDrafts[reviewId] || '').trim();
    if (!text) return;
    if (controlService) {
      const updated = replyToAllyReview(controlService, account, reviewId, text);
      setLocalReviews((prev) => prev.map((r) => (r.id === reviewId ? updated : r)));
    } else {
      setLocalReviews((prev) =>
        prev.map((r) => (r.id === reviewId ? { ...r, allyReply: text } : r))
      );
    }
  };

  // First-entry Onboarding Questionnaire
  if (!onboardingComplete) {
    const currentRole = ALLY_ONBOARDING_ROLES.find((r) => r.id === selectedRoleId);
    return (
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { backgroundColor: theme.isDark ? ALLY_DESIGN_TOKENS.darkBackground : theme.background },
        ]}
      >
        <LiquidGlassCard elevated style={styles.card}>
          <Text style={[styles.badge, { color: activeAccent }]}>ALTA DE ALIADO</Text>
          <Text style={[styles.heading, { color: theme.textPrimary }]}>
            {ALLY_QUESTIONNAIRE_PROMPT}
          </Text>
          <Text style={[styles.body, { color: theme.textSecondary }]}>
            Elige tu rol para abrir únicamente las herramientas de tu negocio.
          </Text>

          <View style={styles.tabRow}>
            {ALLY_ONBOARDING_ROLES.map((role) => {
              const selected = selectedRoleId === role.id;
              return (
                <TouchableOpacity
                  key={role.id}
                  onPress={() => handleSelectRole(role.id)}
                  style={[
                    styles.tabChip,
                    {
                      backgroundColor: selected ? activeAccent : theme.glassSurface,
                      borderColor: selected ? activeAccent : theme.glassBorder,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.tabText,
                      { color: selected ? '#FFFFFF' : theme.textPrimary },
                    ]}
                  >
                    {role.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {currentRole && (
            <View style={styles.formBlock}>
              <Text style={[styles.label, { color: theme.textPrimary }]}>Nombre del negocio</Text>
              <TextInput
                value={draft.businessName}
                onChangeText={(text) => setDraft((d) => ({ ...d, businessName: text }))}
                placeholder={account.display_name}
                placeholderTextColor={theme.textSecondary}
                style={[styles.input, { color: theme.textPrimary, borderColor: theme.glassBorder }]}
              />

              <Text style={[styles.label, { color: theme.textPrimary }]}>
                {currentRole.question1}
              </Text>
              <TextInput
                value={draft.answer1}
                onChangeText={(text) => setDraft((d) => ({ ...d, answer1: text }))}
                placeholder="Tu respuesta"
                placeholderTextColor={theme.textSecondary}
                style={[styles.input, { color: theme.textPrimary, borderColor: theme.glassBorder }]}
              />

              <Text style={[styles.label, { color: theme.textPrimary }]}>
                {currentRole.question2}
              </Text>
              <TextInput
                value={draft.answer2}
                onChangeText={(text) => setDraft((d) => ({ ...d, answer2: text }))}
                placeholder="Tu respuesta"
                placeholderTextColor={theme.textSecondary}
                style={[styles.input, { color: theme.textPrimary, borderColor: theme.glassBorder }]}
              />

              <PrimaryButton label="Abrir mi panel de aliado" onPress={handleCompleteOnboarding} />
            </View>
          )}
        </LiquidGlassCard>
      </ScrollView>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scroll,
        { backgroundColor: theme.isDark ? ALLY_DESIGN_TOKENS.darkBackground : theme.background },
      ]}
    >
      <View style={styles.headerRow}>
        <View>
          <Text style={[styles.heading, { color: theme.textPrimary }]}>
            Panel de Aliado · {registeredAlly?.profile.business_name || account.display_name}
          </Text>
          <Text style={[styles.body, { color: theme.textSecondary }]}>
            Avisos sin leer: {notificationsFeed.unreadCount}
          </Text>
        </View>
        <TouchableOpacity
          onPress={handleChangeAllyType}
          style={[styles.changeRoleButton, { borderColor: activeAccent }]}
        >
          <Text style={[styles.tabText, { color: theme.textPrimary }]}>
            {ALLY_CHANGE_ROLE_LABEL}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Role-scoped tool tabs (NEVER shows Admin / Concierge) */}
      <View style={styles.tabRow}>
        {tools.map((tab) => {
          const active = activeTab === tab;
          return (
            <TouchableOpacity
              key={tab}
              onPress={() => setActiveTab(tab)}
              style={[
                styles.tabChip,
                {
                  backgroundColor: active ? activeAccent : theme.glassSurface,
                  borderColor: active ? activeAccent : theme.glassBorder,
                },
              ]}
            >
              <Text style={[styles.tabText, { color: active ? '#FFFFFF' : theme.textPrimary }]}>
                {tab}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {activeTab === 'Anuncios' && (
        <LiquidGlassCard elevated style={styles.card}>
          <Text style={[styles.badge, { color: activeAccent }]}>PUERTA DE PUBLICACIÓN</Text>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>
            Anuncios y Disponibilidad
          </Text>
          <Text style={[styles.body, { color: theme.textSecondary }]}>
            Un anuncio requiere al menos una fecha con precio en su calendario para publicarse.
          </Text>
          <TextInput
            value={listingTitle}
            onChangeText={setListingTitle}
            placeholder="Título del anuncio"
            placeholderTextColor={theme.textSecondary}
            style={[styles.input, { color: theme.textPrimary, borderColor: theme.glassBorder }]}
          />
          <TextInput
            value={listingPrice}
            onChangeText={setListingPrice}
            placeholder="Precio MXN"
            placeholderTextColor={theme.textSecondary}
            style={[styles.input, { color: theme.textPrimary, borderColor: theme.glassBorder }]}
          />
          <TextInput
            value={listingDate}
            onChangeText={setListingDate}
            placeholder="Fecha con precio (YYYY-MM-DD)"
            placeholderTextColor={theme.textSecondary}
            style={[styles.input, { color: theme.textPrimary, borderColor: theme.glassBorder }]}
          />
          <PrimaryButton label="Crear y Publicar Anuncio" onPress={handleCreateListing} />
          {listingFeedback && (
            <Text style={[styles.body, { color: ALLY_DESIGN_TOKENS.goldColor }]}>
              {listingFeedback}
            </Text>
          )}
          {listings.map((item) => (
            <View key={item.id} style={styles.rowBetween}>
              <Text style={[styles.body, { color: theme.textPrimary }]}>
                {item.title} ({item.status})
              </Text>
              <Text style={[styles.goldValue, { color: ALLY_DESIGN_TOKENS.goldColor }]}>
                ${item.priceMxn} MXN
              </Text>
            </View>
          ))}
        </LiquidGlassCard>
      )}

      {activeTab === 'Avisos' && (
        <LiquidGlassCard elevated style={styles.card}>
          <Text style={[styles.badge, { color: activeAccent }]}>AVISOS DEL ALIADO</Text>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>
            Bandeja de Avisos ({notificationsFeed.unreadCount} sin leer)
          </Text>
          {notificationsFeed.items.length === 0 ? (
            <Text style={[styles.body, { color: theme.textSecondary }]}>
              Sin avisos nuevos por el momento.
            </Text>
          ) : (
            notificationsFeed.items.map((n) => (
              <View key={n.id} style={styles.rowBetween}>
                <Text style={[styles.body, { color: theme.textPrimary }]}>{n.message}</Text>
                <Text style={[styles.badge, { color: activeAccent }]}>
                  {n.read ? 'Leído' : 'Nuevo'}
                </Text>
              </View>
            ))
          )}
        </LiquidGlassCard>
      )}

      {activeTab === 'Analítica' && (
        // PENDIENTE DE PEDRO (spec §15): §15.12 verificación en teléfono de Analítica y Avisos v11.
        <LiquidGlassCard elevated style={styles.card}>
          <Text style={[styles.badge, { color: activeAccent }]}>ANALÍTICA REAL</Text>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>
            Ingresos y Desempeño
          </Text>
          {analyticsSummary.isEmpty ? (
            <Text style={[styles.body, { color: theme.textSecondary }]}>
              Aún no hay pedidos ni reservas completadas para calcular analítica.
            </Text>
          ) : (
            <>
              <Text style={[styles.goldValue, { color: ALLY_DESIGN_TOKENS.goldColor }]}>
                Total: ${analyticsSummary.totalRevenueMxn} MXN · Neto: $
                {analyticsSummary.netRevenueMxn} MXN
              </Text>
              {analyticsSummary.topItems.map((it) => (
                <Text key={it.name} style={[styles.body, { color: theme.textPrimary }]}>
                  {it.name} × {it.quantity} (${it.revenueMxn} MXN)
                </Text>
              ))}
            </>
          )}
        </LiquidGlassCard>
      )}

      {activeTab === 'Reseñas' && (
        <LiquidGlassCard elevated style={styles.card}>
          <Text style={[styles.badge, { color: activeAccent }]}>RESEÑAS VERIFICADAS</Text>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>
            Calificaciones y Réplica Pública
          </Text>
          {localReviews.length === 0 ? (
            <Text style={[styles.body, { color: theme.textSecondary }]}>
              Aún no hay reseñas verificadas.
            </Text>
          ) : (
            localReviews.map((rev) => (
              <View key={rev.id} style={styles.formBlock}>
                <Text style={[styles.goldValue, { color: ALLY_DESIGN_TOKENS.goldColor }]}>
                  {'★'.repeat(Math.round(rev.rating))} ({rev.rating.toFixed(1)})
                </Text>
                <Text style={[styles.body, { color: theme.textPrimary }]}>{rev.comment}</Text>
                {rev.allyReply ? (
                  <Text style={[styles.body, { color: theme.textSecondary }]}>
                    Tu respuesta: {rev.allyReply}
                  </Text>
                ) : (
                  <>
                    <TextInput
                      value={replyDrafts[rev.id] || ''}
                      onChangeText={(txt) =>
                        setReplyDrafts((prev) => ({ ...prev, [rev.id]: txt }))
                      }
                      placeholder="Responder públicamente..."
                      placeholderTextColor={theme.textSecondary}
                      style={[
                        styles.input,
                        { color: theme.textPrimary, borderColor: theme.glassBorder },
                      ]}
                    />
                    <PrimaryButton
                      label="Publicar respuesta"
                      onPress={() => handleReplyReview(rev.id)}
                    />
                  </>
                )}
              </View>
            ))
          )}
        </LiquidGlassCard>
      )}

      {activeTab !== 'Anuncios' &&
        activeTab !== 'Avisos' &&
        activeTab !== 'Analítica' &&
        activeTab !== 'Reseñas' && (
          // PENDIENTE DE PEDRO (spec §15): §15.11 confirmar tope de 8 MB para video por platillo.
          <LiquidGlassCard elevated style={styles.card}>
            <Text style={[styles.badge, { color: activeAccent }]}>EDITOR TOTAL 24/7</Text>
            <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>
              {activeTab === 'Hoy'
                ? 'Reservas y sub-reservas de hoy'
                : `Gestión de ${activeTab}`}
            </Text>
            <Text style={[styles.body, { color: theme.textSecondary }]}>
              Edita precios, menú con IVA, horarios y disponibilidad en cualquier momento.
            </Text>
            <TextInput
              value={offerPriceInput}
              onChangeText={setOfferPriceInput}
              placeholder="Precio base MXN"
              placeholderTextColor={theme.textSecondary}
              style={[styles.input, { color: theme.textPrimary, borderColor: theme.glassBorder }]}
            />
            <PrimaryButton label="Editar Perfil y Oferta" onPress={handleSaveOffer} />
            {offerStatus && (
              <Text style={[styles.body, { color: ALLY_DESIGN_TOKENS.goldColor }]}>
                {offerStatus}
              </Text>
            )}
          </LiquidGlassCard>
        )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: {
    padding: 16,
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  heading: {
    fontFamily: ALLY_DESIGN_TOKENS.fontFamily,
    fontSize: 20,
    fontWeight: '700',
  },
  changeRoleButton: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  tabRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tabChip: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  tabText: {
    fontFamily: ALLY_DESIGN_TOKENS.fontFamily,
    fontSize: 12,
    fontWeight: '600',
  },
  card: {
    gap: 10,
  },
  formBlock: {
    gap: 8,
    marginTop: 6,
  },
  label: {
    fontFamily: ALLY_DESIGN_TOKENS.fontFamily,
    fontSize: 12,
    fontWeight: '600',
  },
  input: {
    fontFamily: ALLY_DESIGN_TOKENS.fontFamily,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
  },
  badge: {
    fontFamily: ALLY_DESIGN_TOKENS.fontFamily,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  cardTitle: {
    fontFamily: ALLY_DESIGN_TOKENS.fontFamily,
    fontSize: 16,
    fontWeight: '700',
  },
  body: {
    fontFamily: ALLY_DESIGN_TOKENS.fontFamily,
    fontSize: 13,
    lineHeight: 19,
  },
  goldValue: {
    fontFamily: ALLY_DESIGN_TOKENS.fontFamily,
    fontSize: 14,
    fontWeight: '700',
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});
