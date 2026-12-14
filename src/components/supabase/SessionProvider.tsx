import {
  applyLoginCustomerInfo,
  refreshPremium,
  resetPremium,
  settlePremiumLoading,
} from '@/services/purchases/premiumStore';
import { revenueCat } from '@/services/purchases/revenuecat';
import {
  markSessionLinked,
  markSessionNotLinked,
} from '@/services/purchases/sessionLink';
import { Session, User } from '@supabase/supabase-js';
import { supabaseClient } from '@utils/supabase';
import {
  createContext,
  use,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

/**
 * Sentinelle : aucune session n'a encore été traitée (distinct de `null`).
 *
 * Un symbole, pas une chaîne : `typeof previous === 'string'` doit rester vrai
 * pour les seuls identifiants, sinon le démarrage sans session déclenchait un
 * `logOut` que le commentaire de `linkRevenueCat` exclut.
 */
const UNSET = Symbol('unset');
type LinkedId = string | null | typeof UNSET;

interface LinkParams {
  userId: string | null;
  /** Identifiant précédent : sert à décider d'un `logOut` explicite. */
  previous: LinkedId;
  isCurrent: () => boolean;
}

/**
 * Rattache le SDK RevenueCat au compte et publie l'état dans `sessionLink`.
 * Chaque `await` est suivi d'un contrôle du jeton : si la session a changé
 * entre-temps, rien n'est publié.
 */
const linkRevenueCat = async ({
  userId,
  previous,
  isCurrent,
}: LinkParams): Promise<void> => {
  if (!userId) {
    // Aucun compte : ni achat ni synchro ne sont possibles (le paywall redirige
    // vers /connexion, cf. docs/plan-revenuecat.md § 0), donc il n'y a rien à
    // lire côté RevenueCat — une lecture `customerInfo` anonyme ne peut rien
    // accorder. Au démarrage le SDK n'est pas encore rattaché : inutile de le
    // déconnecter. On ne le fait que si un compte était lié (déconnexion).
    if (typeof previous === 'string') {
      await revenueCat.logoutRevenueCat();
      if (!isCurrent()) return;
    }
    markSessionNotLinked();
    settlePremiumLoading();
    return;
  }

  // Passage direct d'un compte à un autre : sans `logOut`, le SDK conserve
  // l'identifiant précédent en plus du nouveau.
  if (previous !== UNSET && previous !== null && previous !== userId) {
    await revenueCat.logoutRevenueCat();
    if (!isCurrent()) return;
  }

  const customerInfo = await revenueCat.loginRevenueCat(userId);
  if (!isCurrent()) return;

  markSessionLinked(userId);
  if (customerInfo) {
    // Le SDK renvoie l'état du compte qui vient d'être rattaché : application
    // directe, sans relecture réseau (revue #2).
    applyLoginCustomerInfo(customerInfo);
    return;
  }
  return refreshPremium();
};

const AuthContext = createContext<{
  session: Session | null | undefined;
  user: User | null | undefined;
  signOut: () => void;
}>({
  session: null,
  user: null,
  signOut: () => {
    console.log('signOut');
  },
});

export const AuthProvider = ({ children }: any) => {
  const [user, setUser] = useState<User>();
  const [session, setSession] = useState<Session | null>();
  const [loading, setLoading] = useState(true);

  const linkedUserId = useRef<LinkedId>(UNSET);
  const linkTokenRef = useRef(0);

  const linkRevenueCatIfNeeded = (userId: string | undefined) => {
    const nextId = userId ?? null;
    if (linkedUserId.current === nextId) {
      return;
    }
    const previous = linkedUserId.current;
    linkTokenRef.current += 1;
    const token = linkTokenRef.current;
    linkedUserId.current = nextId;
    resetPremium();
    linkRevenueCat({
      userId: nextId,
      previous,
      isCurrent: () => linkTokenRef.current === token,
    }).catch((e) => {
      if (linkTokenRef.current === token) {
        linkedUserId.current = UNSET;
        // Échec du rattachement : refuser la redemption plutôt que risquer un
        // achat anonyme, et refermer le chargement (sinon `guard()` laisse tout
        // passer indéfiniment).
        markSessionNotLinked();
        settlePremiumLoading();
      }
      console.warn('[RevenueCat] link error', e);
    });
  };

  useEffect(() => {
    const setData = async () => {
      const {
        data: { session },
        error,
      } = await supabaseClient.auth.getSession();
      if (error) throw error;
      setSession(session);
      setUser(session?.user);
      setLoading(false);
      linkRevenueCatIfNeeded(session?.user?.id);
    };

    const { data: listener } = supabaseClient.auth.onAuthStateChange(
      (_event, session) => {
        setSession(session);
        setUser(session?.user);
        setLoading(false);
        linkRevenueCatIfNeeded(session?.user?.id);
      },
    );

    setData();

    return () => {
      listener?.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo(
    () => ({
      session,
      user,
      signOut: () => supabaseClient.auth.signOut(),
    }),
    [session, user],
  );

  // use a provider to pass down the value
  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
    </AuthContext.Provider>
  );
};

// export the useAuth hook
export const useAuth = () => {
  return use(AuthContext);
};
