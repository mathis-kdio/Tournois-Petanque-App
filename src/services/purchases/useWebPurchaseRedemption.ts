import { useEffect } from 'react';
import { Platform } from 'react-native';
import { refreshPremium } from './premiumStore';
import { urlWithoutRedemptionToken } from './redemptionUrl';
import { revenueCat } from './revenuecat';
import type { RedemptionOutcome } from './revenuecat.common';
import { subscribeSessionLink, type SessionLinkState } from './sessionLink';

// Garde anti-double exécution (StrictMode, remontage).
// Posée de façon synchrone avant le premier await : deux appels concurrents ne
// peuvent pas passer tous les deux.
let redemptionAttempted = false;

/** Délai d'un nouvel essai après un échec transitoire de la redemption. */
const RETRY_DELAY_MS = 5_000;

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
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retried = false;
    let lastLink: SessionLinkState | null = null;

    const attempt = async (link: SessionLinkState) => {
      lastLink = link;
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
        void refreshPremium();
      } else if (outcome === 'retryable') {
        // Échec transitoire : l'URL reste intacte et la garde est rouverte,
        // sinon plus aucun essai n'est possible dans la session (le lien de
        // session n'est pas republié pour ce compte).
        redemptionAttempted = false;
        console.warn('[RevenueCat] redemption web transitoirement échouée');
        if (!retried) {
          retried = true;
          retryTimer = setTimeout(() => {
            retryTimer = null;
            if (lastLink) {
              void attempt(lastLink);
            }
          }, RETRY_DELAY_MS);
        }
      } else {
        console.warn('[RevenueCat] redemption web échouée :', outcome);
      }
      // Échec définitif : on retire le jeton pour ne pas retenter en boucle.
      // Une erreur transitoire laisse l'URL intacte pour le nouvel essai.
      if (outcome !== 'retryable') {
        window.history.replaceState(
          {},
          '',
          urlWithoutRedemptionToken(window.location.href),
        );
      }
    };

    const unsubscribe = subscribeSessionLink((link) => {
      void attempt(link);
    });

    return () => {
      if (retryTimer) {
        clearTimeout(retryTimer);
      }
      unsubscribe();
    };
  }, []);
}
