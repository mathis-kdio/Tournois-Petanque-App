import {
  getAutoSyncEnabled,
  setAutoSyncEnabled,
} from '@/services/sync/autoSyncSetting';
import { useEffect, useState } from 'react';

/** Réglage local de la synchro auto. Le verrou premium est porté par `usePremiumAccess`. */
export function useAutoSyncEnabled() {
  const [stored, setStored] = useState<boolean | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    getAutoSyncEnabled().then((value) => {
      if (!cancelled) setStored(value);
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
    enabled: stored ?? true,
    isLoading: stored === undefined,
    toggle,
  };
}
