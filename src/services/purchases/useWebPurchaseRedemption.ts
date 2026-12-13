import { useEffect } from 'react';
import { Platform } from 'react-native';
import { refreshPremium } from './premiumStore';
import { revenueCat } from './revenuecat';
import { subscribeSessionLink, type SessionLinkState } from './sessionLink';

// Valeurs de WebPurchaseRedemptionResultType (enum runtime) : comparées en
// littéral pour ne pas importer react-native-purchases statiquement sur web.
const RESULT_SUCCESS = 'SUCCESS';
const RESULT_ERROR = 'ERROR';

// Garde anti-double exécution (StrictMode, remontage).
// Posée de façon synchrone avant le premier await : deux appels concurrents ne
// peuvent pas passer tous les deux.
let redemptionAttempted = false;

/**
 * Traite le lien de retour du paywall web (redemption link RevenueCat).
 *
 * On attend que le SDK soit rattaché au compte (`sessionLink`) avant de redeem :
 * sinon l'achat s'impute à l'identifiant anonyme et le client paie sans statut
 * premium. `subscribeSessionLink` publie l'état courant à l'abonnement, donc un
 * seul chemin couvre « déjà rattaché » et « rattaché après coup ».
 */
export function useWebPurchaseRedemption() {
  useEffect(() => {
    if (Platform.OS !== 'web' || !revenueCat.isPurchasesConfigured()) {
      return;
    }

    const href = window.location.href;

    const attempt = async (link: SessionLinkState) => {
      if (link.status !== 'linked' || redemptionAttempted) {
        return;
      }
      redemptionAttempted = true;

      let res: Awaited<ReturnType<typeof revenueCat.redeemWebPurchaseFromUrl>>;
      try {
        res = await revenueCat.redeemWebPurchaseFromUrl(href);
      } catch (e) {
        // Erreur transitoire : nouvelle tentative autorisée.
        redemptionAttempted = false;
        console.warn('[RevenueCat] redemption web error', e);
        return;
      }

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
        // Échec définitif : on nettoie l'URL pour ne pas retenter en boucle.
        // Une erreur transitoire la laisse intacte pour un nouvel essai.
        window.history.replaceState({}, '', window.location.pathname);
      }
    };

    return subscribeSessionLink((link) => {
      void attempt(link);
    });
  }, []);
}
