import React, { useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useLiquidGlassTheme } from '../../theme/liquidGlass';
import { themeTokens, themeTokensV5, typographyTokens } from '../../theme/tokens';
import { User, UserAccount } from '../../types/user';
import { PaymentMethodKind } from '../../types/booking';
import { RECHARGE_CHIPS, WalletTx, WalletTxType } from '../../types/wallet';
import { WalletService } from '../../wallet/WalletService';
import {
  LiquidGlassCard,
  OpaqueHelpSheet,
  PrimaryButton,
} from '../components/LiquidGlassCard';

export const WALLET_DESIGN_TOKENS = {
  dark: {
    background: themeTokensV5.dark.background, // #0B0B0E
    accent: themeTokensV5.dark.accent, // #8E8E93
    textPrimary: themeTokensV5.dark.textPrimary,
    textSecondary: themeTokensV5.dark.textSecondary,
    glassFill: themeTokensV5.dark.glassFill,
    glassBorder: themeTokensV5.dark.glassBorder,
  },
  light: {
    background: themeTokensV5.light.background, // #F5F2EA
    accent: themeTokensV5.light.accent, // #6E6E73
    textPrimary: themeTokensV5.light.textPrimary,
    textSecondary: themeTokensV5.light.textSecondary,
    glassFill: themeTokensV5.light.glassFill,
    glassBorder: themeTokensV5.light.glassBorder,
  },
  goldPriceColor: themeTokens.calendar.bookingColor, // #d4af37
  fontFamily: typographyTokens.appFontFamily, // Montserrat
  backdropFilter: 'blur(16px)' as const,
};

export interface WalletThemeTokens {
  mode: 'dark' | 'light';
  background: string;
  accent: string;
  gold: string;
  textPrimary: string;
  textSecondary: string;
  glassFill: string;
  glassBorder: string;
  fontFamily: string;
  backdropFilter: 'blur(16px)';
}

export function getWalletThemeTokens(mode: 'dark' | 'light' = 'dark'): WalletThemeTokens {
  const base = mode === 'light' ? WALLET_DESIGN_TOKENS.light : WALLET_DESIGN_TOKENS.dark;
  return {
    mode,
    background: base.background,
    accent: base.accent,
    gold: WALLET_DESIGN_TOKENS.goldPriceColor,
    textPrimary: base.textPrimary,
    textSecondary: base.textSecondary,
    glassFill: base.glassFill,
    glassBorder: base.glassBorder,
    fontFamily: WALLET_DESIGN_TOKENS.fontFamily,
    backdropFilter: WALLET_DESIGN_TOKENS.backdropFilter,
  };
}

export function formatMxn(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `$${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} MXN`;
}

export function getLedgerLabel(tipo: WalletTxType): string {
  switch (tipo) {
    case 'recarga':
      return 'Recarga Stripe';
    case 'pago':
      return 'Pago de reserva';
    case 'comision_hype':
      return 'Comisión Hype';
    case 'retiro':
      return 'Retiro SPEI / Banco';
  }
}

export interface HybridPaymentBreakdown {
  totalMxn: number;
  walletPartMxn: number;
  cardPartMxn: number;
  paymentMethod: PaymentMethodKind;
}

export function calculateHybridPaymentBreakdown(
  totalMxn: number,
  walletBalanceMxn: number
): HybridPaymentBreakdown {
  const safeTotal = Math.max(0, Math.round(totalMxn * 100) / 100);
  const safeBalance = Math.max(0, Math.round(walletBalanceMxn * 100) / 100);
  const walletPartMxn = Math.min(safeBalance, safeTotal);
  const cardPartMxn = Math.max(0, Math.round((safeTotal - walletPartMxn) * 100) / 100);

  let paymentMethod: PaymentMethodKind = 'mixto';
  if (cardPartMxn === 0) {
    paymentMethod = 'wallet';
  } else if (walletPartMxn === 0) {
    paymentMethod = 'tarjeta';
  }

  return {
    totalMxn: safeTotal,
    walletPartMxn,
    cardPartMxn,
    paymentMethod,
  };
}

export function isAllyContext(user: User, account?: UserAccount): boolean {
  if (account) {
    return account.mode === 'aliado' || account.roles.includes('ally');
  }
  return user.rol !== 'turista' && user.rol !== 'admin_hype';
}

export interface WalletScreenProps {
  walletService: WalletService;
  user: User;
  account?: UserAccount;
  pendingBookingAmountMxn?: number;
  onRechargeSuccess?: (newBalance: number, tx: WalletTx) => void;
  onWithdrawalSuccess?: (remainingBalance: number, tx: WalletTx) => void;
}

export const WalletScreen: React.FC<WalletScreenProps> = ({
  walletService,
  user,
  account,
  pendingBookingAmountMxn,
  onRechargeSuccess,
  onWithdrawalSuccess,
}) => {
  const { theme } = useLiquidGlassTheme();
  const walletTokens = getWalletThemeTokens(theme.isDark ? 'dark' : 'light');

  const [balanceMxn, setBalanceMxn] = useState<number>(() => walletService.getBalance(user.id));
  const [transactions, setTransactions] = useState<WalletTx[]>(() =>
    walletService.getUserTransactions(user.id)
  );
  const [customRecharge, setCustomRecharge] = useState<string>('');
  const [withdrawInput, setWithdrawInput] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [helpVisible, setHelpVisible] = useState<boolean>(false);

  const allyView = isAllyContext(user, account);
  const hybridBreakdown =
    pendingBookingAmountMxn !== undefined
      ? calculateHybridPaymentBreakdown(pendingBookingAmountMxn, balanceMxn)
      : null;

  const syncFromService = () => {
    setBalanceMxn(walletService.getBalance(user.id));
    setTransactions([...walletService.getUserTransactions(user.id)]);
  };

  const handleRecharge = async (amountMxn: number) => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await walletService.rechargeWithStripe(user, amountMxn);
      syncFromService();
      setCustomRecharge('');
      setStatusMessage(
        `Recarga exitosa (${result.tx.detalles?.stripePaymentIntentId ?? 'Stripe'})`
      );
      onRechargeSuccess?.(result.saldoNuevo, result.tx);
    } catch (err: any) {
      setErrorMessage(err?.message ?? 'Error al recargar Wallet');
    }
  };

  const handleWithdrawal = () => {
    setErrorMessage(null);
    setStatusMessage(null);
    const amount = Number(withdrawInput);
    try {
      const result = walletService.requestWithdrawal(user, amount);
      syncFromService();
      setWithdrawInput('');
      setStatusMessage(result.aviso);
      onWithdrawalSuccess?.(result.saldoRestante, result.tx);
    } catch (err: any) {
      setErrorMessage(err?.message ?? 'Error al solicitar retiro SPEI');
    }
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: walletTokens.background }]}
      contentContainerStyle={styles.scroll}
    >
      {/* Header */}
      <View style={styles.rowBetween}>
        <Text style={[styles.screenHeading, { color: walletTokens.textPrimary }]}>
          Wallet Hype
        </Text>
        <TouchableOpacity
          onPress={() => setHelpVisible(true)}
          style={[
            styles.helpButton,
            {
              borderColor: walletTokens.accent,
              backgroundColor: walletTokens.glassFill,
            },
          ]}
        >
          <Text style={[styles.helpButtonText, { color: walletTokens.textPrimary }]}>?</Text>
        </TouchableOpacity>
      </View>

      {/* 1. Closed-Loop Balance Card */}
      <LiquidGlassCard elevated style={styles.sectionCard}>
        <Text style={[styles.badge, { color: walletTokens.accent }]}>
          CIRCUITO CERRADO · 1 CRÉDITO = $1 MXN
        </Text>
        <Text style={[styles.balanceAmount, { color: walletTokens.gold }]}>
          {formatMxn(balanceMxn)}
        </Text>
        <Text style={[styles.bodyText, { color: walletTokens.textSecondary }]}>
          Saldo real en tiempo real conectado a tu cuenta ({user.nombre}).
        </Text>
      </LiquidGlassCard>

      {/* 2. Stripe Recharge Card */}
      <LiquidGlassCard style={styles.sectionCard}>
        <Text style={[styles.cardTitle, { color: walletTokens.textPrimary }]}>
          Recarga rápida vía Stripe
        </Text>
        <Text style={[styles.bodyText, { color: walletTokens.textSecondary }]}>
          Selecciona un monto o ingresa cantidad libre en MXN:
        </Text>
        <View style={styles.chipsRow}>
          {RECHARGE_CHIPS.map((amt) => (
            <TouchableOpacity
              key={amt}
              onPress={() => handleRecharge(amt)}
              style={[
                styles.rechargeChip,
                {
                  borderColor: walletTokens.glassBorder,
                  backgroundColor: walletTokens.glassFill,
                },
              ]}
            >
              <Text style={[styles.rechargeChipText, { color: walletTokens.gold }]}>
                {`+$${amt}`}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={styles.inputRow}>
          <TextInput
            value={customRecharge}
            onChangeText={setCustomRecharge}
            placeholder="Monto libre MXN"
            placeholderTextColor={walletTokens.textSecondary}
            keyboardType="numeric"
            style={[
              styles.input,
              {
                color: walletTokens.textPrimary,
                borderColor: walletTokens.glassBorder,
                backgroundColor: walletTokens.glassFill,
              },
            ]}
          />
          <PrimaryButton
            label="Recargar"
            onPress={() => handleRecharge(Number(customRecharge))}
            style={styles.inlineButton}
          />
        </View>
      </LiquidGlassCard>

      {/* 3. Hybrid Payment Breakdown (Wallet + Card) */}
      {hybridBreakdown && (
        <LiquidGlassCard style={styles.sectionCard}>
          <Text style={[styles.badge, { color: walletTokens.accent }]}>
            DESGLOSE DE PAGO
          </Text>
          <Text style={[styles.cardTitle, { color: walletTokens.textPrimary }]}>
            Pago Híbrido (Wallet + Tarjeta)
          </Text>
          <View style={styles.rowBetween}>
            <Text style={[styles.bodyText, { color: walletTokens.textSecondary }]}>
              Total de reserva
            </Text>
            <Text style={[styles.priceText, { color: walletTokens.gold }]}>
              {formatMxn(hybridBreakdown.totalMxn)}
            </Text>
          </View>
          <View style={styles.rowBetween}>
            <Text style={[styles.bodyText, { color: walletTokens.textSecondary }]}>
              Desde Wallet Hype
            </Text>
            <Text style={[styles.priceText, { color: walletTokens.gold }]}>
              {formatMxn(hybridBreakdown.walletPartMxn)}
            </Text>
          </View>
          <View style={styles.rowBetween}>
            <Text style={[styles.bodyText, { color: walletTokens.textSecondary }]}>
              Cargo a Tarjeta Stripe
            </Text>
            <Text style={[styles.priceText, { color: walletTokens.gold }]}>
              {formatMxn(hybridBreakdown.cardPartMxn)}
            </Text>
          </View>
          <Text style={[styles.captionText, { color: walletTokens.accent }]}>
            Método resultante: {hybridBreakdown.paymentMethod.toUpperCase()}
          </Text>
        </LiquidGlassCard>
      )}

      {/* 4. Ally Payout / Dispersion View (SPEI / Stripe Connect) */}
      {allyView && (
        <LiquidGlassCard elevated style={styles.sectionCard}>
          <Text style={[styles.badge, { color: walletTokens.accent }]}>
            ALIADO · SPEI / STRIPE CONNECT
          </Text>
          <Text style={[styles.cardTitle, { color: walletTokens.textPrimary }]}>
            Dispersión y Retiros (Aliado)
          </Text>
          <Text style={[styles.bodyText, { color: walletTokens.textSecondary }]}>
            Titular: {user.bank?.titular || 'Sin titular'} · CLABE ****
            {user.bank?.clabeLast4 || '----'}
          </Text>
          <Text style={[styles.bodyText, { color: walletTokens.textSecondary }]}>
            Canales de dispersión: SPEI (1–2 días hábiles) · Stripe Connect
          </Text>
          {/* PENDIENTE DE PEDRO (spec §15): Confirmar si el reparto definitivo para aliados/experiencias es 90%/10% (implementado en WalletService) o 85%/15% según §15. */}
          <Text style={[styles.captionText, { color: walletTokens.accent }]}>
            Reparto vigente en WalletService: 90% Aliado / 10% Hype (sujeto a confirmación §15)
          </Text>
          <View style={styles.inputRow}>
            <TextInput
              value={withdrawInput}
              onChangeText={setWithdrawInput}
              placeholder="Monto a retirar MXN"
              placeholderTextColor={walletTokens.textSecondary}
              keyboardType="numeric"
              style={[
                styles.input,
                {
                  color: walletTokens.textPrimary,
                  borderColor: walletTokens.glassBorder,
                  backgroundColor: walletTokens.glassFill,
                },
              ]}
            />
            <PrimaryButton
              label="Retirar SPEI"
              onPress={handleWithdrawal}
              style={styles.inlineButton}
            />
          </View>
        </LiquidGlassCard>
      )}

      {/* Feedback banners */}
      {statusMessage && (
        <LiquidGlassCard style={styles.sectionCard}>
          <Text style={[styles.statusText, { color: '#9ece6a' }]}>{statusMessage}</Text>
        </LiquidGlassCard>
      )}
      {errorMessage && (
        <LiquidGlassCard style={styles.sectionCard}>
          <Text style={[styles.statusText, { color: '#f7768e' }]}>{errorMessage}</Text>
        </LiquidGlassCard>
      )}

      {/* 5. Ledger Movements */}
      <LiquidGlassCard style={styles.sectionCard}>
        <Text style={[styles.cardTitle, { color: walletTokens.textPrimary }]}>
          Movimientos del Ledger
        </Text>
        {transactions.length === 0 ? (
          <Text style={[styles.bodyText, { color: walletTokens.textSecondary }]}>
            Sin movimientos registrados aún.
          </Text>
        ) : (
          transactions
            .slice()
            .reverse()
            .map((tx) => (
              <View
                key={tx.id}
                style={[styles.txRow, { borderBottomColor: walletTokens.glassBorder }]}
              >
                <View style={styles.txInfo}>
                  <Text style={[styles.txTitle, { color: walletTokens.textPrimary }]}>
                    {getLedgerLabel(tx.tipo)}
                  </Text>
                  <Text style={[styles.captionText, { color: walletTokens.textSecondary }]}>
                    {tx.estado.toUpperCase()} · {tx.fecha}
                  </Text>
                </View>
                <Text style={[styles.priceText, { color: walletTokens.gold }]}>
                  {formatMxn(tx.monto)}
                </Text>
              </View>
            ))
        )}
      </LiquidGlassCard>

      <OpaqueHelpSheet
        visible={helpVisible}
        title="Wallet Hype · Circuito Cerrado"
        body="Tus créditos equivalen a $1 MXN cada uno y se respaldan en Stripe. Si tu saldo no cubre el total de una reserva, puedes combinar Wallet + Tarjeta."
        onClose={() => setHelpVisible(false)}
      />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scroll: {
    padding: 16,
    gap: 14,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  screenHeading: {
    fontFamily: typographyTokens.appFontFamily,
    fontSize: 22,
    fontWeight: '700',
  },
  helpButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  helpButtonText: {
    fontFamily: typographyTokens.appFontFamily,
    fontSize: 14,
    fontWeight: '700',
  },
  sectionCard: {
    gap: 8,
  },
  badge: {
    fontFamily: typographyTokens.appFontFamily,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  balanceAmount: {
    fontFamily: typographyTokens.appFontFamily,
    fontSize: 28,
    fontWeight: '700',
  },
  cardTitle: {
    fontFamily: typographyTokens.appFontFamily,
    fontSize: 16,
    fontWeight: '700',
  },
  bodyText: {
    fontFamily: typographyTokens.appFontFamily,
    fontSize: 13,
    lineHeight: 19,
  },
  captionText: {
    fontFamily: typographyTokens.appFontFamily,
    fontSize: 11,
  },
  priceText: {
    fontFamily: typographyTokens.appFontFamily,
    fontSize: 14,
    fontWeight: '700',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  rechargeChip: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  rechargeChipText: {
    fontFamily: typographyTokens.appFontFamily,
    fontSize: 13,
    fontWeight: '700',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontFamily: typographyTokens.appFontFamily,
    fontSize: 13,
  },
  inlineButton: {
    paddingHorizontal: 14,
  },
  txRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  txInfo: {
    flex: 1,
    gap: 2,
  },
  txTitle: {
    fontFamily: typographyTokens.appFontFamily,
    fontSize: 13,
    fontWeight: '600',
  },
  statusText: {
    fontFamily: typographyTokens.appFontFamily,
    fontSize: 13,
    fontWeight: '600',
  },
});
