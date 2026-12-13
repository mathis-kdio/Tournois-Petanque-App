import { useEffect } from 'react';
import { Platform } from 'react-native';
import { refreshPremium } from './premiumStore';
import { revenueCat } from './revenuecat';
import type { RedemptionOutcome } from './revenuecat.common';
import { subscribeSessionLink, type SessionLinkState } from './sessionLink';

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

      let outcome: RedemptionOutcome;
      try {
        outcome = await revenueCat.redeemWebPurchaseFromUrl(href);
      } catch (e) {
        // Erreur transitoire : nouvelle tentative autorisée.
        redemptionAttempted = false;
        console.warn('[RevenueCat] redemption web error', e);
        return;
      }

      if (outcome === 'ignored') {
        return; // pas un lien de redemption : URL intacte, rien à signaler
      }
      if (outcome === 'redeemed') {
        refreshPremium();
      } else if (outcome === 'retryable') {
        console.warn('[RevenueCat] redemption web transitoirement échouée');
      } else {
        console.warn('[RevenueCat] redemption web échouée :', outcome);
      }
      // Échec définitif : on nettoie l'URL pour ne pas retenter en boucle.
      // Une erreur transitoire la laisse intacte pour un nouvel essai.
      if (outcome !== 'retryable') {
        window.history.replaceState({}, '', window.location.pathname);
      }
    };

    return subscribeSessionLink((link) => {
      void attempt(link);
    });
  }, []);
}
