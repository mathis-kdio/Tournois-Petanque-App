import { useEffect } from 'react';
import { Platform } from 'react-native';
import { refreshPremium } from './premiumStore';
import { isPurchasesConfigured, redeemWebPurchaseFromUrl } from './revenuecat';
import {
  type SessionLinkState,
  subscribeSessionLink,
  whenSessionLinked,
} from './sessionLink';

// Valeurs de WebPurchaseRedemptionResultType (enum runtime) : comparées en
// littéral pour ne pas importer react-native-purchases statiquement sur web.
const RESULT_SUCCESS = 'SUCCESS';
const RESULT_ERROR = 'ERROR';

// Garde anti-double exécution (StrictMode, attente initiale + abonnement).
// Posée de façon synchrone avant le premier await : deux appels concurrents ne
// peuvent pas passer tous les deux.
let redemptionAttempted = false;

/**
 * Traite le lien de retour du paywall web (redemption link RevenueCat).
 *
 * On attend que le SDK soit rattaché au compte (`sessionLink`) avant de redeem :
 * sinon l'achat s'impute à l'identifiant anonyme et le client paie sans statut
 * premium. Le lien ouvert hors session est retenté via l'abonnement.
 */
export function useWebPurchaseRedemption() {
  useEffect(() => {
    if (Platform.OS !== 'web' || !isPurchasesConfigured()) {
      return;
    }

    let cancelled = false;
    const href = window.location.href;

    const attempt = async (link: SessionLinkState) => {
      if (cancelled || link.status !== 'linked' || redemptionAttempted) {
        return;
      }
      redemptionAttempted = true;

      let res: Awaited<ReturnType<typeof redeemWebPurchaseFromUrl>>;
      try {
        res = await redeemWebPurchaseFromUrl(href);
      } catch (e) {
        // Erreur transitoire : nouvelle tentative autorisée.
        redemptionAttempted = false;
        console.warn('[RevenueCat] redemption web error', e);
        return;
      }

      if (cancelled || !res) {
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

    const unsubscribe = subscribeSessionLink((state) => {
      void attempt(state);
    });

    void (async () => {
      const link = await whenSessionLinked();
      if (link.status !== 'linked') {
        // Pas de session ou restauration trop lente : on ne redeem rien et on
        // laisse l'URL intacte. Un logIn ultérieur relancera la tentative.
        if (link.status === 'pending') {
          console.warn(
            '[RevenueCat] redemption reportée : session non rattachée',
          );
        }
        return;
      }
      await attempt(link);
    })();

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);
}
