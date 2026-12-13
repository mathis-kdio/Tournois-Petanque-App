import { Linking, Platform } from 'react-native';

/**
 * Portails d'abonnement des stores. Le web n'en a pas : la résiliation d'un
 * abonnement Stripe se fait hors app, donc l'écran n'affiche pas le bouton.
 */
export const STORE_SUBSCRIPTIONS_URL = {
  ios: 'https://apps.apple.com/account/subscriptions',
  android: 'https://play.google.com/store/account/subscriptions',
} as const;

/** URL du portail de la plateforme, `null` si elle n'a pas de store. */
export function storeSubscriptionsUrl(
  platform: string = Platform.OS,
): string | null {
  if (platform === 'ios') {
    return STORE_SUBSCRIPTIONS_URL.ios;
  }
  if (platform === 'android') {
    return STORE_SUBSCRIPTIONS_URL.android;
  }
  return null;
}

/**
 * Ouvre le portail d'abonnement du store courant. Sans store (web), ne fait
 * rien : c'est à l'appelant de décider s'il affiche le bouton.
 *
 * Volontairement sans paramètre : la fonction sert directement de `onPress`.
 */
export function openStoreSubscriptions(): void {
  const url = storeSubscriptionsUrl();
  if (!url) {
    return;
  }
  Linking.openURL(url).catch((e) =>
    console.warn('[abonnement] openURL error', e),
  );
}
