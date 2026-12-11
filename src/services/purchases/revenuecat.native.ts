import { Platform } from 'react-native';
import Purchases, { LOG_LEVEL } from 'react-native-purchases';
import { createRevenueCat } from './revenuecat.common';

export { PREMIUM_ENTITLEMENT_ID } from './revenuecat.common';

const API_KEY = Platform.select({
  ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY,
  android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY,
  default: undefined,
});

const loadSdk = async (): Promise<
  Pick<typeof import('react-native-purchases'), 'default' | 'LOG_LEVEL'>
> => ({ default: Purchases, LOG_LEVEL });

export const {
  isPurchasesConfigured,
  initRevenueCat,
  loginRevenueCat,
  logoutRevenueCat,
  getCustomerInfo,
  restorePurchases,
  addCustomerInfoListener,
  redeemWebPurchaseFromUrl,
} = createRevenueCat({
  apiKey: API_KEY,
  loadSdk,
  restore: (P) => P.restorePurchases(),
  supportsWebRedemption: false,
});
