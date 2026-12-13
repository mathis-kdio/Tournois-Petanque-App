import { Box } from '@/components/ui/box';
import { useGoBack } from '@/hooks/useGoBack';
import { applyCustomerInfo } from '@/services/purchases/premiumStore';
import type { CustomerInfo } from 'react-native-purchases';
import RevenueCatUI from 'react-native-purchases-ui';

const Paywall = () => {
  const goBack = useGoBack();

  /**
   * Achat comme restauration : le SDK fournit le `customerInfo`, on l'applique
   * directement (pas de relecture réseau) puis on rend la main.
   *
   * Exception assumée à la garde d'époque de `applyCustomerInfo` : ce callback
   * est appelé par le SDK, l'époque de départ de la demande n'y est pas
   * observable. On applique donc une valeur « présente », comme le fait le
   * listener `addCustomerInfoListener`.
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
