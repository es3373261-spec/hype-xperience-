import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AuthService, CONCIERGE_ADMIN_WHITELIST } from '../../auth/AuthService';
import { RBAC } from '../../auth/rbac';
import { useLiquidGlassTheme } from '../../theme/liquidGlass';
import {
  glassmorphismTokens,
  maestroDarkTheme,
  maestroLightTheme,
  themeTokens,
  typographyTokens,
} from '../../theme/tokens';
import { UserAccount } from '../../types/user';
import { LiquidGlassCard, PrimaryButton } from '../components/LiquidGlassCard';

export const ONE_BY_PRO_DESIGN_TOKENS = {
  background: maestroDarkTheme.background, // '#0B0B0E'
  accentDark: maestroDarkTheme.accent, // '#8E8E93'
  accentLight: maestroLightTheme.accent, // '#6E6E73'
  gold: themeTokens.calendar.bookingColor, // '#d4af37'
  fontFamily: typographyTokens.appFontFamily, // 'Montserrat'
  backdropFilter: glassmorphismTokens.backdropFilter, // 'blur(16px)'
} as const;

export interface OneByProAccessCheckResult {
  authorized: boolean;
  reason?: string;
}

/**
 * Strict RBAC verification for the isolated One By Pro entry point (decision 2026-11-28).
 * Never exposed from ProfileScreen or regular user navigation.
 */
export function verifyOneByProAccess(
  account: UserAccount | null | undefined
): OneByProAccessCheckResult {
  if (!account) {
    return {
      authorized: false,
      reason: 'Acceso denegado: se requiere una cuenta autenticada de One By Pro.',
    };
  }

  if (account.account_status !== 'active') {
    return {
      authorized: false,
      reason: 'Acceso denegado: la cuenta no se encuentra activa.',
    };
  }

  const hasRbacPermission = RBAC.canViewRegisteredAccounts(account);
  const isWhitelisted = (CONCIERGE_ADMIN_WHITELIST as readonly string[]).includes(
    account.email.trim().toLowerCase()
  );

  if (!hasRbacPermission && !isWhitelisted) {
    return {
      authorized: false,
      reason: 'Acceso denegado: área exclusiva para operadores autorizados de One By Pro.',
    };
  }

  if (!hasRbacPermission) {
    return {
      authorized: false,
      reason: 'Acceso denegado: permiso de One By Pro / Concierge no habilitado.',
    };
  }

  return { authorized: true };
}

export interface OneByProAccessScreenProps {
  account: UserAccount | null | undefined;
  authService?: AuthService;
  onAuthorizedEnter?: (user: UserAccount) => void;
  onExit?: () => void;
}

/**
 * Dedicated, isolated entry point ONLY for One By Pro.
 * Enforces RBAC/permission check and rejects non-One By Pro users with a clear Access Denied state.
 */
export const OneByProAccessScreen: React.FC<OneByProAccessScreenProps> = ({
  account,
  authService: providedAuthService,
  onAuthorizedEnter,
  onExit,
}) => {
  const { theme } = useLiquidGlassTheme();
  const authService = useMemo(() => providedAuthService || new AuthService(), [providedAuthService]);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accountsCount, setAccountsCount] = useState<number | null>(null);

  const access = verifyOneByProAccess(account);
  const accentColor = theme.isDark
    ? ONE_BY_PRO_DESIGN_TOKENS.accentDark
    : ONE_BY_PRO_DESIGN_TOKENS.accentLight;

  const handleEnterControl = async () => {
    if (!account) return;
    setError(null);
    try {
      const res = await authService.enterConciergeMode(account.uid);
      const registered = await authService.listRegisteredAccounts(account.uid);
      setAccountsCount(registered.length);
      setStatusMessage('Sesión One By Pro verificada correctamente.');
      onAuthorizedEnter?.(res.user);
    } catch (err: any) {
      setError(err?.message || 'No autorizado para ingresar a One By Pro.');
    }
  };

  return (
    <ScrollView
      style={[
        styles.screen,
        { backgroundColor: theme.isDark ? ONE_BY_PRO_DESIGN_TOKENS.background : theme.background },
      ]}
      contentContainerStyle={styles.content}
    >
      <LiquidGlassCard elevated style={styles.card}>
        <Text style={[styles.badge, { color: ONE_BY_PRO_DESIGN_TOKENS.gold }]}>
          ONE BY PRO · ACCESO AISLADO
        </Text>

        {!access.authorized || !account ? (
          <View style={styles.deniedBox}>
            <Text style={[styles.title, { color: theme.textPrimary }]}>
              Acceso denegado — One By Pro
            </Text>
            <Text style={[styles.body, { color: theme.textSecondary }]}>
              {access.reason ||
                'No tienes permisos para acceder al área exclusiva de One By Pro.'}
            </Text>
            {onExit && (
              <TouchableOpacity
                onPress={onExit}
                style={[styles.secondaryBtn, { borderColor: accentColor }]}
              >
                <Text style={[styles.secondaryBtnText, { color: theme.textPrimary }]}>
                  Salir
                </Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          <View style={styles.grantedBox}>
            <Text style={[styles.title, { color: theme.textPrimary }]}>
              Panel exclusivo One By Pro activo
            </Text>
            <Text style={[styles.body, { color: theme.textSecondary }]}>
              Operador autorizado: {account.display_name} ({account.email})
            </Text>

            <PrimaryButton
              label="Validar sesión One By Pro"
              onPress={handleEnterControl}
            />

            {accountsCount !== null && (
              <Text style={[styles.metricText, { color: ONE_BY_PRO_DESIGN_TOKENS.gold }]}>
                Cuentas registradas verificadas: {accountsCount}
              </Text>
            )}

            {Boolean(statusMessage) && (
              <Text style={[styles.statusText, { color: theme.textPrimary }]}>
                {statusMessage}
              </Text>
            )}

            {Boolean(error) && <Text style={styles.errorText}>{error}</Text>}

            {onExit && (
              <TouchableOpacity
                onPress={onExit}
                style={[styles.secondaryBtn, { borderColor: accentColor }]}
              >
                <Text style={[styles.secondaryBtnText, { color: theme.textSecondary }]}>
                  Cerrar acceso One By Pro
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </LiquidGlassCard>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 14,
  },
  card: {
    gap: 12,
  },
  badge: {
    fontFamily: ONE_BY_PRO_DESIGN_TOKENS.fontFamily,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  deniedBox: {
    gap: 10,
  },
  grantedBox: {
    gap: 12,
  },
  title: {
    fontFamily: ONE_BY_PRO_DESIGN_TOKENS.fontFamily,
    fontSize: 18,
    fontWeight: '700',
  },
  body: {
    fontFamily: ONE_BY_PRO_DESIGN_TOKENS.fontFamily,
    fontSize: 13,
    lineHeight: 19,
  },
  metricText: {
    fontFamily: ONE_BY_PRO_DESIGN_TOKENS.fontFamily,
    fontSize: 13,
    fontWeight: '700',
  },
  statusText: {
    fontFamily: ONE_BY_PRO_DESIGN_TOKENS.fontFamily,
    fontSize: 12,
    fontWeight: '600',
  },
  errorText: {
    fontFamily: ONE_BY_PRO_DESIGN_TOKENS.fontFamily,
    fontSize: 12,
    color: '#F7768E',
  },
  secondaryBtn: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 12,
    alignItems: 'center',
  },
  secondaryBtnText: {
    fontFamily: ONE_BY_PRO_DESIGN_TOKENS.fontFamily,
    fontSize: 13,
    fontWeight: '600',
  },
});
