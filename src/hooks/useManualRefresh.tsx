import { Toast, ToastTitle, useToast } from '@/components/ui/toast';
import { usePremiumState } from '@/services/purchases/premiumStore';
import { useSyncRefresh } from '@/services/sync/syncTrigger';
import NetInfo from '@react-native-community/netinfo';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export function useManualRefresh() {
  const { t } = useTranslation();
  const toast = useToast();
  const { refresh, isSyncing } = useSyncRefresh();
  // État réactif, comme `guard()` : une seule source de vérité pour le droit
  // premium, plus de double gate avec un `getIsPremium()` impératif en retard
  // d'un rendu pendant le chargement.
  const { isPremium, isLoading } = usePremiumState();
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
    // Refus premium signalé par un toast et non par une redirection : ce chemin
    // sert au pull-to-refresh natif, où l'action « payer » n'est pas évidente.
    // Pendant le chargement du statut on ne conclut pas : ni toast ni synchro,
    // l'appelant affiche un état neutre.
    if (!isPremium) {
      if (!isLoading) warn(t('sync_auto_premium'));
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
