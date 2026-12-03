import React, { useMemo, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ConciergeAuraService } from '../../concierge/ConciergeAuraService';
import {
  AuraDraftOutput,
  HypeControlService,
} from '../../control/hypeControlService';
import { RBAC } from '../../auth/rbac';
import { useLiquidGlassTheme } from '../../theme/liquidGlass';
import {
  auraBarTokens,
  maestroDarkTheme,
  maestroLightTheme,
  themeTokens,
  themeTokensV5,
  typographyTokens,
} from '../../theme/tokens';
import { Booking, ConciergeRequest, ConciergeRequestItem, PaymentMethodKind } from '../../types/booking';
import { ConciergeQueryOptions, ConciergeResponse } from '../../types/concierge';
import { User } from '../../types/user';
import { LiquidGlassCard, PrimaryButton } from '../components/LiquidGlassCard';

/**
 * Quick-reply chips for Aura chat.
 * Strictly NO emojis per spec §15.10 (regla del 2026-11-19).
 */
export const AURA_QUICK_REPLY_CHIPS = [
  'Planear fin de semana',
  'Mariscos en Acapulco',
  'Eventos One By Pro',
  'Paquete Xperience',
  'Traslado en Bocho',
] as const;

/**
 * Design v6/v7 tokens for ConciergeAuraScreen:
 * - #0B0B0E dark background
 * - #8E8E93 dark / #6E6E73 light grey orb & buttons (v7)
 * - #d4af37 gold for prices & bookings
 * - Montserrat typography
 * - Liquid Glass (blur(16px))
 */
export const CONCIERGE_AURA_THEME_TOKENS = {
  background: maestroDarkTheme.background, // '#0B0B0E'
  orbColorDark: auraBarTokens.orbColor, // '#8E8E93'
  orbColorLight: maestroLightTheme.accent, // '#6E6E73'
  buttonDark: themeTokens.primaryButton.backgroundColor, // '#8E8E93'
  buttonLight: themeTokensV5.light.accent, // '#6E6E73'
  priceGold: themeTokens.calendar.bookingColor, // '#d4af37'
  fontFamily: typographyTokens.appFontFamily, // 'Montserrat'
  liquidGlass: {
    backdropFilter: maestroDarkTheme.backdropFilter, // 'blur(16px)'
    glassFillDark: themeTokensV5.dark.glassFill,
    glassBorderDark: themeTokensV5.dark.glassBorder,
    glassFillLight: themeTokensV5.light.glassFill,
    glassBorderLight: themeTokensV5.light.glassBorder,
  },
} as const;

export interface AuraChatMessage {
  id: string;
  sender: 'explorer' | 'aura';
  text: string;
  response?: ConciergeResponse;
}

export interface ConciergeFinancialBreakdown {
  alliesSubtotalMxn: number;
  conciergeCommissionRate: number;
  conciergeFeeMxn: number;
  finalClientTotalMxn: number;
  alliesSharePct: number;
  conciergeSharePct: number;
  perAllyPayouts: Array<{
    allyId: string;
    serviceName: string;
    netPriceMxn: number;
  }>;
}

/**
 * Grounded Aura chat prompt handler — delegates strictly to ConciergeAuraService
 * so no unverified or inactive catalog items are ever invented.
 */
export function sendAuraChatPrompt(
  conciergeService: ConciergeAuraService,
  user: User,
  prompt: string,
  options?: ConciergeQueryOptions
): ConciergeResponse {
  return conciergeService.askAura(user, prompt, options);
}

/**
 * RBAC gate for Concierge Draft Inbox (blocked for normal Explorer/Ally).
 */
export function canAccessConciergeInbox(user: User & { concierge_access?: boolean }): boolean {
  return RBAC.hasConciergeAccess(user);
}

/**
 * Financial breakdown for Aura -> Concierge drafts (15% Concierge commission + 85% allies).
 */
export function calculateConciergeFinancialBreakdown(
  items: ConciergeRequestItem[]
): ConciergeFinancialBreakdown {
  const alliesSubtotalMxn = items.reduce((sum, item) => sum + item.netPriceMxn, 0);

  // PENDIENTE DE PEDRO (spec §15): Redondeo de la comisión Concierge por servicio (spec §15.4 & §15.13) —
  // definir si el 15% se redondea por servicio individual o se ajusta en el total/último ítem para cuadrar exacto.
  const conciergeCommissionRate = 0.15;
  const conciergeFeeMxn = Math.round(alliesSubtotalMxn * conciergeCommissionRate);
  const finalClientTotalMxn = alliesSubtotalMxn + conciergeFeeMxn;

  // PENDIENTE DE PEDRO (spec §15): Reparto del 85% entre aliados de un paquete (spec §15.3) —
  // confirmar si cada aliado sigue recibiendo su precio neto íntegro más 15% adicional al cliente.
  const perAllyPayouts = items.map((item) => ({
    allyId: item.allyId,
    serviceName: item.serviceName,
    netPriceMxn: item.netPriceMxn,
  }));

  return {
    alliesSubtotalMxn,
    conciergeCommissionRate,
    conciergeFeeMxn,
    finalClientTotalMxn,
    alliesSharePct: 85,
    conciergeSharePct: 15,
    perAllyPayouts,
  };
}

export function submitDraftToInbox(
  controlService: HypeControlService,
  explorer: User,
  draft: AuraDraftOutput
): ConciergeRequest {
  return controlService.submitAuraDraftToConcierge(explorer, draft);
}

export function takeDraftForReview(
  controlService: HypeControlService,
  conciergeUser: User & { concierge_access?: boolean },
  requestId: string
): ConciergeRequest {
  return controlService.takeConciergeRequestForReview(conciergeUser, requestId);
}

export function approveDraftWithPaymentLink(
  controlService: HypeControlService,
  conciergeUser: User & { concierge_access?: boolean },
  requestId: string
): ConciergeRequest {
  return controlService.approveConciergeRequestAndSendPaymentLink(conciergeUser, requestId);
}

export function payDraftLink(
  controlService: HypeControlService,
  explorer: User,
  paymentLinkCode: string,
  method: PaymentMethodKind = 'wallet'
): { request: ConciergeRequest; serviceBookings: Booking[] } {
  return controlService.payConsolidatedConciergeLink(explorer, paymentLinkCode, method);
}

export interface ConciergeAuraScreenProps {
  user: User & { concierge_access?: boolean };
  conciergeService: ConciergeAuraService;
  controlService?: HypeControlService;
  initialRequests?: ConciergeRequest[];
}

export const ConciergeAuraScreen: React.FC<ConciergeAuraScreenProps> = ({
  user,
  conciergeService,
  controlService,
  initialRequests = [],
}) => {
  const { theme } = useLiquidGlassTheme();
  const isDark = theme.isDark;

  const orbColor = isDark
    ? CONCIERGE_AURA_THEME_TOKENS.orbColorDark
    : CONCIERGE_AURA_THEME_TOKENS.orbColorLight;
  const actionBg = isDark
    ? CONCIERGE_AURA_THEME_TOKENS.buttonDark
    : CONCIERGE_AURA_THEME_TOKENS.buttonLight;

  const [promptInput, setPromptInput] = useState('');
  const [messages, setMessages] = useState<AuraChatMessage[]>([]);
  const [requests, setRequests] = useState<ConciergeRequest[]>(initialRequests);
  const [inboxError, setInboxError] = useState<string | null>(null);

  const hasInboxAccess = useMemo(() => canAccessConciergeInbox(user), [user]);

  const webBlur =
    Platform.OS === 'web'
      ? ({
          backdropFilter: CONCIERGE_AURA_THEME_TOKENS.liquidGlass.backdropFilter,
          WebkitBackdropFilter: CONCIERGE_AURA_THEME_TOKENS.liquidGlass.backdropFilter,
        } as any)
      : {};

  const handleSendPrompt = (textToSend?: string) => {
    const query = (textToSend ?? promptInput).trim();
    if (!query) return;

    const userMsg: AuraChatMessage = {
      id: `msg_u_${Date.now()}`,
      sender: 'explorer',
      text: query,
    };

    const response = sendAuraChatPrompt(conciergeService, user, query);
    const auraMsg: AuraChatMessage = {
      id: `msg_a_${Date.now() + 1}`,
      sender: 'aura',
      text: response.reply,
      response,
    };

    setMessages((prev) => [...prev, userMsg, auraMsg]);
    if (!textToSend) {
      setPromptInput('');
    }
  };

  const handleTakeForReview = (requestId: string) => {
    if (!controlService) return;
    try {
      setInboxError(null);
      const updated = takeDraftForReview(controlService, user, requestId);
      setRequests((prev) => prev.map((r) => (r.id === requestId ? { ...updated } : r)));
    } catch (err) {
      setInboxError(err instanceof Error ? err.message : 'Error al tomar solicitud');
    }
  };

  const handleApproveAndSendLink = (requestId: string) => {
    if (!controlService) return;
    try {
      setInboxError(null);
      const updated = approveDraftWithPaymentLink(controlService, user, requestId);
      setRequests((prev) => prev.map((r) => (r.id === requestId ? { ...updated } : r)));
    } catch (err) {
      setInboxError(err instanceof Error ? err.message : 'Error al aprobar solicitud');
    }
  };

  return (
    <ScrollView
      contentContainerStyle={[
        styles.container,
        { backgroundColor: isDark ? CONCIERGE_AURA_THEME_TOKENS.background : theme.background },
      ]}
    >
      {/* Header with Aura grey orb */}
      <View style={styles.headerRow}>
        <View style={[styles.auraOrb, { backgroundColor: orbColor }]} />
        <View style={styles.headerTextCol}>
          <Text style={[styles.title, { color: theme.textPrimary }]}>Aura Concierge</Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            Catálogo real verificado · Acapulco
          </Text>
        </View>
      </View>

      {/* Quick-reply chips (NO emojis per spec §15.10) */}
      <View style={styles.chipsRow}>
        {AURA_QUICK_REPLY_CHIPS.map((chip) => (
          <TouchableOpacity
            key={chip}
            activeOpacity={0.85}
            onPress={() => handleSendPrompt(chip)}
            style={[
              styles.chip,
              {
                backgroundColor: isDark
                  ? CONCIERGE_AURA_THEME_TOKENS.liquidGlass.glassFillDark
                  : CONCIERGE_AURA_THEME_TOKENS.liquidGlass.glassFillLight,
                borderColor: isDark
                  ? CONCIERGE_AURA_THEME_TOKENS.liquidGlass.glassBorderDark
                  : CONCIERGE_AURA_THEME_TOKENS.liquidGlass.glassBorderLight,
              },
              webBlur,
            ]}
          >
            <Text style={[styles.chipText, { color: theme.textPrimary }]}>{chip}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Chat feed */}
      <LiquidGlassCard style={styles.chatCard}>
        {messages.length === 0 ? (
          <Text style={[styles.emptyChat, { color: theme.textSecondary }]}>
            Escribe o elige un chip rápido para consultar servicios activos del catálogo.
          </Text>
        ) : (
          messages.map((msg) => (
            <View key={msg.id} style={styles.messageBlock}>
              <Text
                style={[
                  styles.senderLabel,
                  { color: msg.sender === 'aura' ? orbColor : theme.textSecondary },
                ]}
              >
                {msg.sender === 'aura' ? 'AURA' : user.nombre.toUpperCase()}
              </Text>
              <Text style={[styles.messageText, { color: theme.textPrimary }]}>{msg.text}</Text>

              {msg.response?.recommendedServices.map((svc) => (
                <View
                  key={svc.id}
                  style={[styles.serviceItem, { borderColor: theme.glassBorder }]}
                >
                  <Text style={[styles.serviceTitle, { color: theme.textPrimary }]}>
                    {svc.título}
                  </Text>
                  <Text style={[styles.servicePrice, { color: CONCIERGE_AURA_THEME_TOKENS.priceGold }]}>
                    ${svc.precioMXN} MXN · {svc.horario}
                  </Text>
                </View>
              ))}

              {msg.response?.escalatedToHumanHost && (
                <Text style={[styles.escalationNote, { color: orbColor }]}>
                  Escalado a Host Humano: {msg.response.humanHostContact}
                </Text>
              )}
            </View>
          ))
        )}

        {/* Aura Pill Input */}
        <View style={[styles.inputRow, { borderColor: theme.glassBorder }]}>
          <View style={[styles.smallOrb, { backgroundColor: orbColor }]} />
          <TextInput
            value={promptInput}
            onChangeText={setPromptInput}
            placeholder={auraBarTokens.placeholder}
            placeholderTextColor={theme.textSecondary}
            onSubmitEditing={() => handleSendPrompt()}
            style={[styles.input, { color: theme.textPrimary }]}
          />
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => handleSendPrompt()}
            style={[styles.sendBtn, { backgroundColor: actionBg }]}
          >
            <Text style={styles.sendBtnText}>Enviar</Text>
          </TouchableOpacity>
        </View>
      </LiquidGlassCard>

      {/* Concierge Draft Inbox (RBAC gated) */}
      <LiquidGlassCard elevated style={styles.inboxCard}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
          Bandeja de Borradores Concierge
        </Text>

        {!hasInboxAccess ? (
          <Text style={[styles.bodyText, { color: theme.textSecondary }]}>
            Acceso restringido: requiere permiso explícito de Concierge.
          </Text>
        ) : (
          <View style={styles.inboxList}>
            {inboxError ? (
              <Text style={[styles.errorText, { color: orbColor }]}>{inboxError}</Text>
            ) : null}

            {requests.length === 0 ? (
              <Text style={[styles.bodyText, { color: theme.textSecondary }]}>
                No hay borradores pendientes en la bandeja.
              </Text>
            ) : (
              requests.map((req) => {
                const breakdown = calculateConciergeFinancialBreakdown(req.itineraryItems);
                return (
                  <View
                    key={req.id}
                    style={[styles.requestCard, { borderColor: theme.glassBorder }]}
                  >
                    <Text style={[styles.requestTitle, { color: theme.textPrimary }]}>
                      {req.occasion} · {req.status}
                    </Text>
                    <Text style={[styles.bodyText, { color: theme.textSecondary }]}>
                      {req.days} días · {req.guests} personas · Notas: {req.allergiesAndNotes}
                    </Text>
                    <Text style={[styles.bodyText, { color: theme.textSecondary }]}>
                      Aliados ({breakdown.alliesSharePct}%): ${breakdown.alliesSubtotalMxn} MXN ·
                      Comisión Concierge ({breakdown.conciergeSharePct}%): $
                      {breakdown.conciergeFeeMxn} MXN
                    </Text>
                    <Text
                      style={[
                        styles.servicePrice,
                        { color: CONCIERGE_AURA_THEME_TOKENS.priceGold },
                      ]}
                    >
                      Total Cliente: ${breakdown.finalClientTotalMxn} MXN
                    </Text>
                    {req.paymentLinkCode ? (
                      <Text style={[styles.linkCode, { color: theme.textPrimary }]}>
                        Link de pago: {req.paymentLinkCode}
                      </Text>
                    ) : null}

                    {req.status === 'draft_from_aura' && (
                      <PrimaryButton
                        label="Tomar a revisión"
                        onPress={() => handleTakeForReview(req.id)}
                        style={{ marginTop: 8, backgroundColor: actionBg }}
                      />
                    )}
                    {req.status === 'under_review' && (
                      <PrimaryButton
                        label="Aprobar y liberar link"
                        onPress={() => handleApproveAndSendLink(req.id)}
                        style={{ marginTop: 8, backgroundColor: actionBg }}
                      />
                    )}
                  </View>
                );
              })
            )}
          </View>
        )}
      </LiquidGlassCard>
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
    alignItems: 'center',
    gap: 12,
  },
  auraOrb: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  headerTextCol: {
    flex: 1,
  },
  title: {
    fontFamily: CONCIERGE_AURA_THEME_TOKENS.fontFamily,
    fontSize: 22,
    fontWeight: '700',
  },
  subtitle: {
    fontFamily: CONCIERGE_AURA_THEME_TOKENS.fontFamily,
    fontSize: 12,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  chipText: {
    fontFamily: CONCIERGE_AURA_THEME_TOKENS.fontFamily,
    fontSize: 12,
    fontWeight: '600',
  },
  chatCard: {
    gap: 12,
  },
  emptyChat: {
    fontFamily: CONCIERGE_AURA_THEME_TOKENS.fontFamily,
    fontSize: 13,
  },
  messageBlock: {
    gap: 6,
  },
  senderLabel: {
    fontFamily: CONCIERGE_AURA_THEME_TOKENS.fontFamily,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  messageText: {
    fontFamily: CONCIERGE_AURA_THEME_TOKENS.fontFamily,
    fontSize: 14,
    lineHeight: 20,
  },
  serviceItem: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    gap: 4,
  },
  serviceTitle: {
    fontFamily: CONCIERGE_AURA_THEME_TOKENS.fontFamily,
    fontSize: 14,
    fontWeight: '600',
  },
  servicePrice: {
    fontFamily: CONCIERGE_AURA_THEME_TOKENS.fontFamily,
    fontSize: 13,
    fontWeight: '700',
  },
  escalationNote: {
    fontFamily: CONCIERGE_AURA_THEME_TOKENS.fontFamily,
    fontSize: 12,
    fontWeight: '600',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 8,
  },
  smallOrb: {
    width: 16,
    height: 16,
    borderRadius: 8,
  },
  input: {
    flex: 1,
    fontFamily: CONCIERGE_AURA_THEME_TOKENS.fontFamily,
    fontSize: 13,
    paddingVertical: 4,
  },
  sendBtn: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  sendBtnText: {
    fontFamily: CONCIERGE_AURA_THEME_TOKENS.fontFamily,
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  inboxCard: {
    gap: 10,
  },
  sectionTitle: {
    fontFamily: CONCIERGE_AURA_THEME_TOKENS.fontFamily,
    fontSize: 16,
    fontWeight: '700',
  },
  inboxList: {
    gap: 10,
  },
  requestCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  requestTitle: {
    fontFamily: CONCIERGE_AURA_THEME_TOKENS.fontFamily,
    fontSize: 14,
    fontWeight: '700',
  },
  bodyText: {
    fontFamily: CONCIERGE_AURA_THEME_TOKENS.fontFamily,
    fontSize: 12,
    lineHeight: 18,
  },
  linkCode: {
    fontFamily: CONCIERGE_AURA_THEME_TOKENS.fontFamily,
    fontSize: 13,
    fontWeight: '700',
  },
  errorText: {
    fontFamily: CONCIERGE_AURA_THEME_TOKENS.fontFamily,
    fontSize: 12,
    fontWeight: '600',
  },
});
