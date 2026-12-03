import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AuthService, ModeSwitchSplash } from '../../auth/AuthService';
import { FloatingProfileService } from '../../profile/FloatingProfileService';
import {
  LIQUID_GLASS_THEMES,
  LiquidGlassThemeMode,
  useLiquidGlassTheme,
} from '../../theme/liquidGlass';
import {
  glassmorphismTokens,
  maestroDarkTheme,
  maestroLightTheme,
  themeTokens,
  typographyTokens,
} from '../../theme/tokens';
import { ThemeMode, ThemePalette } from '../../types/profile';
import { User, UserAccount } from '../../types/user';
import { LiquidGlassCard, PrimaryButton } from '../components/LiquidGlassCard';
import { SuitcaseSplash } from '../components/SuitcaseSplash';

export const PROFILE_DESIGN_TOKENS = {
  background: maestroDarkTheme.background, // '#0B0B0E'
  accentDark: maestroDarkTheme.accent, // '#8E8E93'
  accentLight: maestroLightTheme.accent, // '#6E6E73'
  gold: themeTokens.calendar.bookingColor, // '#d4af37'
  fontFamily: typographyTokens.appFontFamily, // 'Montserrat'
  backdropFilter: glassmorphismTokens.backdropFilter, // 'blur(16px)'
} as const;

const THEME_MODES: LiquidGlassThemeMode[] = ['dark', 'light', 'mono_dark', 'mono_light'];

function toLegacyThemeMode(mode: LiquidGlassThemeMode): ThemeMode {
  return mode === 'light' || mode === 'mono_light' ? 'claro' : 'oscuro';
}

function toLegacyUser(account: UserAccount): User {
  const legacyTheme = account.theme === 'light' ? 'claro' : 'oscuro';
  return {
    id: account.uid,
    nombre: account.display_name,
    email: account.email,
    telefono: account.phone,
    rol: account.roles.includes('ally') ? 'xperience' : 'turista',
    tema: legacyTheme,
    bank: account.bank || { clabeLast4: '0000', titular: account.display_name },
    socialLinks: account.socialLinks,
  };
}

export async function switchProfileMode(
  authService: AuthService,
  uid: string,
  targetMode: 'viajero' | 'aliado'
): Promise<{ user: UserAccount; splash: ModeSwitchSplash }> {
  return authService.switchMode(uid, targetMode);
}

export async function updateProfileThemeMode(
  account: UserAccount,
  nextMode: LiquidGlassThemeMode,
  profileService: FloatingProfileService,
  setMode: (mode: LiquidGlassThemeMode) => void
): Promise<{ account: UserAccount; palette: ThemePalette }> {
  setMode(nextMode);
  const legacyTheme = toLegacyThemeMode(nextMode);
  const legacyUser = toLegacyUser(account);
  await profileService.updateUserTheme(legacyUser, legacyTheme);
  const palette = profileService.getThemePalette(legacyTheme);
  return {
    account: {
      ...account,
      theme: legacyTheme === 'claro' ? 'light' : 'dark',
    },
    palette,
  };
}

export interface ProfileScreenProps {
  account: UserAccount;
  authService?: AuthService;
  profileService?: FloatingProfileService;
  onAccountUpdated?: (updated: UserAccount) => void;
  onModeSwitchSplash?: (splash: ModeSwitchSplash) => void;
  onLogout: () => void;
}

/**
 * User Profile Screen (Design v6 + Admin Access Rule 2026-11-28):
 * - Displays user profile details, wallet balance, allergies, and current mode.
 * - Mode switching (Viajero/Explorador <-> Aliado) via AuthService with 900ms splash.
 * - Theme mode selector (dark, light, mono_dark, mono_light) via FloatingProfileService.
 * - NEVER shows, links, or offers any Admin or One By Pro area.
 */
export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  account,
  authService: providedAuthService,
  profileService: providedProfileService,
  onAccountUpdated,
  onModeSwitchSplash,
  onLogout,
}) => {
  const { theme, mode, setMode } = useLiquidGlassTheme();
  const authService = useMemo(() => providedAuthService || new AuthService(), [providedAuthService]);
  const profileService = useMemo(
    () => providedProfileService || new FloatingProfileService(),
    [providedProfileService]
  );

  const [switchingSplash, setSwitchingSplash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentMode = account.mode === 'aliado' ? 'aliado' : 'viajero';
  const nextMode: 'viajero' | 'aliado' = currentMode === 'viajero' ? 'aliado' : 'viajero';
  const accentColor = theme.isDark ? PROFILE_DESIGN_TOKENS.accentDark : PROFILE_DESIGN_TOKENS.accentLight;

  if (switchingSplash) {
    return (
      <SuitcaseSplash
        variant="mode_switch"
        onFinish={() => setSwitchingSplash(false)}
      />
    );
  }

  const handleModeToggle = async () => {
    setError(null);
    try {
      setSwitchingSplash(true);
      const res = await switchProfileMode(authService, account.uid, nextMode);
      onModeSwitchSplash?.(res.splash);
      onAccountUpdated?.(res.user);
    } catch (err: any) {
      setSwitchingSplash(false);
      setError(err?.message || 'No se pudo cambiar de modo.');
    }
  };

  const handleSelectTheme = async (selectedMode: LiquidGlassThemeMode) => {
    setError(null);
    try {
      const res = await updateProfileThemeMode(account, selectedMode, profileService, setMode);
      onAccountUpdated?.(res.account);
    } catch (err: any) {
      setError(err?.message || 'No se pudo actualizar el tema.');
    }
  };

  const formattedBalance = Number(account.wallet?.balance_mxn || 0).toLocaleString('en-US');

  return (
    <ScrollView
      style={[
        styles.screen,
        { backgroundColor: theme.isDark ? PROFILE_DESIGN_TOKENS.background : theme.background },
      ]}
      contentContainerStyle={styles.content}
    >
      {/* Profile Identity Card */}
      <LiquidGlassCard elevated style={styles.card}>
        <View style={styles.identityHeader}>
          <View style={[styles.avatarCircle, { borderColor: accentColor }]}>
            <Text style={[styles.avatarInitial, { color: theme.textPrimary }]}>
              {account.display_name.slice(0, 1).toUpperCase()}
            </Text>
          </View>
          <View style={styles.identityMeta}>
            <Text style={[styles.name, { color: theme.textPrimary }]}>
              {account.display_name}
            </Text>
            <Text style={[styles.detailText, { color: theme.textSecondary }]}>
              {account.email}
            </Text>
            {Boolean(account.phone) && (
              <Text style={[styles.detailText, { color: theme.textSecondary }]}>
                {account.phone}
              </Text>
            )}
          </View>
          {account.is_vip && (
            <View style={[styles.vipBadge, { borderColor: PROFILE_DESIGN_TOKENS.gold }]}>
              <Text style={[styles.vipText, { color: PROFILE_DESIGN_TOKENS.gold }]}>VIP</Text>
            </View>
          )}
        </View>

        <View style={[styles.divider, { backgroundColor: theme.glassBorder }]} />

        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Text style={[styles.statLabel, { color: theme.textSecondary }]}>Wallet Hype</Text>
            <Text style={[styles.walletAmount, { color: PROFILE_DESIGN_TOKENS.gold }]}>
              ${formattedBalance} {account.wallet?.currency || 'MXN'}
            </Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statLabel, { color: theme.textSecondary }]}>Modo activo</Text>
            <Text style={[styles.statValue, { color: theme.textPrimary }]}>
              {currentMode === 'aliado' ? 'Aliado (B2B)' : 'Explorador (B2C)'}
            </Text>
          </View>
        </View>

        {account.allergies && account.allergies.length > 0 && (
          <View style={styles.allergiesRow}>
            <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
              Preferencias / Alergias: {account.allergies.join(', ')}
            </Text>
          </View>
        )}
      </LiquidGlassCard>

      {/* Single-Account Mode Switch Card */}
      <LiquidGlassCard style={styles.card}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
          Cambio de modo
        </Text>
        <Text style={[styles.detailText, { color: theme.textSecondary }]}>
          Cambia entre Explorador y Aliado con la misma cuenta.
        </Text>
        <PrimaryButton
          label={
            nextMode === 'aliado'
              ? 'Cambiar a modo Aliado'
              : 'Cambiar a modo Explorador'
          }
          onPress={handleModeToggle}
        />
      </LiquidGlassCard>

      {/* Theme Mode Selector (Dark / Light / Mono Dark / Mono Light) */}
      <LiquidGlassCard style={styles.card}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
          Apariencia Liquid Glass
        </Text>
        <View style={styles.themeGrid}>
          {THEME_MODES.map((m) => {
            const preset = LIQUID_GLASS_THEMES[m];
            const selected = mode === m;
            return (
              <TouchableOpacity
                key={m}
                onPress={() => handleSelectTheme(m)}
                style={[
                  styles.themeChip,
                  {
                    backgroundColor: selected ? accentColor : theme.glassSurface,
                    borderColor: selected ? accentColor : theme.glassBorder,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.themeChipText,
                    { color: selected ? '#FFFFFF' : theme.textPrimary },
                  ]}
                >
                  {preset.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </LiquidGlassCard>

      {Boolean(error) && (
        <Text style={styles.errorText}>{error}</Text>
      )}

      <TouchableOpacity
        onPress={onLogout}
        style={[styles.logoutBtn, { borderColor: theme.glassBorder }]}
      >
        <Text style={[styles.logoutText, { color: theme.textSecondary }]}>
          Cerrar sesión
        </Text>
      </TouchableOpacity>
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
  identityHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatarCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: {
    fontFamily: PROFILE_DESIGN_TOKENS.fontFamily,
    fontSize: 20,
    fontWeight: '700',
  },
  identityMeta: {
    flex: 1,
    gap: 2,
  },
  name: {
    fontFamily: PROFILE_DESIGN_TOKENS.fontFamily,
    fontSize: 18,
    fontWeight: '700',
  },
  detailText: {
    fontFamily: PROFILE_DESIGN_TOKENS.fontFamily,
    fontSize: 12,
  },
  vipBadge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  vipText: {
    fontFamily: PROFILE_DESIGN_TOKENS.fontFamily,
    fontSize: 11,
    fontWeight: '700',
  },
  divider: {
    height: 1,
    width: '100%',
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  statBox: {
    flex: 1,
    gap: 4,
  },
  statLabel: {
    fontFamily: PROFILE_DESIGN_TOKENS.fontFamily,
    fontSize: 11,
    fontWeight: '600',
  },
  statValue: {
    fontFamily: PROFILE_DESIGN_TOKENS.fontFamily,
    fontSize: 14,
    fontWeight: '700',
  },
  walletAmount: {
    fontFamily: PROFILE_DESIGN_TOKENS.fontFamily,
    fontSize: 15,
    fontWeight: '700',
  },
  allergiesRow: {
    paddingTop: 4,
  },
  sectionTitle: {
    fontFamily: PROFILE_DESIGN_TOKENS.fontFamily,
    fontSize: 15,
    fontWeight: '700',
  },
  themeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  themeChip: {
    flexBasis: '47%',
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  themeChipText: {
    fontFamily: PROFILE_DESIGN_TOKENS.fontFamily,
    fontSize: 12,
    fontWeight: '600',
  },
  errorText: {
    fontFamily: PROFILE_DESIGN_TOKENS.fontFamily,
    fontSize: 12,
    color: '#F7768E',
    textAlign: 'center',
  },
  logoutBtn: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 12,
    alignItems: 'center',
  },
  logoutText: {
    fontFamily: PROFILE_DESIGN_TOKENS.fontFamily,
    fontSize: 13,
    fontWeight: '600',
  },
});
