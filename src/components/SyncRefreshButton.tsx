import { Pressable } from '@/components/ui/pressable';
import { useManualRefresh } from '@/hooks/useManualRefresh';
import { usePremiumAccess } from '@/services/purchases/usePremiumAccess';
import FontAwesome from '@react-native-vector-icons/fontawesome';

import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Platform } from 'react-native';

const SyncRefreshButton = () => {
  const { t } = useTranslation();
  const { guard } = usePremiumAccess();
  const { refreshing, onRefresh } = useManualRefresh();

  const handlePress = () => {
    // Hors premium : ouvre le paywall. Le toast de `useManualRefresh` couvre le
    // pull-to-refresh natif, où la navigation ne serait pas naturelle.
    if (!guard()) return;
    onRefresh();
  };

  if (Platform.OS !== 'web') return null;

  return (
    <Pressable
      onPress={handlePress}
      className="rounded-2xl p-2"
      accessibilityRole="button"
      accessibilityLabel={t('rafraichir_donnees')}
    >
      {refreshing ? (
        <ActivityIndicator
          size="small"
          color="white"
          testID="sync-refresh-spinner"
        />
      ) : (
        <FontAwesome
          name="refresh"
          size={16}
          className="!text-custom-bg-inverse"
        />
      )}
    </Pressable>
  );
};

export default SyncRefreshButton;
