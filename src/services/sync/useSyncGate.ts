import { usePremium } from '@/services/purchases/premiumStore';
import { useRouter } from 'expo-router';
import { toSyncGate, type SyncGateResult } from './autoSyncSetting';

/**
 * Gardien premium réactif : les écrans ne décident que de la réaction.
 * La règle elle-même vit dans `toSyncGate` (autoSyncSetting) ; ce hook se
 * contente de l'alimenter avec l'état réactif du store.
 */
export function useSyncGate(): SyncGateResult {
  const { isPremium } = usePremium();
  return toSyncGate(isPremium);
}

/**
 * Réaction unique au refus premium sur une action déclenchée par
 * l'utilisateur : ouvre le paywall. Renvoie true quand l'action est autorisée.
 *
 *   const guard = useSyncAccessGuard();
 *   const onPress = () => {
 *     if (!guard()) return;
 *     …
 *   };
 */
export function useSyncAccessGuard(): () => boolean {
  const gate = useSyncGate();
  const router = useRouter();
  return () => {
    if (gate === 'allowed') {
      return true;
    }
    router.push('/paywall');
    return false;
  };
}
