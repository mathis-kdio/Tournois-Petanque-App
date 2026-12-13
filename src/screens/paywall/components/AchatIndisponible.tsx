import { Button, ButtonText } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

const AchatIndisponible = () => {
  const { t } = useTranslation();
  const router = useRouter();

  return (
    <VStack className="flex-1 justify-center items-center px-10 bg-custom-background">
      <Text className="text-typography-white text-lg text-center">
        {t('achat_indisponible')}
      </Text>
      {/* Le libellé annonce l'accueil : la route racine remplace donc la pile au
          lieu d'un retour arrière, qui pouvait ramener sur le paywall. */}
      <Button className="mt-6" onPress={() => router.replace('/')}>
        <ButtonText>{t('retour_accueil')}</ButtonText>
      </Button>
    </VStack>
  );
};

export default AchatIndisponible;
