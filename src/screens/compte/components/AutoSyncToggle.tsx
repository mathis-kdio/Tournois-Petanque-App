import { HStack } from '@/components/ui/hstack';
import { Pressable } from '@/components/ui/pressable';
import { StyledSwitch } from '@/components/ui/switch/styled-switch';
import { Text } from '@/components/ui/text';
import { usePremiumAccess } from '@/services/purchases/usePremiumAccess';
import FontAwesome from '@react-native-vector-icons/fontawesome';
import { useTranslation } from 'react-i18next';
import { useAutoSyncEnabled } from '../hooks/useAutoSyncEnabled';

const AutoSyncToggle = () => {
  const { t } = useTranslation();
  const { isPremium, guard } = usePremiumAccess();
  const { enabled, isLoading, toggle } = useAutoSyncEnabled();

  // Ligne verrouillée : le press ouvre le paywall (le switch reste désactivé).
  const locked = !isPremium;

  return (
    <Pressable
      onPress={guard}
      accessibilityRole="button"
      accessibilityLabel={t('sync_auto_titre')}
    >
      <HStack className="m-2 items-center justify-between">
        <HStack className="items-center">
          <FontAwesome
            name="cloud-upload"
            size={16}
            className="!text-custom-bg-inverse pr-2"
          />
          <Text className="text-typography-white text-md">
            {t('sync_auto_titre')}
          </Text>
          {locked && (
            <FontAwesome
              name="lock"
              size={14}
              className="!text-custom-bg-inverse pl-2"
            />
          )}
        </HStack>
        <StyledSwitch
          value={!locked && enabled === true}
          onValueChange={toggle}
          disabled={locked || isLoading}
          thumbColor={'#ffffff'}
          activeThumbColor={'#ffffff'}
          ios_backgroundColor={'#ffffff'}
          trackColorclassName="bg-custom-dark-blue"
        />
      </HStack>
    </Pressable>
  );
};

export default AutoSyncToggle;
