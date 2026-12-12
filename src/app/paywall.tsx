import { useAuth } from '@/components/supabase/SessionProvider';
import { useTheme } from '@/components/ui/theme-provider/ThemeProvider';
import Paywall from '@/screens/paywall';
import { getThemeColor } from '@/utils/theme/theme';
import { Redirect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

const PaywallScreen = () => {
  const { session } = useAuth();
  const { theme } = useTheme();
  const color = getThemeColor(theme);

  if (session === undefined) {
    return null;
  }

  if (!session) {
    return <Redirect href="/connexion" />;
  }

  return (
    <SafeAreaView
      edges={['left', 'right']}
      style={{ flex: 1, backgroundColor: color }}
    >
      <Paywall />
    </SafeAreaView>
  );
};

export default PaywallScreen;
