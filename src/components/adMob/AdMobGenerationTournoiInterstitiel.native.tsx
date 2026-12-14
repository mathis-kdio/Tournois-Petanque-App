import { getIsPremium } from '@/services/purchases/premiumStore';
import { Platform } from 'react-native';
import {
  AdEventType,
  AdsConsent,
  InterstitialAd,
  TestIds,
} from 'react-native-google-mobile-ads';

const getUnitId = (): string => {
  if (__DEV__) {
    return TestIds.INTERSTITIAL;
  }
  switch (Platform.OS) {
    case 'android':
      return 'ca-app-pub-4863676282747598/6377550900';
    case 'ios':
      return 'ca-app-pub-4863676282747598/2014213186';
    default:
      console.warn('Plateforme non prise en charge pour admob interstitial');
      return '';
  }
};

let interstitialAd: InterstitialAd | null = null;
let isLoaded = false;
const loadedListeners: (() => void)[] = [];
const errorListeners: ((error: Error) => void)[] = [];
const closedListeners: (() => void)[] = [];

let timeoutId: ReturnType<typeof setTimeout> | null = null;

/**
 * Prépare l'interstitiel. Retourne `false` quand il n'y a rien à attendre
 * (abonné premium, plateforme sans pub) : l'appelant enchaîne alors sans pub au
 * lieu d'attendre un événement qui n'arrivera jamais.
 */
export const initInterstitial = async (): Promise<boolean> => {
  if (getIsPremium()) {
    return false;
  }

  let requestNonPersonalizedAdsOnly = false;
  try {
    const { createAPersonalisedAdsProfile, selectPersonalisedAds } =
      await AdsConsent.getUserChoices();
    requestNonPersonalizedAdsOnly =
      selectPersonalisedAds === false ||
      createAPersonalisedAdsProfile === false;
  } catch (e) {
    console.warn('[AdMob] consent error', e);
    requestNonPersonalizedAdsOnly = true;
  }

  const unitId = getUnitId();
  if (!unitId) {
    return false;
  }

  // Après les await (consentement, puis unitId) l'utilisateur a pu s'abonner :
  // dans ce cas on ne crée pas d'annonce et on signale qu'il n'y a rien à
  // attendre.
  if (getIsPremium()) {
    return false;
  }

  // Ce point d'entrée précède toujours le `load()` de la nouvelle instance, et
  // `generation-matchs` n'est remonté qu'après la fermeture de l'annonce : la
  // précédente n'est donc jamais en cours d'affichage. La détruire évite que ses
  // listeners natifs restent attachés (fuite).
  if (interstitialAd) {
    interstitialAd.destroy();
    interstitialAd = null;
  }
  isLoaded = false;

  interstitialAd = InterstitialAd.createForAdRequest(unitId, {
    requestNonPersonalizedAdsOnly,
  });

  interstitialAd.addAdEventListener(AdEventType.LOADED, () => {
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    isLoaded = true;
    loadedListeners.forEach((cb) => cb());
  });

  interstitialAd.addAdEventListener(AdEventType.ERROR, (error) => {
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    isLoaded = false;
    errorListeners.forEach((cb) => cb(error));
  });

  interstitialAd.addAdEventListener(AdEventType.CLOSED, () => {
    isLoaded = false;
    // Un abonné ne verra plus d'annonce : recharger serait une requête inutile.
    if (!getIsPremium()) {
      interstitialAd?.load();
    }
    closedListeners.forEach((cb) => cb());
  });

  timeoutId = setTimeout(() => {
    timeoutId = null;
    const err = new Error('Timeout : interstitial ad non chargée à temps');
    errorListeners.forEach((cb) => cb(err));
  }, 5000);

  interstitialAd.load();
  return true;
};

export const showInterstitialAd = () => {
  if (getIsPremium()) {
    return;
  }
  if (isLoaded && interstitialAd) {
    interstitialAd.show();
  } else {
    console.warn('Interstitial not loaded yet');
  }
};

/**
 * Abonnements aux événements de l'interstitiel. Chacun retourne sa fonction de
 * désabonnement : sans elle, les tableaux de listeners grossissaient à chaque
 * montage d'écran (les closures gardaient l'état démonté).
 */
export const onAdLoaded = (callback: () => void): (() => void) => {
  loadedListeners.push(callback);
  return () => {
    const index = loadedListeners.indexOf(callback);
    if (index >= 0) {
      loadedListeners.splice(index, 1);
    }
  };
};

export const onAdError = (callback: (error: Error) => void): (() => void) => {
  errorListeners.push(callback);
  return () => {
    const index = errorListeners.indexOf(callback);
    if (index >= 0) {
      errorListeners.splice(index, 1);
    }
  };
};

export const onAdClosed = (callback: () => void): (() => void) => {
  closedListeners.push(callback);
  return () => {
    const index = closedListeners.indexOf(callback);
    if (index >= 0) {
      closedListeners.splice(index, 1);
    }
  };
};
