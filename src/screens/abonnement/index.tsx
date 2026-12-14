import Avantages from '@/components/abonnement/Avantages';
import TopBarBack from '@/components/topBar/TopBarBack';
import { Button, ButtonIcon, ButtonText } from '@/components/ui/button';
import { Divider } from '@/components/ui/divider';
import { LoaderIcon, StarIcon } from '@/components/ui/icon';
import { ScrollView } from '@/components/ui/scroll-view';
import { Spinner } from '@/components/ui/spinner';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import {
  isPremiumAvailable,
  restoreAndApply,
  usePremiumState,
} from '@/services/purchases/premiumStore';
import { openStoreSubscriptions } from '@/services/purchases/storeSubscriptions';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Platform } from 'react-native';

const Abonnement = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const { isPremium, isLoading } = usePremiumState();
  // Sans clé RevenueCat, aucun achat, restore ni gestion n'est possible : les
  // entrées correspondantes sont masquées et le statut n'est pas « non abonné »
  // (il est simplement inconnu de l'app).
  const available = isPremiumAvailable();
  const [restoring, setRestoring] = useState(false);

  const restaurer = async () => {
    if (restoring) {
      return;
    }
    setRestoring(true);
    try {
      // Le restore applique directement le customerInfo reçu. Le booléen dit si
      // un abonnement a été retrouvé : l'App Store exige un retour explicite
      // quand il n'y a rien à restaurer.
      if (!(await restoreAndApply())) {
        Alert.alert(t('restaurer_achats'), t('aucun_abonnement'));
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
        {isLoading ? (
          <Spinner size="large" aria-label={t('chargement')} />
        ) : (
          <Text className="text-typography-white text-md text-center">
            {!available
              ? t('achat_indisponible')
              : isPremium
                ? t('abonnement_premium_actif')
                : t('aucun_abonnement')}
          </Text>
        )}
        {available && (
          <Button onPress={restaurer} isDisabled={restoring}>
            <ButtonIcon as={LoaderIcon} />
            <ButtonText className="ml-2">
              {/* Sur web il n'y a rien à restaurer : le bouton relit le statut
                  du compte. Le libellé natif (exigence App Store) ne convient
                  donc pas. */}
              {Platform.OS === 'web'
                ? t('verifier_abonnement')
                : t('restaurer_achats')}
            </ButtonText>
          </Button>
        )}
        <Divider />
        <Text className="text-typography-white text-md font-bold">
          {t('avantages_premium')}
        </Text>
        <Avantages />
        {available && !isLoading ? (
          isPremium ? (
            Platform.OS !== 'web' && (
              <Button onPress={openStoreSubscriptions}>
                <ButtonIcon as={StarIcon} />
                <ButtonText className="ml-2">
                  {t('gerer_abonnement')}
                </ButtonText>
              </Button>
            )
          ) : (
            <Button action="primary" onPress={() => router.push('/paywall')}>
              <ButtonIcon as={StarIcon} />
              <ButtonText className="ml-2">{t('passer_premium')}</ButtonText>
            </Button>
          )
        ) : null}
      </VStack>
    </ScrollView>
  );
};

export default Abonnement;
