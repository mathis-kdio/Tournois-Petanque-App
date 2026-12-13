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
  // `null` = consentement pas encore lu : aucune requête d'annonce ne doit
  // partir avant de savoir si elle peut être personnalisée.
  const [nonPersonalizedAdsOnly, setNonPersonalizedAdsOnly] = useState<
    boolean | null
  >(null);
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

        if (cancelled) {
          return;
        }
        // Refus explicite d'un des deux consentements → annonce non personnalisée,
        // consentement complet → annonce personnalisée.
        setNonPersonalizedAdsOnly(
          selectPersonalisedAds === false ||
            createAPersonalisedAdsProfile === false,
        );
      } catch (e) {
        // Seul ce cas force le non personnalisé : le consentement est illisible,
        // et aucune requête n'est partie avant d'arriver ici.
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

  // Place réservée tant que le consentement est inconnu : pas de requête, donc
  // pas d'annonce personnalisée envoyée par défaut.
  if (nonPersonalizedAdsOnly === null) {
    return <VStack className="items-center h-[50px]" />;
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
