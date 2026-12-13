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

/** Rattache le SDK RevenueCat au compte et publie l'état dans `sessionLink`. */
const linkRevenueCat = (userId: string | undefined) =>
  userId
    ? revenueCat.loginRevenueCat(userId).then((customerInfo) => {
        markSessionLinked(userId);
        if (customerInfo) {
          // Le SDK renvoie l'état du compte qui vient d'être rattaché :
          // application directe, sans relecture réseau (revue #2).
          applyLoginCustomerInfo(customerInfo);
          return;
        }
        return refreshPremium();
      })
    : revenueCat.logoutRevenueCat().then(() => {
        markSessionNotLinked();
        return refreshPremium();
      });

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

  const linkedUserId = useRef<string | null | undefined>(undefined);

  const linkRevenueCatIfNeeded = (userId: string | undefined) => {
    if (linkedUserId.current === userId) {
      return;
    }
    resetPremium();
    linkedUserId.current = userId;
    linkRevenueCat(userId).catch((e) => {
      if (linkedUserId.current === userId) {
        linkedUserId.current = undefined;
      }
      // Échec du rattachement : refuser la redemption plutôt que risquer un
      // achat anonyme, et refermer le chargement (sinon `guard()` laisse tout
      // passer indéfiniment).
      markSessionNotLinked();
      settlePremiumLoading();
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
