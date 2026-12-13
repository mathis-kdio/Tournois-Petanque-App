import { Button, ButtonText } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import { useGoBack } from '@/hooks/useGoBack';
import { useTranslation } from 'react-i18next';

const AchatIndisponible = () => {
  const { t } = useTranslation();
  const goBack = useGoBack();

  return (
    <VStack className="flex-1 justify-center items-center px-10 bg-custom-background">
      <Text className="text-typography-white text-lg text-center">
        {t('achat_indisponible')}
      </Text>
      {/* Cet écran n'a ni header ni bouton dans la pile : sans CTA explicite il
          ne restait que le retour système. */}
      <Button className="mt-6" onPress={goBack}>
        <ButtonText>{t('retour_accueil')}</ButtonText>
      </Button>
    </VStack>
  );
};

export default AchatIndisponible;
