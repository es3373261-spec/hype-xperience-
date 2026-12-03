import React, { useMemo, useState } from 'react';
import { SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AuthService } from '../auth/AuthService';
import { FeedCalendarService } from '../calendar/FeedCalendarService';
import { CatalogManager } from '../catalog/CatalogManager';
import { ClubService } from '../club/ClubService';
import { ConciergeAuraService } from '../concierge/ConciergeAuraService';
import { HypeControlService } from '../control/hypeControlService';
import { initializeFirebase } from '../firebase/config';
import { FloatingProfileService } from '../profile/FloatingProfileService';
import { TaxiService } from '../taxi/TaxiService';
import {
  LiquidGlassThemeProvider,
  useLiquidGlassTheme,
} from '../theme/liquidGlass';
import { brandTokens } from '../theme/tokens';
import { TouristService } from '../tourist/TouristService';
import { User, UserAccount } from '../types/user';
import { WalletService } from '../wallet/WalletService';
import { BottomStackBar, ExplorerTab } from './components/BottomStackBar';
import { OpaqueHelpSheet } from './components/LiquidGlassCard';
import { ProfileFloatingCard } from './components/ProfileFloatingCard';
import { SuitcaseSplash } from './components/SuitcaseSplash';
import { AllyDashboardScreen } from './screens/AllyDashboardScreen';
import { AllyVenueScreen } from './screens/AllyVenueScreen';
import { AuthScreen } from './screens/AuthScreen';
import { ConciergeAuraScreen } from './screens/ConciergeAuraScreen';
import { ExplorarScreen } from './screens/ExplorarScreen';
import { FeedScreen } from './screens/FeedScreen';
import { OneByProAccessScreen } from './screens/OneByProAccessScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { TaxiScreen } from './screens/TaxiScreen';
import { TicketsScreen } from './screens/TicketsScreen';
import { WalletScreen } from './screens/WalletScreen';

export interface HypeAppProps {
  /**
   * Dedicated One By Pro entry point (decision 2026-11-28).
   * OneByProAccessScreen is NEVER reachable from AuthScreen, ProfileScreen,
   * FeedScreen, or any Explorer/Ally UI.
   */
  dedicatedOneByProEntry?: boolean;
  initialOneByProAccount?: UserAccount | null;
  initialAccount?: UserAccount | null;
  skipInitialSplash?: boolean;
}

type ExplorerSubView = 'aura' | 'profile' | null;
type AllySubView = 'dashboard' | 'venue';

function toLegacyUser(account: UserAccount): User {
  return {
    id: account.uid,
    nombre: account.display_name,
    email: account.email,
    telefono: account.phone,
    rol:
      account.mode === 'concierge'
        ? 'admin_hype'
        : account.mode === 'aliado'
          ? 'alimentos_bebidas'
          : 'turista',
    tema: account.theme === 'light' ? 'claro' : 'oscuro',
    bank: account.bank ?? { clabeLast4: '0000', titular: account.display_name },
    socialLinks: account.socialLinks,
  };
}

const HypeAppInner: React.FC<HypeAppProps> = ({
  dedicatedOneByProEntry = false,
  initialOneByProAccount = null,
  initialAccount = null,
  skipInitialSplash = false,
}) => {
  const { theme } = useLiquidGlassTheme();

  const services = useMemo(() => {
    initializeFirebase({ mode: 'mock' });
    const authService = new AuthService();
    const catalogManager = new CatalogManager();
    const walletService = new WalletService();
    const touristService = new TouristService(catalogManager, walletService);
    const taxiService = new TaxiService(walletService);
    const feedCalendarService = new FeedCalendarService(touristService, catalogManager);
    const conciergeService = new ConciergeAuraService(catalogManager);
    const clubService = new ClubService(catalogManager, walletService);
    const hypeControlService = new HypeControlService(walletService, catalogManager);
    const profileService = new FloatingProfileService();
    return {
      authService,
      catalogManager,
      walletService,
      touristService,
      taxiService,
      feedCalendarService,
      conciergeService,
      clubService,
      hypeControlService,
      profileService,
    };
  }, []);

  const [splashVariant, setSplashVariant] = useState<'first_load' | 'mode_switch' | null>(
    skipInitialSplash ? null : 'first_load'
  );
  const [account, setAccount] = useState<UserAccount | null>(initialAccount);
  const [activeTab, setActiveTab] = useState<ExplorerTab>('Feed');
  const [explorerSubView, setExplorerSubView] = useState<ExplorerSubView>(null);
  const [allySubView, setAllySubView] = useState<AllySubView>('dashboard');
  const [profileOpen, setProfileOpen] = useState(false);
  const [auraReply, setAuraReply] = useState<{ title: string; body: string } | null>(null);

  if (splashVariant) {
    return (
      <SuitcaseSplash
        variant={splashVariant}
        onFinish={() => setSplashVariant(null)}
      />
    );
  }

  // Dedicated One By Pro entry point (isolated from Explorer/Ally/Auth/Profile UI)
  if (dedicatedOneByProEntry) {
    return (
      <OneByProAccessScreen
        account={account ?? initialOneByProAccount ?? null}
        authService={services.authService}
        onAuthorizedEnter={(authorizedUser) => setAccount(authorizedUser)}
      />
    );
  }

  if (!account) {
    return (
      <AuthScreen
        onRegister={async (data) => {
          const res = await services.authService.registerMinimalAccount(data);
          setAccount(res.user);
        }}
      />
    );
  }

  const legacyUser = toLegacyUser(account);

  const handleToggleMode = async (targetMode: 'viajero' | 'aliado') => {
    setSplashVariant('mode_switch');
    setExplorerSubView(null);
    const res = await services.authService.switchMode(account.uid, targetMode);
    setAccount(res.user);
  };

  const handleSelectTab = (tab: ExplorerTab) => {
    setExplorerSubView(null);
    setActiveTab(tab);
  };

  const handleAuraPrompt = async (prompt: string) => {
    setExplorerSubView('aura');
    try {
      const envCfg = process.env.EXPO_PUBLIC_FIREBASE_API_KEY;
      if (envCfg) {
        const fb = initializeFirebase({ mode: 'sdk', useLiveSdkClient: true });
        if (fb.functions) {
          // eslint-disable-next-line @typescript-eslint/no-var-requires
          const { httpsCallable } = require('firebase/functions');
          const callAura = httpsCallable(fb.functions, 'chatWithAura');
          const res: any = await callAura({ message: prompt });
          if (res?.data?.mensaje_al_usuario) {
            const fin = res.data.resumen_financiero;
            const breakdownText = fin
              ? `\n\nSubtotal aliados: $${fin.subtotal_aliados} MXN\nGestión Concierge (15%): $${fin.comision_concierge_15_pct} MXN\nTotal: $${fin.total_cliente_mxn} MXN (sujeto a verificación del Concierge)`
              : '';
            setAuraReply({
              title:
                res.data.estado_cotizacion === 'borrador_listo'
                  ? 'Aura · Borrador enviado a Concierge'
                  : 'Aura · Concierge IA',
              body: `${res.data.mensaje_al_usuario}${breakdownText}`,
            });
          }
        }
      }
    } catch {
      // Fallback to local ConciergeAuraScreen flow when running without live Firebase Auth token
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      {/* Top Bar: Wordmark + Top-Right Profile Avatar */}
      <View style={[styles.topBar, { borderBottomColor: theme.glassBorder }]}>
        <View style={styles.brandRow}>
          <Text style={[styles.wordmarkPrimary, { color: theme.textPrimary }]}>
            {brandTokens.wordmark.primary.text}
          </Text>
          <Text style={[styles.wordmarkSecondary, { color: theme.textSecondary }]}>
            {brandTokens.wordmark.secondary.text}
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => setProfileOpen(true)}
          style={[
            styles.profileTrigger,
            { backgroundColor: theme.glassSurface, borderColor: theme.glassBorder },
          ]}
        >
          <View style={[styles.avatarCircle, { backgroundColor: theme.accent }]}>
            <Text style={styles.avatarInitial}>
              {account.display_name.slice(0, 1).toUpperCase()}
            </Text>
          </View>
          <Text style={[styles.modePillText, { color: theme.textPrimary }]}>
            {account.mode === 'aliado' ? 'Aliado' : 'Explorador'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Ally Mode Sub-view Switcher: Dashboard <-> Venue (Carta, Cocina, Mesas, Staff QR) */}
      {account.mode === 'aliado' && (
        <View style={[styles.subNavRow, { borderBottomColor: theme.glassBorder }]}>
          <TouchableOpacity
            onPress={() => setAllySubView('dashboard')}
            style={[
              styles.subNavPill,
              {
                backgroundColor:
                  allySubView === 'dashboard' ? theme.primaryButtonBg : theme.glassSurface,
                borderColor:
                  allySubView === 'dashboard' ? theme.primaryButtonBg : theme.glassBorder,
              },
            ]}
          >
            <Text
              style={[
                styles.subNavText,
                {
                  color:
                    allySubView === 'dashboard' ? theme.primaryButtonText : theme.textPrimary,
                },
              ]}
            >
              Panel Aliado
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setAllySubView('venue')}
            style={[
              styles.subNavPill,
              {
                backgroundColor:
                  allySubView === 'venue' ? theme.primaryButtonBg : theme.glassSurface,
                borderColor: allySubView === 'venue' ? theme.primaryButtonBg : theme.glassBorder,
              },
            ]}
          >
            <Text
              style={[
                styles.subNavText,
                {
                  color: allySubView === 'venue' ? theme.primaryButtonText : theme.textPrimary,
                },
              ]}
            >
              Venue · Carta & Staff QR
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Explorer Sub-view Back Bar (Aura / Profile) */}
      {account.mode === 'viajero' && explorerSubView !== null && (
        <View style={[styles.subNavRow, { borderBottomColor: theme.glassBorder }]}>
          <TouchableOpacity
            onPress={() => setExplorerSubView(null)}
            style={[
              styles.subNavPill,
              { backgroundColor: theme.glassSurface, borderColor: theme.glassBorder },
            ]}
          >
            <Text style={[styles.subNavText, { color: theme.textPrimary }]}>
              ← Volver a {activeTab}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Main Content */}
      <View style={styles.content}>
        {account.mode === 'aliado' ? (
          allySubView === 'venue' ? (
            <AllyVenueScreen
              account={account}
              legacyUser={legacyUser}
              allyId={account.staff_ally_id || 'ally_mariscos_rulos'}
              allyName="Mariscos Rulo's"
              clubService={services.clubService}
              hypeControlService={services.hypeControlService}
              catalogManager={services.catalogManager}
            />
          ) : (
            <AllyDashboardScreen
              account={account}
              catalog={services.catalogManager}
              clubService={services.clubService}
              authService={services.authService}
              controlService={services.hypeControlService}
            />
          )
        ) : explorerSubView === 'aura' ? (
          <ConciergeAuraScreen
            user={{ ...legacyUser, concierge_access: account.concierge_access }}
            conciergeService={services.conciergeService}
            controlService={services.hypeControlService}
          />
        ) : explorerSubView === 'profile' ? (
          <ProfileScreen
            account={account}
            authService={services.authService}
            profileService={services.profileService}
            onAccountUpdated={(updated) => setAccount(updated)}
            onModeSwitchSplash={() => setSplashVariant('mode_switch')}
            onLogout={() => {
              setExplorerSubView(null);
              setAccount(null);
            }}
          />
        ) : activeTab === 'Feed' ? (
          <FeedScreen
            user={legacyUser}
            catalogManager={services.catalogManager}
            walletService={services.walletService}
            touristService={services.touristService}
            taxiService={services.taxiService}
            feedCalendarService={services.feedCalendarService}
            onQuickBookResult={() => setActiveTab('Tickets')}
            onOpenTaxi={() => setActiveTab('Taxi')}
            onOpenWallet={() => setActiveTab('Wallet')}
          />
        ) : activeTab === 'Explorar' ? (
          <ExplorarScreen
            catalog={services.catalogManager}
            feedCalendarService={services.feedCalendarService}
            touristService={services.touristService}
            user={legacyUser}
            onBookItem={() => setActiveTab('Tickets')}
          />
        ) : activeTab === 'Tickets' ? (
          <TicketsScreen
            user={legacyUser}
            touristService={services.touristService}
            clubService={services.clubService}
            controlService={services.hypeControlService}
          />
        ) : activeTab === 'Taxi' ? (
          <TaxiScreen
            taxiService={services.taxiService}
            currentUser={legacyUser}
            hasConciergePermission={Boolean(account.concierge_access)}
          />
        ) : (
          <WalletScreen
            walletService={services.walletService}
            user={legacyUser}
            account={account}
            onRechargeSuccess={(newBalance) => {
              setAccount((prev) =>
                prev
                  ? { ...prev, wallet: { ...prev.wallet, balance_mxn: newBalance } }
                  : prev
              );
            }}
            onWithdrawalSuccess={(remainingBalance) => {
              setAccount((prev) =>
                prev
                  ? { ...prev, wallet: { ...prev.wallet, balance_mxn: remainingBalance } }
                  : prev
              );
            }}
          />
        )}
      </View>

      {/* Fixed Bottom Stack: Nav Bar ABOVE Aura Pill Bar (Explorer mode) */}
      {account.mode === 'viajero' && (
        <BottomStackBar
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          onSendAuraPrompt={handleAuraPrompt}
        />
      )}

      <ProfileFloatingCard
        visible={profileOpen}
        account={account}
        onClose={() => setProfileOpen(false)}
        onToggleMode={handleToggleMode}
        onOpenFullProfile={() => setExplorerSubView('profile')}
        onEnterConcierge={() => setExplorerSubView('aura')}
        onLogout={() => {
          setProfileOpen(false);
          setExplorerSubView(null);
          setAccount(null);
        }}
      />

      <OpaqueHelpSheet
        visible={Boolean(auraReply)}
        title={auraReply?.title || ''}
        body={auraReply?.body || ''}
        onClose={() => setAuraReply(null)}
      />
    </SafeAreaView>
  );
};

export const HypeApp: React.FC<HypeAppProps> = (props) => (
  <LiquidGlassThemeProvider initialMode="dark">
    <HypeAppInner {...props} />
  </LiquidGlassThemeProvider>
);

export default HypeApp;

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  wordmarkPrimary: {
    fontFamily: 'Montserrat',
    fontSize: 18,
    fontWeight: '800',
  },
  wordmarkSecondary: {
    fontFamily: 'Montserrat',
    fontSize: 13,
    fontWeight: '300',
    letterSpacing: 2.2,
  },
  profileTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    paddingVertical: 4,
    paddingLeft: 4,
    paddingRight: 10,
    gap: 8,
  },
  avatarCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: {
    fontFamily: 'Montserrat',
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  modePillText: {
    fontFamily: 'Montserrat',
    fontSize: 12,
    fontWeight: '600',
  },
  subNavRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  subNavPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  subNavText: {
    fontFamily: 'Montserrat',
    fontSize: 12,
    fontWeight: '600',
  },
  content: {
    flex: 1,
  },
});
