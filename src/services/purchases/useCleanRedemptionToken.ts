import { useEffect } from 'react';
import { Platform } from 'react-native';
import { hasRedemptionToken, urlWithoutRedemptionToken } from './redemptionUrl';

/**
 * Retire le jeton de redemption d'une URL de retour web.
 *
 * L'achat web passe par le paywall hébergé RevenueCat (Stripe) et porte déjà
 * `app_user_id` : l'entitlement arrive donc avec le compte, sans étape de
 * redemption. Le SDK 11 ne la supporte d'ailleurs pas en mode navigateur
 * (`redeemWebPurchase` lève « not supported on web platform »). Le jeton est
 * nettoyé dans tous les cas : inutile côté client, il resterait sinon dans
 * l'URL et dans l'historique du navigateur.
 */
export function useCleanRedemptionToken(): void {
  useEffect(() => {
    if (Platform.OS !== 'web') {
      return;
    }
    const href = window.location.href;
    if (!hasRedemptionToken(href)) {
      return;
    }
    window.history.replaceState({}, '', urlWithoutRedemptionToken(href));
  }, []);
}
