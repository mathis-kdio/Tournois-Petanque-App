import { Box } from '@/components/ui/box';
import { useGoBack } from '@/hooks/useGoBack';
import { applyCustomerInfo } from '@/services/purchases/premiumStore';
import { revenueCat } from '@/services/purchases/revenuecat';
import type { CustomerInfo } from 'react-native-purchases';
import RevenueCatUI from 'react-native-purchases-ui';
import AchatIndisponible from './components/AchatIndisponible';

const Paywall = () => {
  const goBack = useGoBack();

  if (!revenueCat.isPurchasesConfigured()) {
    return <AchatIndisponible />;
  }

  /**
   * Achat comme restauration : le SDK fournit le `customerInfo`, on l'applique
   * directement (pas de relecture réseau) puis on rend la main.
   */
  const onPremiumObtained = (customerInfo: CustomerInfo) => {
    if (applyCustomerInfo(customerInfo)) {
      goBack();
    }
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
        onDismiss={goBack}
      />
    </Box>
  );
};

export default Paywall;
