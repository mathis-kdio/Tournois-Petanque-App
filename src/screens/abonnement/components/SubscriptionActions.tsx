import { Button, ButtonIcon, ButtonText } from '@/components/ui/button';
import { StarIcon } from '@/components/ui/icon';
import { openStoreSubscriptions } from '@/services/purchases/storeSubscriptions';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';

export interface SubscriptionActionsProps {
  /** false = aucune clé RevenueCat : rien à vendre ni à gérer. */
  available: boolean;
  isLoading: boolean;
  isPremium: boolean;
  /** Portail web (managementURL du SDK ou variable d'environnement). */
  managementUrl: string | null;
  onSubscribe: () => void;
}

/**
 * Actions de l'écran Abonnement.
 *
 * Un abonné gère son abonnement dans le store natif ou, sur web, dans le
 * portail de facturation ; un non-abonné se voit proposer le paywall.
 */
export default function SubscriptionActions({
  available,
  isLoading,
  isPremium,
  managementUrl,
  onSubscribe,
}: SubscriptionActionsProps) {
  const { t } = useTranslation();

  if (!available || isLoading) {
    return null;
  }

  if (!isPremium) {
    return (
      <Button action="primary" onPress={onSubscribe}>
        <ButtonIcon as={StarIcon} />
        <ButtonText className="ml-2">{t('passer_premium')}</ButtonText>
      </Button>
    );
  }

  if (Platform.OS === 'web') {
    if (!managementUrl) {
      return null;
    }
    return (
      <Button onPress={() => window.location.assign(managementUrl)}>
        <ButtonIcon as={StarIcon} />
        <ButtonText className="ml-2">{t('gerer_abonnement')}</ButtonText>
      </Button>
    );
  }

  return (
    <Button onPress={openStoreSubscriptions}>
      <ButtonIcon as={StarIcon} />
      <ButtonText className="ml-2">{t('gerer_abonnement')}</ButtonText>
    </Button>
  );
}
