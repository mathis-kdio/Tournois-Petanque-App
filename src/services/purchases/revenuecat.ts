import { createRevenueCat } from './revenuecat.common';

// Import dynamique du SDK : il isole le module dans un chunk séparé, mais
// n'allège pas le démarrage web — `initPremiumListener` est appelé au montage
// et configure le SDK immédiatement. Le cache de la promesse et sa remise à
// zéro après un import échoué sont tenus par `createRevenueCat` : mémoriser ici
// une promesse rejetée rendrait la nouvelle tentative impossible.
const loadSdk = () => import('react-native-purchases');

/** API RevenueCat de la plateforme web (SDK chargé à la demande). */
export const revenueCat = createRevenueCat({
  apiKey: process.env.EXPO_PUBLIC_REVENUECAT_WEB_KEY,
  loadSdk,
  restore: (Purchases) => Purchases.getCustomerInfo(),
});
