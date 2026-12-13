import { VStack } from '@/components/ui/vstack';
import { usePremiumState } from '@/services/purchases/premiumStore';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import {
  AdsConsent,
  BannerAd,
  BannerAdSize,
  TestIds,
} from 'react-native-google-mobile-ads';

const AdMobInscriptionsBanner = () => {
  const [nonPersonalizedAdsOnly, setNonPersonalizedAdsOnly] = useState(false);
  const { isPremium } = usePremiumState();

  useEffect(() => {
    // La bannière n'est pas rendue pour un abonné : inutile de lire le
    // consentement (et de déclencher son erreur éventuelle) pour rien.
    if (isPremium) {
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const { createAPersonalisedAdsProfile, selectPersonalisedAds } =
          await AdsConsent.getUserChoices();

        if (
          !cancelled &&
          (selectPersonalisedAds === false ||
            createAPersonalisedAdsProfile === false)
        ) {
          setNonPersonalizedAdsOnly(true);
        }
      } catch (e) {
        // Consentement illisible : rester en non personnalisé est le choix sûr.
        console.warn('[AdMob] consent error', e);
        if (!cancelled) {
          setNonPersonalizedAdsOnly(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isPremium]);

  if (isPremium) {
    return null;
  }

  let size = BannerAdSize.ANCHORED_ADAPTIVE_BANNER;

  let unitId = undefined;
  if (__DEV__) {
    unitId = TestIds.BANNER;
  } else if (Platform.OS === 'android') {
    unitId = 'ca-app-pub-4863676282747598/3937725790';
  } else if (Platform.OS === 'ios') {
    unitId = 'ca-app-pub-4863676282747598/3784972118';
  } else {
    console.log('Plateforme non prise en charge pour admob banner');
  }
  if (!unitId) return;
  return (
    <VStack className="items-center">
      <BannerAd
        unitId={unitId}
        size={size}
        requestOptions={{
          requestNonPersonalizedAdsOnly: nonPersonalizedAdsOnly,
        }}
      />
    </VStack>
  );
};

export default AdMobInscriptionsBanner;
