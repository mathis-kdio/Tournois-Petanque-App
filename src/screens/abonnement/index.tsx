import Avantages from '@/components/abonnement/Avantages';
import TopBarBack from '@/components/topBar/TopBarBack';
import { Button, ButtonIcon, ButtonText } from '@/components/ui/button';
import { Divider } from '@/components/ui/divider';
import { LoaderIcon, StarIcon } from '@/components/ui/icon';
import { ScrollView } from '@/components/ui/scroll-view';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import {
  applyCustomerInfo,
  usePremium,
} from '@/services/purchases/premiumStore';
import { revenueCat } from '@/services/purchases/revenuecat';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Linking, Platform } from 'react-native';

const openStoreSubscriptions = () => {
  const url =
    Platform.OS === 'ios'
      ? 'https://apps.apple.com/account/subscriptions'
      : Platform.OS === 'android'
        ? 'https://play.google.com/store/account/subscriptions'
        : null;
  if (!url) {
    return;
  }
  Linking.openURL(url).catch((e) =>
    console.warn('[abonnement] openURL error', e),
  );
};

const Abonnement = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const { isPremium, isLoading } = usePremium();
  const [restoring, setRestoring] = useState(false);

  const restaurer = async () => {
    if (restoring) {
      return;
    }
    setRestoring(true);
    try {
      // Le restore renvoie déjà le customerInfo : on l'applique directement.
      const info = await revenueCat.restorePurchases();
      if (info) {
        applyCustomerInfo(info);
      }
    } catch (e) {
      Alert.alert(
        t('erreur_inattendue', {
          erreur: e instanceof Error ? e.message : String(e),
        }),
      );
    }
    setRestoring(false);
  };

  return (
    <ScrollView className="h-1 bg-custom-background">
      <TopBarBack title={t('abonnement_titre')} />
      <VStack className="flex-1 px-10 justify-between" space="xl">
        <Text className="text-typography-white text-md text-center">
          {isLoading
            ? '...'
            : isPremium
              ? t('abonnement_premium_actif')
              : t('aucun_abonnement')}
        </Text>
        <Button onPress={restaurer} isDisabled={restoring}>
          <ButtonIcon as={LoaderIcon} />
          <ButtonText className="ml-2">{t('restaurer_achats')}</ButtonText>
        </Button>
        <Divider />
        <Text className="text-typography-white text-md font-bold">
          {t('avantages_premium')}
        </Text>
        <Avantages />
        {isPremium ? (
          Platform.OS !== 'web' && (
            <Button onPress={openStoreSubscriptions}>
              <ButtonIcon as={StarIcon} />
              <ButtonText className="ml-2">{t('gerer_abonnement')}</ButtonText>
            </Button>
          )
        ) : (
          <Button action="primary" onPress={() => router.push('/paywall')}>
            <ButtonIcon as={StarIcon} />
            <ButtonText className="ml-2">{t('passer_premium')}</ButtonText>
          </Button>
        )}
      </VStack>
    </ScrollView>
  );
};

export default Abonnement;
