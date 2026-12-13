import { Box } from '@/components/ui/box';
import {
  applyCustomerInfo,
  hasPremiumEntitlement,
} from '@/services/purchases/premiumStore';
import { revenueCat } from '@/services/purchases/revenuecat';
import { useRouter } from 'expo-router';
import type { CustomerInfo } from 'react-native-purchases';
import RevenueCatUI from 'react-native-purchases-ui';
import AchatIndisponible from './components/AchatIndisponible';

const Paywall = () => {
  const router = useRouter();

  if (!revenueCat.isPurchasesConfigured()) {
    return <AchatIndisponible />;
  }

  /**
   * Achat comme restauration : le SDK fournit le `customerInfo`, on l'applique
   * directement (pas de relecture réseau) puis on rend la main.
   */
  const onPremiumObtained = (customerInfo: CustomerInfo) => {
    if (!hasPremiumEntitlement(customerInfo)) {
      return;
    }
    applyCustomerInfo(customerInfo);
    router.back();
  };

  return (
    <Box className="flex-1 bg-custom-background">
      <RevenueCatUI.Paywall
        onPurchaseCompleted={({ customerInfo }) =>
          onPremiumObtained(customerInfo)
        }
        onRestoreCompleted={({ customerInfo }) =>
          onPremiumObtained(customerInfo)
        }
        onDismiss={() => router.back()}
      />
    </Box>
  );
};

export default Paywall;
