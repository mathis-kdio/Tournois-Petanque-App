import { usePremium } from '@/services/purchases/premiumStore';
import { type SyncGateResult } from './autoSyncSetting';

/** Gardien premium réactif : les écrans ne décident que de la réaction. */
export function useSyncGate(): { gate: SyncGateResult } {
  const { isPremium } = usePremium();
  return { gate: isPremium ? 'allowed' : 'premium_required' };
}
