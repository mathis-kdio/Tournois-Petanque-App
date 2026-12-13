import { useAuth } from '@/components/supabase/SessionProvider';
import { useTheme } from '@/components/ui/theme-provider/ThemeProvider';
import Paywall from '@/screens/paywall';
import AchatIndisponible from '@/screens/paywall/components/AchatIndisponible';
import { revenueCat } from '@/services/purchases/revenuecat';
import { getThemeColor } from '@/utils/theme/theme';
import { Redirect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

const PaywallScreen = () => {
  const { session } = useAuth();
  const { theme } = useTheme();
  const color = getThemeColor(theme);

  if (!session) {
    return <Redirect href="/connexion" />;
  }

  // Garde unique : les deux variantes de `screens/paywall` (`.native.tsx` et
  // `.tsx`) la dupliquaient à l'identique.
  if (!revenueCat.isPurchasesConfigured()) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: color }}>
        <AchatIndisponible />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color }}>
      <Paywall />
    </SafeAreaView>
  );
};

export default PaywallScreen;
