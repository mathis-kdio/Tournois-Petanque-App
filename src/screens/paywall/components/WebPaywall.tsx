import Avantages from '@/components/abonnement/Avantages';
import { useAuth } from '@/components/supabase/SessionProvider';
import { Button, ButtonText } from '@/components/ui/button';
import { ScrollView } from '@/components/ui/scroll-view';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import { useGoBack } from '@/hooks/useGoBack';
import { isPremiumAvailable } from '@/services/purchases/premiumStore';
import { buildWebPaywallUrl } from '@/services/purchases/webPaywallUrl';
import { useTranslation } from 'react-i18next';
import AchatIndisponible from './AchatIndisponible';

const WebPaywall = () => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const goBack = useGoBack();

  const paywallUrl = buildWebPaywallUrl(user?.id);

  // Deux causes d'indisponibilité : pas de clé SDK (aucun suivi de l'achat) ou
  // pas d'URL de paywall configurée.
  if (!isPremiumAvailable() || !paywallUrl) {
    return <AchatIndisponible />;
  }

  const ouvrirPaywallWeb = () => {
    window.location.assign(paywallUrl);
  };

  return (
    <ScrollView className="h-1 bg-custom-background">
      <VStack className="flex-1 px-10 justify-between py-10">
        <VStack space="lg">
          <Text className="text-typography-white text-2xl text-center font-bold">
            {t('passer_premium')}
          </Text>
          <Text className="text-typography-white text-md text-center">
            {t('paywall_web_note')}
          </Text>
          <Text className="text-typography-white text-md font-bold mt-4">
            {t('avantages_premium')}
          </Text>
          <Avantages />
        </VStack>
        <VStack space="xl" className="mt-8">
          <Button action="primary" onPress={ouvrirPaywallWeb}>
            <ButtonText>{t('voir_offres_payer')}</ButtonText>
          </Button>
          <Button onPress={goBack}>
            <ButtonText>{t('annuler')}</ButtonText>
          </Button>
        </VStack>
      </VStack>
    </ScrollView>
  );
};

export default WebPaywall;
