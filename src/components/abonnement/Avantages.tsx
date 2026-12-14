import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import { useTranslation } from 'react-i18next';

const AVANTAGES = [
  'premium_sans_pub',
  'premium_sync_multi',
  'premium_nouvelles_fonctions',
  'premium_soutien',
] as const;

const Avantages = () => {
  const { t } = useTranslation();

  return (
    <VStack space="sm">
      {AVANTAGES.map((cle) => (
        <Text key={cle} className="text-typography-white">
          {'• '}
          {t(cle)}
        </Text>
      ))}
    </VStack>
  );
};

export default Avantages;
