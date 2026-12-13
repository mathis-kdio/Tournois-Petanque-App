import {
  AUTO_SYNC_DEFAULT,
  getAutoSyncEnabled,
  setAutoSyncEnabled,
} from '@/services/sync/autoSyncSetting';
import { useEffect, useState } from 'react';

/** Réglage local de la synchro auto. Le verrou premium est porté par `usePremiumAccess`. */
export function useAutoSyncEnabled() {
  const [stored, setStored] = useState<boolean | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    getAutoSyncEnabled()
      .then((value) => {
        if (!cancelled) setStored(value);
      })
      .catch(() => {
        // Lecture impossible : retomber sur le défaut (activé) plutôt que
        // laisser le réglage bloqué sur « chargement » pour toute la session.
        if (!cancelled) setStored(AUTO_SYNC_DEFAULT);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggle = async (value: boolean) => {
    try {
      await setAutoSyncEnabled(value);
      setStored(value);
    } catch (e) {
      console.warn('[autoSync] persist error', e);
    }
  };

  return {
    /** `undefined` tant que le réglage n'a pas été lu. */
    enabled: stored,
    isLoading: stored === undefined,
    toggle,
  };
}
