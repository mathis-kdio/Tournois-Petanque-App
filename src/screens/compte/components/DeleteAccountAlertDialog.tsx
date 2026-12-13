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
import {
  FormControl,
  FormControlError,
  FormControlErrorText,
} from '@/components/ui/form-control';
import { Heading } from '@/components/ui/heading';
import { CloseIcon, Icon } from '@/components/ui/icon';
import { Input, InputField } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import { deleteAccountAndPurge } from '@/services/sync/syncAccount';
import { syncCycle } from '@/services/sync/syncEngine';
import { supabaseClient } from '@/utils/supabase';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from 'react-native';

export interface Props {
  deleteAccountOpen: boolean;
  setDeleteAccountOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setActionLoading: React.Dispatch<React.SetStateAction<boolean>>;
}

const getErrorMessage = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

/** Préfixe de l'erreur levée par deleteAccountAndPurge quand l'outbox n'est pas vide. */
const SUPPRESSION_BLOQUEE = 'Suppression bloquée';

const DeleteAccountAlertDialog: React.FC<Props> = ({
  deleteAccountOpen,
  setDeleteAccountOpen,
  setActionLoading,
}) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const router = useRouter();

  const [password, setPassword] = useState('');
  const [passwordIncorrect, setPasswordIncorrect] = useState(false);
  const [stepUpLoading, setStepUpLoading] = useState(false);

  const close = () => {
    setDeleteAccountOpen(false);
    setPassword('');
    setPasswordIncorrect(false);
  };

  /**
   * Fin de flux commune aux deux suppressions (normale et forcée) : RPC de
   * suppression du compte + purge locale + déconnexion, retour à l'accueil,
   * puis libération de l'indicateur d'action.
   *
   * Si l'outbox n'a pas pu être vidée et que la suppression n'était pas
   * forcée, l'indicateur reste actif et la décision revient à l'utilisateur.
   */
  const supprimerEtRentrer = async (userId: string, force: boolean) => {
    try {
      await deleteAccountAndPurge(userId, force ? { force: true } : undefined);
      router.navigate('.');
    } catch (err) {
      if (!force && getErrorMessage(err).startsWith(SUPPRESSION_BLOQUEE)) {
        proposerSuppressionForcee(userId);
        return;
      }
      Alert.alert(
        t('erreur_inattendue', {
          erreur: getErrorMessage(err),
        }),
      );
    }
    setActionLoading(false);
  };

  /**
   * L'outbox n'a pas pu être vidée : la synchro est réservée aux abonnés, donc
   * le push est refusé (RLS) et les lignes locales resteront non
   * synchronisées. La suppression du compte reste un droit, mais elle emporte
   * ces données : elle exige donc une confirmation explicite (même logique que
   * le « se déconnecter quand même » du logout).
   */
  const proposerSuppressionForcee = (userId: string) => {
    Alert.alert(
      t('supprimer_compte_force_titre'),
      t('supprimer_compte_force_texte'),
      [
        {
          text: t('annuler'),
          style: 'cancel',
          onPress: () => setActionLoading(false),
        },
        {
          text: t('supprimer_quand_meme'),
          style: 'destructive',
          onPress: () => {
            void supprimerEtRentrer(userId, true);
          },
        },
      ],
      // Android : pas de fermeture par appui hors du dialogue, sinon
      // l'indicateur d'action resterait actif sans décision.
      { cancelable: false },
    );
  };

  const supprimerCompte = async () => {
    if (!user?.email) return;
    setPasswordIncorrect(false);
    setStepUpLoading(true);
    try {
      // Step-up AAL2 : la RPC delete_own_account exige un JWT récent de
      // niveau aal2 — on re-valide le mot de passe (signInWithPassword
      // renouvelle la session à AAL2) avant tout appel.
      const { error: reauthError } =
        await supabaseClient.auth.signInWithPassword({
          email: user.email,
          password,
        });
      if (reauthError) {
        setPasswordIncorrect(true);
        setStepUpLoading(false);
        return;
      }

      close();
      setActionLoading(true);
      // La suppression vérifie l'outbox : on tente d'abord une synchro
      // forcée pour vider l'outbox, et l'erreur « non synchronisée(s) »
      // reste un blocage explicite plutôt qu'une perte silencieuse.
      await syncCycle({ userId: user.id });
      await supprimerEtRentrer(user.id, false);
    } catch (err) {
      Alert.alert(
        t('erreur_inattendue', {
          erreur: getErrorMessage(err),
        }),
      );
      setActionLoading(false);
      setStepUpLoading(false);
    }
  };

  return (
    <AlertDialog isOpen={deleteAccountOpen} onClose={close}>
      <AlertDialogBackdrop />
      <AlertDialogContent>
        <AlertDialogHeader>
          <Heading className="color-custom-text-modal">
            {t('supprimer_compte_modal_titre')}
          </Heading>
          <AlertDialogCloseButton>
            <Icon as={CloseIcon} size="md" className="stroke-background-400" />
          </AlertDialogCloseButton>
        </AlertDialogHeader>
        <AlertDialogBody>
          <VStack space="md">
            <Text>{t('supprimer_compte_modal_texte')}</Text>
            <FormControl isInvalid={passwordIncorrect} isRequired={true}>
              <Input className="border-custom-bg-inverse">
                <InputField
                  className="text-typography-white placeholder:text-typography-white"
                  placeholder={t('mot_de_passe')}
                  secureTextEntry={true}
                  autoCapitalize={'none'}
                  value={password}
                  onChangeText={setPassword}
                />
              </Input>
              {passwordIncorrect && (
                <FormControlError>
                  <FormControlErrorText>
                    {t('identifiants_invalides')}
                  </FormControlErrorText>
                </FormControlError>
              )}
            </FormControl>
            <Text className="text-xs text-typography-500">
              {t('supprimer_compte_reauth_texte')}
            </Text>
          </VStack>
        </AlertDialogBody>
        <AlertDialogFooter>
          <VStack space="sm" style={{ width: '100%' }}>
            <Button
              action="negative"
              onPress={supprimerCompte}
              isDisabled={stepUpLoading || password.length === 0}
            >
              <ButtonText>{t('supprimer_compte')}</ButtonText>
            </Button>
            <Button variant="outline" action="secondary" onPress={close}>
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

export default DeleteAccountAlertDialog;
