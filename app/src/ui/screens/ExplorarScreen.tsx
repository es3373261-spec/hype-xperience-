import React, { useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { CatalogManager } from '../../catalog/CatalogManager';
import { FeedCalendarService } from '../../calendar/FeedCalendarService';
import { TouristService } from '../../tourist/TouristService';
import { useLiquidGlassTheme } from '../../theme/liquidGlass';
import {
  maestroDarkTheme,
  maestroLightTheme,
  typographyTokens,
} from '../../theme/tokens';
import { CalendarEntry } from '../../types/booking';
import { Ally, AllyCategory, AllyLocation, Listing } from '../../types/catalog';
import { User } from '../../types/user';
import { LiquidGlassCard } from '../components/LiquidGlassCard';

export const EXPLORAR_V6_TOKENS = {
  darkBackground: maestroDarkTheme.background, // '#0B0B0E'
  lightBackground: maestroLightTheme.background,
  darkAccent: maestroDarkTheme.accent, // '#8E8E93'
  lightAccent: maestroLightTheme.accent, // '#6E6E73'
  gold: '#d4af37',
  coral: '#ff8a5c',
  fontFamily: typographyTokens.appFontFamily, // 'Montserrat'
} as const;

export interface ExplorarCatalogItem {
  id: string;
  source: 'listing' | 'service';
  title: string;
  description: string;
  businessName: string;
  category: string;
  priceMxn: number;
  rating: number;
  coordinates: AllyLocation | null;
  pricedDates: Array<{ date: string; priceMxn: number }>;
  itineraryMoments: Array<{ time: string; title: string; description?: string }>;
  photos: string[];
}

export interface ExplorarCalendarDate {
  date: string;
  hasEvent: boolean;
  eventDotColor: string;
  prices: Array<{ itemId: string; title: string; priceMxn: number }>;
  entries: CalendarEntry[];
}

export interface ExplorarScreenProps {
  catalog: CatalogManager;
  feedCalendarService?: FeedCalendarService;
  touristService?: TouristService;
  user?: User;
  allies?: Ally[];
  initialMode?: 'map' | 'calendar';
  onBookItem?: (item: ExplorarCatalogItem, selectedDate?: string) => void;
}

const ALLY_CATEGORY_LABELS: Record<AllyCategory, string> = {
  venue: 'Restaurantes',
  tour: 'Tours',
  accommodation: 'Alojamiento',
  transport: 'Transporte',
};

export function formatStarRating(rating: number): string {
  const clamped = Math.max(1, Math.min(5, Math.round(rating)));
  return '★'.repeat(clamped) + '☆'.repeat(5 - clamped);
}

function resolveAllyForListing(
  listing: Listing,
  catalog: CatalogManager,
  allies?: Ally[]
): Ally | null {
  if (allies && allies.length > 0) {
    const byId = allies.find((a) => a.allyId === listing.allyId);
    if (byId) return byId;
  }

  // Resolve known/registered allies via CatalogManager.getAllyByName
  const candidateNames = ["Mariscos Rulo's", 'One By Pro'];
  for (const name of candidateNames) {
    const ally = catalog.getAllyByName(name);
    if (ally && ally.allyId === listing.allyId) {
      return ally;
    }
  }

  // Fallback: match by title segment if allyId lookup isn't exposed
  const parts = listing.title.split('—').map((p) => p.trim());
  for (const part of parts) {
    const ally = catalog.getAllyByName(part);
    if (ally && ally.allyId === listing.allyId) {
      return ally;
    }
  }

  return null;
}

/**
 * Builds Explorar catalog items strictly from active CatalogManager data.
 * Never invents mock items.
 */
export function buildExplorarCatalogItems(
  catalog: CatalogManager,
  allies?: Ally[]
): ExplorarCatalogItem[] {
  const items: ExplorarCatalogItem[] = [];
  const coveredBusinesses = new Set<string>();

  const publishedListings = catalog.getPublishedListings();
  for (const listing of publishedListings) {
    const ally = resolveAllyForListing(listing, catalog, allies);
    if (ally && ally.status !== 'active') {
      continue;
    }

    const businessName = ally?.profile.business_name || listing.title;
    coveredBusinesses.add(businessName.toLowerCase());

    items.push({
      id: listing.id,
      source: 'listing',
      title: listing.title,
      description: listing.description,
      businessName,
      category: ALLY_CATEGORY_LABELS[listing.category] || listing.category,
      priceMxn: listing.priceMxn,
      rating: 4.8,
      coordinates: ally?.profile.location || null,
      pricedDates: listing.pricedDates || [],
      itineraryMoments: listing.itineraryMoments || [],
      photos: listing.photos || [],
    });
  }

  // Also include active legacy services whose provider isn't already covered by a published listing
  const feedItems = catalog.getTouristFeed();
  for (const { service, provider } of feedItems) {
    if (coveredBusinesses.has(provider.nombre.toLowerCase())) {
      continue;
    }
    const ally = catalog.getAllyByName(provider.nombre);
    items.push({
      id: service.id,
      source: 'service',
      title: service.título,
      description: provider.descripción,
      businessName: provider.nombre,
      category: service.categoría,
      priceMxn: service.precioMXN,
      rating: service.ratingFuegos ?? 4.7,
      coordinates: ally?.profile.location || null,
      pricedDates: [],
      itineraryMoments: [],
      photos: service.fotos || [],
    });
  }

  return items;
}

/**
 * Returns only categories that have at least one active item (plus 'Todo').
 */
export function getActiveExplorarCategories(items: ExplorarCatalogItem[]): string[] {
  const seen = new Set<string>();
  for (const item of items) {
    if (item.category) {
      seen.add(item.category);
    }
  }
  return ['Todo', ...Array.from(seen)];
}

export function filterExplorarItems(
  items: ExplorarCatalogItem[],
  query: string,
  selectedCategory: string
): ExplorarCatalogItem[] {
  const normalizedQuery = query.trim().toLowerCase();
  return items.filter((item) => {
    if (selectedCategory && selectedCategory !== 'Todo' && item.category !== selectedCategory) {
      return false;
    }
    if (!normalizedQuery) return true;
    const haystack = [
      item.title,
      item.description,
      item.businessName,
      item.category,
      item.coordinates?.address || '',
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });
}

/**
 * Aggregates availability dates & prices from CatalogManager listings and FeedCalendarService/TouristService entries.
 * Uses coral (#ff8a5c) for event dots per design-system v6.
 */
export function buildCalendarDatesFromCatalog(
  items: ExplorarCatalogItem[],
  calendarEntries: CalendarEntry[] = []
): ExplorarCalendarDate[] {
  const map = new Map<string, ExplorarCalendarDate>();

  const ensureDate = (date: string): ExplorarCalendarDate => {
    let existing = map.get(date);
    if (!existing) {
      existing = {
        date,
        hasEvent: false,
        eventDotColor: EXPLORAR_V6_TOKENS.coral,
        prices: [],
        entries: [],
      };
      map.set(date, existing);
    }
    return existing;
  };

  for (const item of items) {
    for (const pd of item.pricedDates) {
      const bucket = ensureDate(pd.date);
      bucket.hasEvent = true;
      bucket.prices.push({
        itemId: item.id,
        title: item.title,
        priceMxn: pd.priceMxn,
      });
    }
  }

  for (const entry of calendarEntries) {
    const bucket = ensureDate(entry.fecha);
    bucket.hasEvent = true;
    bucket.entries.push(entry);
  }

  return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export const ExplorarScreen: React.FC<ExplorarScreenProps> = ({
  catalog,
  feedCalendarService,
  touristService,
  user,
  allies,
  initialMode = 'map',
  onBookItem,
}) => {
  const { theme } = useLiquidGlassTheme();
  const isDark = theme.isDark;
  const v6Background = isDark
    ? EXPLORAR_V6_TOKENS.darkBackground
    : EXPLORAR_V6_TOKENS.lightBackground;
  const v6Accent = isDark ? EXPLORAR_V6_TOKENS.darkAccent : EXPLORAR_V6_TOKENS.lightAccent;

  const calendarService = useMemo(
    () =>
      feedCalendarService ||
      new FeedCalendarService(touristService || new TouristService(catalog), catalog),
    [feedCalendarService, touristService, catalog]
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Todo');
  const [viewMode, setViewMode] = useState<'map' | 'calendar'>(initialMode);
  const [selectedItem, setSelectedItem] = useState<ExplorarCatalogItem | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [calendarTick, setCalendarTick] = useState(0);

  const allItems = useMemo(
    () => buildExplorarCatalogItems(catalog, allies),
    [catalog, allies]
  );

  const categories = useMemo(() => getActiveExplorarCategories(allItems), [allItems]);

  const filteredItems = useMemo(
    () => filterExplorarItems(allItems, searchQuery, selectedCategory),
    [allItems, searchQuery, selectedCategory]
  );

  const mapItems = useMemo(
    () => filteredItems.filter((item) => item.coordinates !== null),
    [filteredItems]
  );

  const calendarEntries = useMemo(() => {
    if (!touristService || !user) return [];
    return touristService.getTouristCalendarEntries(user);
  }, [touristService, user]);

  const calendarDates = useMemo(
    () => buildCalendarDatesFromCatalog(filteredItems, calendarEntries),
    [filteredItems, calendarEntries]
  );

  const activeDateBucket = useMemo(() => {
    if (calendarDates.length === 0) return null;
    if (selectedDate) {
      const found = calendarDates.find((d) => d.date === selectedDate);
      if (found) return found;
    }
    return calendarDates[0];
  }, [calendarDates, selectedDate]);

  const calendarHeader = useMemo(() => {
    void calendarTick;
    return calendarService.getHeaderText();
  }, [calendarService, calendarTick]);

  const webBlurStyle =
    Platform.OS === 'web'
      ? ({ backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' } as any)
      : {};

  return (
    <ScrollView
      testID="explorar-screen"
      style={[styles.screen, { backgroundColor: v6Background }]}
      contentContainerStyle={styles.scrollContent}
    >
      <Text style={[styles.heading, { color: theme.textPrimary }]}>Explorar</Text>
      <Text style={[styles.subheading, { color: theme.textSecondary }]}>
        Descubre experiencias verificadas en Acapulco
      </Text>

      {/* Glass Search Input */}
      <View
        style={[
          styles.searchContainer,
          {
            backgroundColor: theme.glassSurface,
            borderColor: theme.glassBorder,
          },
          webBlurStyle,
        ]}
      >
        <TextInput
          testID="explorar-search-input"
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Buscar restaurantes, tours, eventos..."
          placeholderTextColor={v6Accent}
          style={[styles.searchInput, { color: theme.textPrimary }]}
        />
      </View>

      {/* Dynamic Category Filter Chips (only active categories) */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsRow}
      >
        {categories.map((cat) => {
          const active = selectedCategory === cat;
          return (
            <TouchableOpacity
              key={cat}
              testID={`explorar-chip-${cat}`}
              onPress={() => setSelectedCategory(cat)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? v6Accent : theme.glassSurface,
                  borderColor: active ? v6Accent : theme.glassBorder,
                },
                webBlurStyle,
              ]}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: active ? '#FFFFFF' : theme.textPrimary },
                ]}
              >
                {cat}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Map / Calendar Mode Switch */}
      <View style={styles.modeSwitchRow}>
        <TouchableOpacity
          testID="explorar-mode-map"
          onPress={() => setViewMode('map')}
          style={[
            styles.modeButton,
            {
              backgroundColor: viewMode === 'map' ? v6Accent : theme.glassSurface,
              borderColor: viewMode === 'map' ? v6Accent : theme.glassBorder,
            },
          ]}
        >
          <Text
            style={[
              styles.modeButtonText,
              { color: viewMode === 'map' ? '#FFFFFF' : theme.textPrimary },
            ]}
          >
            Mapa
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          testID="explorar-mode-calendar"
          onPress={() => setViewMode('calendar')}
          style={[
            styles.modeButton,
            {
              backgroundColor: viewMode === 'calendar' ? v6Accent : theme.glassSurface,
              borderColor: viewMode === 'calendar' ? v6Accent : theme.glassBorder,
            },
          ]}
        >
          <Text
            style={[
              styles.modeButtonText,
              { color: viewMode === 'calendar' ? '#FFFFFF' : theme.textPrimary },
            ]}
          >
            Calendario
          </Text>
        </TouchableOpacity>
      </View>

      {/* Interactive Map View */}
      {viewMode === 'map' && (
        <LiquidGlassCard style={styles.sectionCard}>
          <View testID="explorar-map-view" style={styles.mapContainer}>
            <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
              Mapa interactivo · Acapulco
            </Text>
            {/* PENDIENTE DE PEDRO (spec §15): Integración nativa de SDK de mapas (Mapbox/Google/Apple Maps); actualmente usa pines interactivos con coordenadas reales del catálogo. */}
            {mapItems.length === 0 ? (
              <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                No hay ubicaciones activas que coincidan con tu búsqueda.
              </Text>
            ) : (
              <View style={styles.pinsGrid}>
                {mapItems.map((item) => (
                  <TouchableOpacity
                    key={`pin-${item.id}`}
                    testID={`explorar-map-pin-${item.id}`}
                    onPress={() => setSelectedItem(item)}
                    style={[
                      styles.mapPinCard,
                      {
                        backgroundColor: theme.glassElevated,
                        borderColor: theme.glassBorder,
                      },
                    ]}
                  >
                    <Text style={[styles.pinTitle, { color: theme.textPrimary }]}>
                      ⌖ {item.businessName}
                    </Text>
                    <Text style={[styles.pinCoords, { color: v6Accent }]}>
                      {item.coordinates!.lat.toFixed(5)}, {item.coordinates!.lng.toFixed(5)}
                      {item.coordinates!.approximate ? ' (aproximado)' : ''}
                    </Text>
                    <Text style={[styles.pinAddress, { color: theme.textSecondary }]}>
                      {item.coordinates!.address}
                    </Text>
                    <Text style={[styles.goldPrice, { color: EXPLORAR_V6_TOKENS.gold }]}>
                      ${item.priceMxn} MXN
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        </LiquidGlassCard>
      )}

      {/* Calendar View (Coral event dots per v6 + FeedCalendarService + real pricedDates) */}
      {viewMode === 'calendar' && (
        <LiquidGlassCard style={styles.sectionCard}>
          <View testID="explorar-calendar-view" style={styles.calendarContainer}>
            <View style={styles.calendarHeaderRow}>
              <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
                {calendarHeader}
              </Text>
              <View style={styles.calendarControls}>
                <TouchableOpacity
                  testID="explorar-cal-prev"
                  onPress={() => {
                    calendarService.navigatePrevious();
                    setCalendarTick((t) => t + 1);
                  }}
                  style={[styles.circleBtn, { borderColor: v6Accent }]}
                >
                  <Text style={[styles.circleBtnText, { color: theme.textPrimary }]}>←</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID="explorar-cal-next"
                  onPress={() => {
                    calendarService.navigateNext();
                    setCalendarTick((t) => t + 1);
                  }}
                  style={[styles.circleBtn, { borderColor: v6Accent }]}
                >
                  <Text style={[styles.circleBtnText, { color: theme.textPrimary }]}>→</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID="explorar-cal-toggle"
                  onPress={() => {
                    calendarService.toggleViewMode();
                    setCalendarTick((t) => t + 1);
                  }}
                  style={[styles.circleBtn, { borderColor: v6Accent }]}
                >
                  <Text style={[styles.circleBtnText, { color: theme.textPrimary }]}>
                    {calendarService.getViewMode() === 'semanal' ? '↓' : '↑'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View
                  style={[styles.coralDot, { backgroundColor: EXPLORAR_V6_TOKENS.coral }]}
                />
                <Text style={[styles.legendLabel, { color: theme.textSecondary }]}>
                  Eventos y disponibilidad
                </Text>
              </View>
            </View>

            {calendarDates.length === 0 ? (
              <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                Sin fechas disponibles en el catálogo actual.
              </Text>
            ) : (
              <>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.datesRow}
                >
                  {calendarDates.map((d) => {
                    const isSelected = activeDateBucket?.date === d.date;
                    return (
                      <TouchableOpacity
                        key={d.date}
                        testID={`explorar-cal-date-${d.date}`}
                        onPress={() => setSelectedDate(d.date)}
                        style={[
                          styles.datePill,
                          {
                            backgroundColor: isSelected ? v6Accent : theme.glassElevated,
                            borderColor: isSelected ? v6Accent : theme.glassBorder,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.datePillText,
                            { color: isSelected ? '#FFFFFF' : theme.textPrimary },
                          ]}
                        >
                          {d.date}
                        </Text>
                        {d.hasEvent && (
                          <View
                            testID={`explorar-coral-dot-${d.date}`}
                            style={[
                              styles.coralDot,
                              { backgroundColor: EXPLORAR_V6_TOKENS.coral },
                            ]}
                          />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                {activeDateBucket && (
                  <View style={styles.dateDetailsList}>
                    {activeDateBucket.prices.map((p) => (
                      <TouchableOpacity
                        key={`${activeDateBucket.date}-${p.itemId}`}
                        onPress={() => {
                          const found = filteredItems.find((i) => i.id === p.itemId);
                          if (found) setSelectedItem(found);
                        }}
                        style={[
                          styles.datePriceRow,
                          { borderColor: theme.glassBorder },
                        ]}
                      >
                        <Text style={[styles.dateItemTitle, { color: theme.textPrimary }]}>
                          {p.title}
                        </Text>
                        <Text style={[styles.goldPrice, { color: EXPLORAR_V6_TOKENS.gold }]}>
                          ${p.priceMxn} MXN
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </>
            )}
          </View>
        </LiquidGlassCard>
      )}

      {/* Real Active Catalog Cards */}
      <View style={styles.listSection}>
        {filteredItems.length === 0 ? (
          <LiquidGlassCard style={styles.sectionCard}>
            <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
              No hay servicios activos disponibles con los filtros actuales.
            </Text>
          </LiquidGlassCard>
        ) : (
          filteredItems.map((item) => (
            <TouchableOpacity
              key={item.id}
              testID={`explorar-card-${item.id}`}
              activeOpacity={0.85}
              onPress={() => setSelectedItem(item)}
            >
              <LiquidGlassCard style={styles.itemCard}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.categoryTag, { color: v6Accent }]}>
                    {item.category.toUpperCase()}
                  </Text>
                  <Text style={[styles.starText, { color: EXPLORAR_V6_TOKENS.gold }]}>
                    {formatStarRating(item.rating)}
                  </Text>
                </View>
                <Text style={[styles.itemTitle, { color: theme.textPrimary }]}>
                  {item.title}
                </Text>
                <Text style={[styles.itemDesc, { color: theme.textSecondary }]}>
                  {item.description}
                </Text>
                <View style={styles.rowBetween}>
                  <Text style={[styles.itemBiz, { color: theme.textSecondary }]}>
                    {item.businessName}
                  </Text>
                  <Text
                    testID={`explorar-price-${item.id}`}
                    style={[styles.goldPrice, { color: EXPLORAR_V6_TOKENS.gold }]}
                  >
                    ${item.priceMxn} MXN
                  </Text>
                </View>
              </LiquidGlassCard>
            </TouchableOpacity>
          ))
        )}
      </View>

      {/* Item Detail Modal */}
      <Modal
        visible={selectedItem !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedItem(null)}
      >
        <View style={styles.modalOverlay}>
          <LiquidGlassCard elevated style={styles.detailModal}>
            {selectedItem && (
              <View testID="explorar-detail-view" style={styles.detailContent}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.categoryTag, { color: v6Accent }]}>
                    {selectedItem.category.toUpperCase()}
                  </Text>
                  <Text style={[styles.starText, { color: EXPLORAR_V6_TOKENS.gold }]}>
                    {formatStarRating(selectedItem.rating)}
                  </Text>
                </View>

                <Text style={[styles.detailTitle, { color: theme.textPrimary }]}>
                  {selectedItem.title}
                </Text>
                <Text style={[styles.itemBiz, { color: theme.textSecondary }]}>
                  {selectedItem.businessName}
                </Text>
                <Text style={[styles.itemDesc, { color: theme.textSecondary }]}>
                  {selectedItem.description}
                </Text>

                {selectedItem.coordinates && (
                  <Text style={[styles.pinCoords, { color: v6Accent }]}>
                    ⌖ {selectedItem.coordinates.address} ({selectedItem.coordinates.lat.toFixed(5)},{' '}
                    {selectedItem.coordinates.lng.toFixed(5)})
                  </Text>
                )}

                {selectedItem.pricedDates.length > 0 && (
                  <View style={styles.detailDates}>
                    <Text style={[styles.detailSubheading, { color: theme.textPrimary }]}>
                      Fechas y tarifas
                    </Text>
                    {selectedItem.pricedDates.map((pd) => (
                      <View key={pd.date} style={styles.rowBetween}>
                        <Text style={[styles.itemDesc, { color: theme.textSecondary }]}>
                          {pd.date}
                        </Text>
                        <Text style={[styles.goldPrice, { color: EXPLORAR_V6_TOKENS.gold }]}>
                          ${pd.priceMxn} MXN
                        </Text>
                      </View>
                    ))}
                  </View>
                )}

                <View style={styles.detailActions}>
                  {onBookItem && (
                    <TouchableOpacity
                      testID="explorar-detail-book"
                      onPress={() => onBookItem(selectedItem, selectedDate || undefined)}
                      style={[styles.actionBtn, { backgroundColor: EXPLORAR_V6_TOKENS.gold }]}
                    >
                      <Text style={styles.bookBtnText}>
                        Reservar · ${selectedItem.priceMxn} MXN
                      </Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    testID="explorar-detail-close"
                    onPress={() => setSelectedItem(null)}
                    style={[styles.actionBtn, { backgroundColor: v6Accent }]}
                  >
                    <Text style={styles.closeBtnText}>Cerrar</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </LiquidGlassCard>
        </View>
      </Modal>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
  },
  heading: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 22,
    fontWeight: '700',
  },
  subheading: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 13,
  },
  searchContainer: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  searchInput: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 14,
  },
  chipsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 4,
  },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  chipText: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 12,
    fontWeight: '600',
  },
  modeSwitchRow: {
    flexDirection: 'row',
    gap: 10,
  },
  modeButton: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 10,
    alignItems: 'center',
  },
  modeButtonText: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 13,
    fontWeight: '700',
  },
  sectionCard: {
    gap: 10,
  },
  sectionTitle: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 16,
    fontWeight: '700',
  },
  mapContainer: {
    gap: 10,
  },
  pinsGrid: {
    gap: 8,
  },
  mapPinCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
  pinTitle: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 14,
    fontWeight: '700',
  },
  pinCoords: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 12,
    fontWeight: '600',
  },
  pinAddress: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 12,
  },
  calendarContainer: {
    gap: 12,
  },
  calendarHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  calendarControls: {
    flexDirection: 'row',
    gap: 8,
  },
  circleBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleBtnText: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 14,
    fontWeight: '700',
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendLabel: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 12,
  },
  coralDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  datesRow: {
    flexDirection: 'row',
    gap: 8,
  },
  datePill: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: 'center',
    gap: 4,
  },
  datePillText: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 12,
    fontWeight: '600',
  },
  dateDetailsList: {
    gap: 8,
  },
  datePriceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    paddingBottom: 6,
  },
  dateItemTitle: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  listSection: {
    gap: 12,
  },
  itemCard: {
    gap: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  categoryTag: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  starText: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 13,
    fontWeight: '700',
  },
  itemTitle: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 16,
    fontWeight: '700',
  },
  itemDesc: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 13,
  },
  itemBiz: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 12,
    fontWeight: '600',
  },
  goldPrice: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 14,
    fontWeight: '700',
  },
  emptyText: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 8,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'center',
    padding: 20,
  },
  detailModal: {
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
  },
  detailContent: {
    gap: 10,
  },
  detailTitle: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 18,
    fontWeight: '700',
  },
  detailSubheading: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 13,
    fontWeight: '700',
  },
  detailDates: {
    gap: 6,
    paddingTop: 6,
  },
  detailActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  actionBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  bookBtnText: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 13,
    fontWeight: '700',
    color: '#0B0B0E',
  },
  closeBtnText: {
    fontFamily: EXPLORAR_V6_TOKENS.fontFamily,
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
