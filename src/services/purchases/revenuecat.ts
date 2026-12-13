import { createRevenueCat } from './revenuecat.common';

export { PREMIUM_ENTITLEMENT_ID } from './revenuecat.common';

// Import dynamique du SDK uniquement quand nécessaire, pour alléger le bundle
// initial web. Le cache de la promesse et sa remise à zéro après un import
// échoué sont tenus par `createRevenueCat` : mémoriser ici une promesse rejetée
// rendrait la nouvelle tentative impossible.
const loadSdk = () => import('react-native-purchases');

/** API RevenueCat de la plateforme web (SDK chargé à la demande). */
export const revenueCat = createRevenueCat({
  apiKey: process.env.EXPO_PUBLIC_REVENUECAT_WEB_KEY,
  loadSdk,
  restore: (Purchases) => Purchases.getCustomerInfo(),
  supportsWebRedemption: true,
});
