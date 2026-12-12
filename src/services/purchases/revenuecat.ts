import { createRevenueCat } from './revenuecat.common';

export { PREMIUM_ENTITLEMENT_ID } from './revenuecat.common';

// Import dynamique du SDK uniquement quand nécessaire, pour alléger le bundle initial web.
let sdkPromise: Promise<typeof import('react-native-purchases')> | null = null;
function loadSdk() {
  if (!sdkPromise) {
    sdkPromise = import('react-native-purchases');
  }
  return sdkPromise;
}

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
  apiKey: process.env.EXPO_PUBLIC_REVENUECAT_WEB_KEY,
  loadSdk,
  restore: (Purchases) => Purchases.getCustomerInfo(),
  supportsWebRedemption: true,
});
