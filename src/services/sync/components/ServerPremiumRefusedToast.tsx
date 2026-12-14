import { Toast, ToastTitle, useToast } from '@/components/ui/toast';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Signale à l'utilisateur que le serveur refuse la synchro faute d'abonnement
 * confirmé, après que l'état local a été aligné sur `is_premium()`.
 *
 * `count` est un compteur de refus : chaque incrément affiche un toast, une
 * erreur durablement répétée ne peut donc pas rester invisible. Le toast est
 * porté par le composant (et non par le hook) pour rester sous le provider UI.
 */
export function ServerPremiumRefusedToast({ count }: { count: number }) {
  const toast = useToast();
  const { t } = useTranslation();

  useEffect(() => {
    if (count === 0) {
      return;
    }
    toast.show({
      placement: 'top',
      render: () => (
        <Toast action="warning" variant="solid">
          <ToastTitle>{t('premium_refuse_serveur')}</ToastTitle>
        </Toast>
      ),
    });
  }, [count, toast, t]);

  return null;
}
