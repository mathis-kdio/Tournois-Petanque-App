import { Linking, Platform } from 'react-native';

export const STORE_SUBSCRIPTIONS_URL = {
  ios: 'https://apps.apple.com/account/subscriptions',
  android: 'https://play.google.com/store/account/subscriptions',
} as const;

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

export function openStoreSubscriptions(): void {
  const url = storeSubscriptionsUrl();
  if (!url) {
    return;
  }
  Linking.openURL(url).catch((e) =>
    console.warn('[abonnement] openURL error', e),
  );
}
