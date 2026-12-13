import {
  getAutoSyncEnabled,
  setAutoSyncEnabled,
} from '@/services/sync/autoSyncSetting';
import { useEffect, useState } from 'react';

/** Réglage local de la synchro auto. Le verrou premium est porté par `usePremiumAccess`. */
export function useAutoSyncEnabled() {
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getAutoSyncEnabled().then((v) => {
      if (!cancelled) setEnabled(v);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggle = async (value: boolean) => {
    const previous = enabled;
    setEnabled(value);
    try {
      await setAutoSyncEnabled(value);
    } catch (e) {
      setEnabled(previous);
      console.warn('[autoSync] persist error', e);
    }
  };

  return { enabled, toggle };
}
