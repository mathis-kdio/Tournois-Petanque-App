import { Toast, ToastTitle, useToast } from '@/components/ui/toast';
import { usePremiumGate } from '@/services/purchases/premiumGate';
import { useSyncRefresh } from '@/services/sync/syncRefresh';
import NetInfo from '@react-native-community/netinfo';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export function useManualRefresh() {
  const { t } = useTranslation();
  const toast = useToast();
  const { refresh, isSyncing } = useSyncRefresh();
  // Une seule règle premium, portée par `premiumGate` : ce hook ne choisit que
  // la réaction (toast plutôt que paywall, la navigation n'étant pas naturelle
  // depuis un pull-to-refresh).
  const { state, guard } = usePremiumGate();
  const [manualRefreshing, setManualRefreshing] = useState(false);

  const warn = (message: string) => {
    toast.show({
      placement: 'top',
      render: () => (
        <Toast action="warning" variant="solid">
          <ToastTitle>{message}</ToastTitle>
        </Toast>
      ),
    });
  };

  const onRefresh = async () => {
    // Pendant le chargement du statut on ne conclut pas : ni toast ni synchro,
    // l'appelant affiche un état neutre.
    if (!guard('none')) {
      if (state === 'denied') warn(t('sync_auto_premium'));
      return;
    }
    const { isConnected, isInternetReachable } = await NetInfo.fetch();
    const online = isConnected === true && isInternetReachable !== false;
    if (!online) {
      warn(t('sync_hors_ligne_toast'));
      return;
    }
    setManualRefreshing(true);
    await refresh().finally(() => setManualRefreshing(false));
  };

  return { refreshing: manualRefreshing || isSyncing, onRefresh };
}
