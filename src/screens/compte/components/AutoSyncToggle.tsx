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
  const {
    isPremium,
    isLoading: isPremiumLoading,
    isAvailable,
    guard,
  } = usePremiumAccess();
  const { enabled, isLoading, toggle } = useAutoSyncEnabled();

  // Ligne verrouillée : le press ouvre le paywall ; sinon il bascule le réglage.
  // Pendant le chargement du statut premium on ne verrouille pas : le cadenas
  // serait trompeur. La ligne reste inerte (canToggle faux, sans hint premium).
  // Sans clé RevenueCat, aucun paywall n'est atteignable : pas de cadenas.
  //
  // Un seul chemin de bascule : le conteneur. L'interrupteur est présentationnel
  // (`pointerEvents="none"`) — deux gestionnaires déclenchaient la bascule deux
  // fois, et celui de l'interrupteur contournait la garde premium.
  const locked = isAvailable && !isPremium && !isPremiumLoading;
  const canToggle = !locked && !isLoading;

  const onPress = () => {
    if (!guard()) {
      return;
    }
    if (!canToggle) {
      return;
    }
    void toggle(enabled !== true);
  };

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="switch"
      accessibilityLabel={t('sync_auto_titre')}
      accessibilityState={{
        checked: !locked && enabled === true,
        disabled: !canToggle,
      }}
      accessibilityHint={locked ? t('sync_auto_premium') : undefined}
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
          disabled={!canToggle}
          accessible={false}
          pointerEvents="none"
          thumbColor={'#ffffff'}
          ios_backgroundColor={'#ffffff'}
          trackColorclassName="bg-custom-dark-blue"
        />
      </HStack>
    </Pressable>
  );
};

export default AutoSyncToggle;
