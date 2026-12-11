import { useEffect } from 'react';
import { Platform } from 'react-native';
import { refreshPremium } from './premiumStore';
import { isPurchasesConfigured, redeemWebPurchaseFromUrl } from './revenuecat';

// Valeurs de WebPurchaseRedemptionResultType (enum runtime) : comparées en
// littéral pour ne pas importer react-native-purchases statiquement sur web.
const RESULT_SUCCESS = 'SUCCESS';
const RESULT_ERROR = 'ERROR';

// Garde contre la double exécution de l'effet (StrictMode en dev).
let redemptionAttempted = false;

export function useWebPurchaseRedemption() {
  useEffect(() => {
    if (
      Platform.OS !== 'web' ||
      !isPurchasesConfigured() ||
      redemptionAttempted
    ) {
      return;
    }
    redemptionAttempted = true;
    const href = window.location.href;
    redeemWebPurchaseFromUrl(href)
      .then((res) => {
        if (!res) {
          return; // pas un lien de redemption
        }
        if (res.result === RESULT_SUCCESS) {
          refreshPremium();
          window.history.replaceState({}, '', window.location.pathname);
          return;
        }
        console.warn('[RevenueCat] redemption web échouée :', res.result);
        if (res.result !== RESULT_ERROR) {
          // Échec définitif (token invalide/expiré, achat d'un autre compte) :
          // on nettoie l'URL pour ne pas retenter en boucle. Une erreur
          // transitoire laisse l'URL intacte pour permettre un nouvel essai.
          window.history.replaceState({}, '', window.location.pathname);
        }
      })
      .catch((e) => {
        redemptionAttempted = false;
        console.warn('[RevenueCat] redemption web error', e);
      });
  }, []);
}
