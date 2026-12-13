/**
 * Réglage « synchronisation automatique ».
 *
 * Toute synchro est réservée au premium ; en plus, les déclencheurs automatiques
 * exigent ce réglage local (activé par défaut : aucune valeur stockée = true).
 * Le pull-to-refresh et « forcer la synchronisation » restent manuels.
 */

import { getIsPremium } from '@/services/purchases/premiumStore';
import { AUTO_SYNC_ENABLED_KEY } from '@/utils/async-storage/key';
import AsyncStorage from '@react-native-async-storage/async-storage';

/** true par défaut si le réglage n'a jamais été enregistré. */
export async function getAutoSyncEnabled(): Promise<boolean> {
  const raw = await AsyncStorage.getItem(AUTO_SYNC_ENABLED_KEY);
  return raw === null ? true : raw === 'true';
}

export async function setAutoSyncEnabled(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(AUTO_SYNC_ENABLED_KEY, String(enabled));
}

export type SyncGateResult = 'allowed' | 'premium_required';

/**
 * Règle unique : toute synchro, automatique ou manuelle, est réservée au
 * premium. Les écrans ne décident que de la réaction au refus.
 */
export function toSyncGate(isPremium: boolean): SyncGateResult {
  return isPremium ? 'allowed' : 'premium_required';
}

/** `toSyncGate` sur l'état courant du store (hors rendu React). */
export function checkSyncGate(): SyncGateResult {
  return toSyncGate(getIsPremium());
}

/** false pour un non-premium, quelle que soit la valeur stockée. */
export async function isAutoSyncActive(): Promise<boolean> {
  if (checkSyncGate() === 'premium_required') return false;
  return getAutoSyncEnabled();
}
