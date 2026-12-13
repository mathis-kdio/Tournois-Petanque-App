import { Platform } from 'react-native';
import Purchases, { LOG_LEVEL } from 'react-native-purchases';
import { createRevenueCat, type SdkModule } from './revenuecat.common';

const API_KEY = Platform.select({
  ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY,
  android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY,
  default: undefined,
});

const loadSdk = async (): Promise<SdkModule> => ({
  default: Purchases,
  LOG_LEVEL,
});

/** API RevenueCat de la plateforme native (SDK importé statiquement). */
export const revenueCat = createRevenueCat({
  apiKey: API_KEY,
  loadSdk,
  restore: (P) => P.restorePurchases(),
  supportsWebRedemption: false,
});
