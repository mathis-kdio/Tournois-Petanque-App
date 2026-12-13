import { useAuth } from '@/components/supabase/SessionProvider';
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogBody,
  AlertDialogCloseButton,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
} from '@/components/ui/alert-dialog';
import { Button, ButtonText } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';
import { CloseIcon, Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import { usePremiumAccess } from '@/services/purchases/usePremiumAccess';
import {
  checkLogout,
  forceLogoutAndPurge,
  logoutAndPurge,
} from '@/services/sync/syncAccount';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Alert } from 'react-native';
import { useForceSync } from '../hooks/useForceSync';

export interface Props {
  logoutBlockedOpen: boolean;
  setLogoutBlockedOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setActionLoading: React.Dispatch<React.SetStateAction<boolean>>;
}

const BlockLogoutAlertDialog: React.FC<Props> = ({
  logoutBlockedOpen,
  setLogoutBlockedOpen,
  setActionLoading,
}) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { isPremium } = usePremiumAccess();
  const router = useRouter();

  const deconnexionForcer = async () => {
    if (!user) return;
    setLogoutBlockedOpen(false);
    setActionLoading(true);
    try {
      // Choix explicite de l'utilisateur : purge sans vérifier l'outbox,
      // les lignes non synchronisées sont perdues.
      await forceLogoutAndPurge(user.id);
      router.navigate('.');
    } catch (err) {
      Alert.alert(
        t('erreur_inattendue', {
          erreur: err instanceof Error ? err.message : String(err),
        }),
      );
    }
    setActionLoading(false);
  };

  const forceSync = useForceSync();

  const reessayerSync = async () => {
    if (!user) return;
    setLogoutBlockedOpen(false);
    setActionLoading(true);
    // Synchro forcée, même hors ligne.
    const syncErrors = await forceSync();
    const canLogout = (await checkLogout()).canLogout;

    if (syncErrors.length === 0 && canLogout) {
      try {
        await logoutAndPurge(user.id);
        router.navigate('.');
      } catch (err) {
        Alert.alert(
          t('erreur_inattendue', {
            erreur: err instanceof Error ? err.message : String(err),
          }),
        );
      }
    }
    setActionLoading(false);
  };

  return (
    <AlertDialog
      isOpen={logoutBlockedOpen}
      onClose={() => setLogoutBlockedOpen(false)}
    >
      <AlertDialogBackdrop />
      <AlertDialogContent>
        <AlertDialogHeader>
          <Heading className="color-custom-text-modal">
            {t('logout_non_sync_titre')}
          </Heading>
          <AlertDialogCloseButton>
            <Icon as={CloseIcon} size="md" className="stroke-background-400" />
          </AlertDialogCloseButton>
        </AlertDialogHeader>
        <AlertDialogBody>
          <Text>{t('logout_non_sync_texte')}</Text>
          {!isPremium && <Text className="mt-3">{t('sync_auto_premium')}</Text>}
        </AlertDialogBody>
        <AlertDialogFooter>
          <VStack space="sm" style={{ width: '100%' }}>
            {isPremium ? (
              <Button onPress={reessayerSync}>
                <ButtonText>{t('logout_reessayer_sync')}</ButtonText>
              </Button>
            ) : (
              // La synchro est réservée aux abonnés : sans cette issue, il ne
              // restait que « se déconnecter quand même » (perte de données) ou
              // annuler, sans explication.
              <Button
                onPress={() => {
                  setLogoutBlockedOpen(false);
                  router.push('/paywall');
                }}
              >
                <ButtonText>{t('passer_premium')}</ButtonText>
              </Button>
            )}
            <Button
              variant="outline"
              action="negative"
              onPress={deconnexionForcer}
            >
              <ButtonText className="color-custom-text-modal">
                {t('logout_forcer')}
              </ButtonText>
            </Button>
            <Button
              variant="outline"
              action="secondary"
              onPress={() => setLogoutBlockedOpen(false)}
            >
              <ButtonText className="color-custom-text-modal">
                {t('annuler')}
              </ButtonText>
            </Button>
          </VStack>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default BlockLogoutAlertDialog;
