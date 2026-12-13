import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { applyCustomerInfo, getEpoch, refreshPremium } from './premiumStore';
import { urlWithoutRedemptionToken } from './redemptionUrl';
import { revenueCat } from './revenuecat';
import type { RedemptionResult } from './revenuecat.common';
import { subscribeSessionLink, type SessionLinkState } from './sessionLink';

// Garde anti-double exécution (StrictMode, remontage), indexée sur l'URL
// tentée : une même URL de redemption n'est pas rejouée par un remontage, mais
// une URL qui n'est pas un lien de redemption ne bloque plus la suivante.
// Posée de façon synchrone avant le premier await : deux appels concurrents ne
// peuvent pas passer tous les deux.
let attemptedUrl: string | null = null;

/** Délai d'un nouvel essai après un échec transitoire de la redemption. */
const RETRY_DELAY_MS = 5_000;

/** Nombre maximal de nouveaux essais pour une même URL de retour. */
const MAX_REDEMPTION_TRIES = 3;

/**
 * Traite le lien de retour du paywall web (redemption link RevenueCat).
 *
 * On attend que le SDK soit rattaché au compte (`sessionLink`) avant de redeem :
 * sinon l'achat s'impute à l'identifiant anonyme et le client paie sans statut
 * premium. `subscribeSessionLink` publie l'état courant à l'abonnement, donc un
 * seul chemin couvre « déjà rattaché » et « rattaché après coup ».
 *
 * L'échec définitif qui laisse le client sans premium est rendu à l'appelant
 * (`redemptionError`, une clé i18n) pour être affiché : un `console.warn` ne
 * vaut pas un retour visible après un paiement.
 */
export function useWebPurchaseRedemption() {
  const [redemptionError, setRedemptionError] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web' || !revenueCat.isPurchasesConfigured()) {
      return;
    }

    const href = window.location.href;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    // Essais déjà consommés pour cette URL : le compteur remplace un simple
    // booléen, qui bloquait définitivement au deuxième échec transitoire.
    let tries = 0;
    let lastLink: SessionLinkState | null = null;

    const attempt = async (link: SessionLinkState) => {
      lastLink = link;
      if (link.status !== 'linked' || attemptedUrl === href) {
        return;
      }
      attemptedUrl = href;

      // Époque capturée avant l'appel : si le compte change pendant la
      // redemption, le `customerInfo` reçu ne doit pas écraser le statut du
      // nouveau compte. Le paywall natif, lui, reçoit son `customerInfo` dans un
      // callback du SDK (époque de départ non observable) et applique donc une
      // valeur « présente », comme le listener `addCustomerInfoListener`.
      const epochAtStart = getEpoch();

      let redemption: RedemptionResult;
      try {
        redemption = await revenueCat.redeemWebPurchaseFromUrl(href);
      } catch (e) {
        // Erreur transitoire : nouvelle tentative autorisée.
        attemptedUrl = null;
        console.warn('[RevenueCat] redemption web error', e);
        return;
      }

      const { outcome, customerInfo } = redemption;

      if (outcome === 'ignored' || outcome === 'unconfigured') {
        // Pas un lien de redemption, ou SDK non configuré : URL intacte.
        return;
      }
      if (outcome === 'redeemed') {
        // Le SDK vient de fournir l'état : l'appliquer directement évite une
        // fenêtre « non-premium » le temps de la relecture réseau.
        if (!customerInfo || !applyCustomerInfo(customerInfo, epochAtStart)) {
          void refreshPremium();
        }
      } else if (outcome === 'retryable') {
        console.warn('[RevenueCat] redemption web transitoirement échouée');
        // Échec transitoire : l'URL reste intacte. Chaque nouvel essai consomme
        // une tentative, et au-delà du plafond on s'arrête : sans cela le timer
        // relancerait la même URL indéfiniment. La garde est rouverte après
        // chaque échec transitoire, car le lien de session n'est pas republié
        // pour ce compte : le timer est le seul moyen de retenter.
        if (tries < MAX_REDEMPTION_TRIES) {
          tries += 1;
          attemptedUrl = null;
          // Un seul timer à la fois : deux essais ne peuvent pas s'empiler.
          if (!retryTimer) {
            retryTimer = setTimeout(() => {
              retryTimer = null;
              if (lastLink) {
                void attempt(lastLink);
              }
            }, RETRY_DELAY_MS);
          }
        } else {
          console.warn(
            '[RevenueCat] redemption web : nombre maximal de tentatives atteint',
          );
        }
      } else if (outcome === 'belongs-to-other-user') {
        // L'achat est rattaché à un autre compte : le jeton reste valable pour
        // le bon compte, l'URL est donc conservée et l'erreur remontée.
        console.warn(
          '[RevenueCat] redemption web : achat rattaché à un autre compte',
        );
        setRedemptionError('redemption_erreur_autre_compte');
      } else {
        // 'expired' ou 'failed' : jeton mort, inutile de retenter. Pas de
        // message : le lien est simplement nettoyé, sans erreur de paiement
        // affichée à un client qui n'a peut-être jamais payé.
        console.warn('[RevenueCat] redemption web échouée :', outcome);
      }
      // Nettoyage de l'URL : succès (docs/plan-revenuecat.md), jeton expiré ou
      // invalide. Un échec transitoire et un achat rattaché à un autre compte
      // conservent leur jeton : il reste utilisable.
      if (
        outcome === 'redeemed' ||
        outcome === 'expired' ||
        outcome === 'failed'
      ) {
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

  return { redemptionError };
}
