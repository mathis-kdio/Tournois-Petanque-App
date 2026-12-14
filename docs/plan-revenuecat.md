# Plan de mise en place RevenueCat — Tournois Pétanque App

> Date : 2026-05-15
> Version app : 4.0.0-beta-2
> Auteur : Mathis Cadio

---

## 0. Invariant : aucun achat anonyme

**Règle** : tout achat (iOS, Android, web) est effectué par un utilisateur
authentifié. Le paywall est inaccessible sans session Supabase.

### Pourquoi

RevenueCat identifie l'acheteur par un `app_user_id`. Dans cette application, il
est fixé à l'identifiant Supabase de l'utilisateur :

| Étape                                  | Valeur                                       |
| -------------------------------------- | -------------------------------------------- |
| Session restaurée (`SessionProvider`)  | `Purchases.logIn(session.user.id)`           |
| `app_user_id` RevenueCat               | `auth.users.id` (uuid)                       |
| Clé écrite par le webhook              | `profiles.id` (uuid, FK → `auth.users.id`)   |
| Lu par la barrière RLS                 | `public.is_premium()` sur `auth.uid()`       |

Sans session, RevenueCat génère un `app_user_id` anonyme
(`$RCAnonymousID:...`). Cet identifiant n'a **aucune** correspondance possible
avec `profiles.id` : le webhook ne peut pas répercuter le statut, et la policy
`premium_required` (migration `0005_premium_gate.sql`) refuserait ensuite la
synchro à un client qui vient pourtant de payer.

### Conséquences sur le code

- `src/app/paywall.tsx` redirige vers `/connexion` quand `session` est absente :
  c'est **l'application de la règle**, pas une commodité. La route est racine,
  donc en dehors du `Stack.Protected` du groupe `/compte`.
- La vérification `UUID_RE` du webhook est un **filet de sécurité** (événement de
  test du dashboard, événement émis avant `logIn`, rejeu historique), pas un cas
  nominal : en fonctionnement normal `app_user_id` est toujours un uuid.
- `TRANSFER` et `SUBSCRIBER_ALIAS` restent sans effet sur le miroir. C'est
  acceptable **uniquement parce qu'aucun achat anonyme n'existe** : il n'y a
  jamais d'entitlement à rapatrier d'un identifiant anonyme vers un compte.
  Lever cet invariant rendrait le traitement de `TRANSFER` obligatoire.
- `src/components/supabase/SessionProvider.tsx` ne sollicite le SDK que pour un
  compte : sans session il ne déconnecte rien au démarrage (le SDK n'est pas
  encore rattaché) et ne lit pas le statut premium — `settlePremiumLoading()`
  referme simplement le chargement, `isPremium` reste faux.
- `src/screens/paywall/index.native.tsx` n'a pas de garde propre : il n'est
  atteint que par la route `/paywall`, déjà gardée.

### Ce qui exige une session, ce qui reste local

L'application n'est pas fermée aux visiteurs : un tournoi se crée en local
(SQLite) sans compte. En revanche, tout ce qui touche à l'argent ou au miroir
distant exige une session Supabase — c'est une **exclusion**, pas un simple
masquage d'interface :

| Fonctionnalité                    | Sans session | Où la règle est appliquée                                                              |
| --------------------------------- | ------------ | -------------------------------------------------------------------------------------- |
| Acheter / restaurer un abonnement | impossible   | `src/app/paywall.tsx` → `Redirect /connexion` ; groupe `/compte` sous `Stack.Protected(!!session)` |
| Redemption d'un lien web          | en attente   | `sessionLink` publie `not-linked` : URL et jeton conservés jusqu'au `logIn`             |
| Synchronisation (pull / push)     | impossible   | `SyncTrigger` sort sans `userId` ; les policies RLS ne visent que `authenticated`       |
| Lecture du statut premium         | aucune       | `SessionProvider` n'appelle le SDK que pour un compte ; sinon `isLoading` se referme sur `isPremium: false` |

Corollaire : aucune branche du code ne doit traiter un « achat anonyme » ni lire
`customerInfo` sans compte. Un `app_user_id` anonyme ne peut rien accorder et ne
correspond à aucun `profiles.id`.

### Si la règle est un jour relâchée

Autoriser un achat avant connexion (paywall accessible hors session, achat
direct depuis le paywall web) impose de traiter `TRANSFER` : résoudre
`transferred_to[]` via l'API RevenueCat
(`GET /v1/subscribers/{app_user_id}`) puis appliquer le statut. Sinon le client
paie et reste bloqué par la RLS.

### Trou résiduel connu

Un achat réalisé **hors de l'application** (lien du paywall web RevenueCat
ouvert dans un navigateur sans session, lien partagé) crée un abonnement
rattaché à un identifiant anonyme, non réconcilié automatiquement :

- **Natif** : récupérable — « Restaurer mes achats » (`/compte/abonnement`)
  appelle `Purchases.restorePurchases()`, qui rattache l'achat du store à
  l'`app_user_id` courant une fois la session établie.
- **Web** : non récupérable — il n'y a pas de reçu de store à restaurer, et
  `restorePurchases()` web se contente de relire `customerInfo`. C'est
  précisément pour cette surface que la garde de `/paywall` est indispensable.

**Course au retour de paiement web — traitée.** `useWebPurchaseRedemption()`
s'exécute au montage de `RootLayout`, donc avant que `SessionProvider` n'ait
résolu la session et appelé `Purchases.logIn(userId)`. La redemption écoute
l'état publié par `src/services/purchases/sessionLink.ts` : `subscribeSessionLink`
livre l'état courant dès l'abonnement, donc plus de course entre « lire l'état »
et « s'abonner », ni de timeout arbitraire.

| État reçu    | Comportement                                                                |
| ------------ | --------------------------------------------------------------------------- |
| `linked`     | redemption exécutée ; jeton retiré de l'URL si `redeemed`, `expired` ou `failed`, conservé si `retryable` ou `belongs-to-other-user` |
| `not-linked` | aucune redemption, URL conservée ; nouvelle tentative dès que la session est rattachée |
| `pending`    | aucune redemption tant que `SessionProvider` n'a rien publié                |

Un `retryable` reprogramme un nouvel essai (3 au maximum, puis abandon) : le
jeton reste dans l'URL, il n'est pas encore mort. Un `belongs-to-other-user`
conserve lui aussi le jeton — il vaut pour le bon compte — et remonte l'erreur à
l'UI (`redemptionError`).

On refuse plutôt que d'imputer l'achat à un identifiant anonyme : un lien de
retour non traité reste récupérable, un achat rattaché au mauvais identifiant ne
l'est pas.

---

## 1. Stratégie de monétisation retenue

| Élément          | Choix retenu                                                            |
| ---------------- | ----------------------------------------------------------------------- |
| Modèle           | Abonnement uniquement (pas d'achat unique)                              |
| Produits         | Mensuel **2,99 €** + Annuel **14,99 €**                                 |
| Paywall          | No-code RevenueCat (éditable à distance depuis le dashboard)            |
| Features premium | Suppression des pubs + sync multi-appareils réservée + futures features |
| Cible            | 12 langues, organisateurs de tournois de pétanque (clubs, associations) |

> **Note prix annuel** : 14,99 €/an = 1,25 €/mois, soit ~58 % d'économie vs le mensuel. Alternative testable : 16,99 €/an.

---

## 2. Pourquoi RevenueCat

- **Gratuit jusqu'à 2 500 $ MTR/mois**, puis 1 % du MTR brut (Apple/Google prennent 15-30 % en plus).
- SDK React Native mature, compatible **Expo dev client** (le projet utilise déjà `expo-dev-client`, pas Expo Go).
- Paywalls no-code éditables sans resoumission à Apple/Google.
- Webhooks vers Supabase pour synchroniser le statut premium côté serveur (RLS).
- **Meilleur choix 2025-2026** pour un projet Expo RN devant Adapty, Qonversion, Superwall (communauté plus large, SDK plus mature, docs plus riches).

---

## 3. Architecture cible

```
┌──────────────────────────────────────────────────────────────┐
│                      APP EXPO RN (SDK 58)                    │
│  ┌─────────────┐    ┌──────────────┐    ┌────────────────┐   │
│  │ premiumStore│───▶│ RevenueCat   │───▶│ App Store /   │   │
│  │  (store)    │◄───│ SDK          │◄───│ Google Play    │   │
│  └──────┬──────┘    └──────┬───────┘    └────────────────┘   │
│         │                  │ Webhooks                        │
│         │            ┌─────▼──────────┐                      │
│         │            │ Supabase Edge  │                      │
│         │            │ Function       │                      │
│         │            └─────┬──────────┘                      │
│         │                  ▼                                 │
│         │         ┌────────────────┐                         │
│         └────────▶│ profiles.      │                         │
│                   │ is_premium     │                         │
│                   │ (RLS Supabase) │                         │
│                   └────────────────┘                         │
│                                                              │
│  Affichage conditionnel :                                    │
│  {!isPremium && <AdMobBanner />}   ← pubs masquées si premium│
│  {!isPremium && showInterstitialAd()}                        │
└──────────────────────────────────────────────────────────────┘
```

---

## 4. Phase 1 — Configuration des stores (2-3 jours)

### 4.1 App Store Connect (iOS)

```
App Store Connect → App (ASC App ID: 1661710973)
  └── Fonctionnalités → Achats in-app
        └── Groupe d'abonnements : "premium"
              ├── premium_monthly  → "Premium Mensuel"  → 1 mois → Tier 3 (2,99 €)
              └── premium_yearly   → "Premium Annuel"   → 1 an   → Tier 17 (14,99 €)
        └── App Store Server Notifications v2 → URL RevenueCat (phase 2)
        └── Review Information : capture d'écran du paywall
```

### 4.2 Google Play Console (Android)

```
Play Console → App (com.MK.PetanqueGCU)
  └── Monétiser → Produits → Abonnements → "premium"
        ├── Base plan mensuel : ID premium_monthly → 2,99 €
        └── Base plan annuel  : ID premium_yearly  → 14,99 €
  └── Paramètres → Compte développeur API → lier projet Google Cloud (JSON service account)
```

> **Règle d'or** : les IDs de produits doivent être **identiques** sur iOS et Android (`premium_monthly`, `premium_yearly`).

---

## 5. Phase 2 — Configuration RevenueCat Dashboard (1 jour)

1. [app.revenuecat.com](https://app.revenuecat.com) → New Project → "Tournois Pétanque App"
2. **Project settings → Apps** :
   - iOS : bundle ID `TournoisPetanqueApp` → copier **API Key iOS** (`appl_...`)
   - Android : package `com.MK.PetanqueGCU` → copier **API Key Android** (`goog_...`)
3. Coller l'URL App Store Server Notification dans App Store Connect
4. Uploader le service account JSON Google Cloud
5. **Product catalog → Products** : importer/créer `premium_monthly` et `premium_yearly`
6. **Entitlements → New** : identifier `premium` → attacher les 2 produits
7. **Offerings → "default"** :
   - Package `$rc_monthly` → `premium_monthly`
   - Package `$rc_annual` → `premium_yearly`
8. **Paywalls → Create Paywall** (no-code) :
   - Couleur principale : `#0594ae`
   - Titre : "Passez Premium"
   - Avantages : ✓ Sans pub ✓ Sync multi-appareils ✓ Nouvelles features en avant-première ✓ Soutien au dev
   - Badge "Populaire" sur le bouton annuel
9. **Project settings → Integrations → Webhooks** :
   - URL : `https://pjwgepngyhmvvaranelt.supabase.co/functions/v1/revenuecat-webhook`
   - Tous les événements (INITIAL_PURCHASE, RENEWAL, CANCELLATION, EXPIRATION...)

---

## 6. Phase 3 — Intégration code dans l'app (4-6 jours)

### 6.1 Installation

```bash
npx expo install react-native-purchases react-native-purchases-ui
# Puis nouveau dev build (pas de config plugin requis avec expo-dev-client) :
eas build --profile development --platform all
```

### 6.2 Fichiers à créer

> Les extraits ci-dessous sont les esquisses du plan. L'implémentation retenue
> (module commun web/natif `revenuecat.common.ts`, `premiumStore`, redemption
> web) vit dans `src/services/purchases/`.

#### `src/services/purchases/revenuecat.ts`

```typescript
import Purchases, { LOG_LEVEL } from 'react-native-purchases';
import { Platform } from 'react-native';

const API_KEY = Platform.select({
  ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY, // appl_xxxxx
  android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY, // goog_xxxxx
});

export async function initRevenueCat(appUserID?: string) {
  if (!API_KEY) {
    console.warn('RevenueCat API key not configured');
    return;
  }
  if (__DEV__) {
    Purchases.setLogLevel(LOG_LEVEL.VERBOSE);
  }
  Purchases.configure({
    apiKey: API_KEY,
    appUserID, // Supabase user.id → cross-device
  });
}

export async function loginRevenueCat(userId: string) {
  const { customerInfo } = await Purchases.logIn(userId);
  return customerInfo;
}

export async function logoutRevenueCat() {
  await Purchases.logOut();
}
```

#### `src/services/purchases/premiumStore.ts`

> Implémentation retenue : le statut vit hors de React (`premiumStore.ts` :
> `getIsPremium`, `usePremiumState`, `refreshPremium`, `applyCustomerInfo`), la
> garde d'écran dans `usePremiumAccess.ts` (`guard()`, `isLoading`). L'esquisse
> ci-dessous montre la lecture de l'entitlement, reprise par le store.

```typescript
import Purchases from 'react-native-purchases';
import { useEffect, useState, useCallback } from 'react';

const PREMIUM_ENTITLEMENT = 'premium';

export function usePremiumState() {
  const [isPremium, setIsPremium] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const checkPremium = useCallback(async () => {
    try {
      const customerInfo = await Purchases.getCustomerInfo();
      const active =
        customerInfo.entitlements.active[PREMIUM_ENTITLEMENT] !== undefined;
      setIsPremium(active);
    } catch (e) {
      console.warn('Erreur vérification premium:', e);
      setIsPremium(false);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    checkPremium();
    Purchases.addCustomerInfoUpdateListener((customerInfo: any) => {
      const active =
        customerInfo.entitlements.active[PREMIUM_ENTITLEMENT] !== undefined;
      setIsPremium(active);
    });
  }, [checkPremium]);

  return { isPremium, isLoading, refresh: checkPremium };
}
```

#### `src/screens/paywall/index.native.tsx` (et `index.tsx` pour le web)

> Sur natif : paywall no-code du SDK. Sur web : `src/screens/paywall/index.tsx`
> rend `WebPaywall` (paywall hébergé RevenueCat, cf. § 12) — Metro choisit le
> fichier selon la plateforme.

```typescript
import RevenueCatUI from 'react-native-purchases-ui';
import type { CustomerInfo } from 'react-native-purchases';
import { useGoBack } from '@/hooks/useGoBack';
import { applyCustomerInfo } from '@/services/purchases/premiumStore';

export default function Paywall() {
  const goBack = useGoBack();

  // Achat comme restauration : le SDK fournit le customerInfo, on l'applique
  // directement (pas de relecture réseau).
  const onPremiumObtained = (customerInfo: CustomerInfo) => {
    if (applyCustomerInfo(customerInfo)) goBack();
  };

  return (
    <RevenueCatUI.Paywall
      options={{ offering: undefined }} // offering "default"
      onPurchaseCompleted={({ customerInfo }) => onPremiumObtained(customerInfo)}
      onRestoreCompleted={({ customerInfo }) => onPremiumObtained(customerInfo)}
      onDismiss={goBack}
    />
  );
}
```

#### `src/app/paywall.tsx`

```typescript
import { useAuth } from '@/components/supabase/SessionProvider';
import { revenueCat } from '@/services/purchases/revenuecat';
import Paywall from '@/screens/paywall';
import AchatIndisponible from '@/screens/paywall/components/AchatIndisponible';
import { Redirect } from 'expo-router';

// Application de l'invariant § 0 : pas de paywall sans session, donc pas
// d'achat rattaché à un identifiant anonyme.
export default function PaywallRoute() {
  const { session } = useAuth();

  if (!session) return <Redirect href="/connexion" />;
  if (!revenueCat.isPurchasesConfigured()) return <AchatIndisponible />;

  return <Paywall />;
}
```

> Raccourci : le fichier réel enveloppe ces deux écrans dans `SafeAreaView` et
> applique le thème (`useTheme`).

### 6.3 Fichiers à modifier

| Fichier                                            | Modification                                                                                                |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `src/app/_layout.tsx`                              | `useEffect(() => initPremiumListener(), [])` dans `RootLayout` (abonne le listener du SDK, ne lit aucun statut) |
| `src/components/supabase/SessionProvider.tsx`      | Au changement de session : `session?.user` → `loginRevenueCat(...)` puis `applyLoginCustomerInfo` ; sinon **aucun appel SDK**, `markSessionNotLinked()` + `settlePremiumLoading()` |
| `src/screens/choix-mode-tournoi/index.tsx` (~L232) | `{!isPremium && <AdMobInscriptionsBanner />}`                                                               |
| `src/screens/choix-type-tournoi/index.tsx` (~L105) | `{!isPremium && <AdMobInscriptionsBanner />}`                                                               |
| `src/screens/match-detail/index.tsx` (~L262)       | `{!isPremium && <AdMobMatchDetailBanner />}`                                                                |
| `src/screens/generation-matchs/index.tsx`          | `if (!isPremium) showInterstitialAd()`                                                                      |
| `src/screens/parametres/index.tsx`                 | Ajouter un `Item` "Passer Premium" / "Gérer abonnement" dans la section Réglages                            |

### 6.4 Chargement du statut

`premiumStore` démarre sur `isPremium: false, isLoading: true` : pendant cette
fenêtre un abonné ressemble à un non-abonné. La règle est donc unique et vaut
pour toutes les actions premium (synchro manuelle, synchro auto, pubs) :

- `usePremiumAccess().guard()` ne laisse passer qu'un premium **confirmé**.
  Pendant `isLoading` l'action est refusée **et** le paywall n'est pas ouvert.
- L'appelant lit `isLoading` et affiche un **état neutre** (spinner, bouton
  désactivé) plutôt qu'un cadenas ou un toast de refus, qui affirmeraient un
  statut encore inconnu.
- Cette garde est la seule source de vérité de l'UI : `getIsPremium()` reste
  réservé aux modules non-React (interstitiel AdMob, synchro automatique).

```typescript
const guard = useCallback(() => {
  if (isPremium) return true;
  if (!isLoading) navigate('/paywall');
  return false;
}, [isPremium, isLoading, navigate]);
```

---

## 7. Phase 4 — Synchronisation Supabase (2-3 jours)

### 7.1 Migration SQL

`supabase/migrations/0003_premium_status.sql` :

```sql
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_premium boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS premium_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS revenuecat_app_user_id text;

CREATE INDEX IF NOT EXISTS profiles_is_premium_idx
  ON public.profiles(is_premium) WHERE is_premium = true;
```

La migration livrée ne crée pas `profiles_is_premium_idx` : les deux seules
requêtes qui lisent `is_premium` (`is_premium()` et `apply_revenuecat_event()`)
filtrent sur la clé primaire, et 0002 a supprimé les index morts signalés par
l'advisor `unused_index`. Les migrations 0004 à 0006 ajoutent `premium_event_at`,
ferment l'écriture client (`REVOKE UPDATE, INSERT … FROM authenticated`) et
créent la RPC `apply_revenuecat_event()`.

### 7.2 Edge Function webhook

`supabase/functions/revenuecat-webhook/index.ts`, déployée avec
`verify_jwt = false` : le secret partagé est donc la seule authentification.
L'interprétation des events vit dans `event.ts` (pure, testée en Jest), le
transport dans `handler.ts` (sans effet de bord, testé en Deno), et `index.ts`
ne garde que le câblage du runtime. Ordre du transport :

1. `POST` uniquement (405) ;
2. `content-length` annoncé supérieur à 64 000 octets → 413 ;
3. authentification **avant** de lire le corps : en-tête
   `Authorization: Bearer <REVENUECAT_WEBHOOK_SECRET>` comparé à temps constant
   (`timingSafeEqual`), sinon 401. **Sans secret, tout est refusé en 401** : un
   appelant anonyme ne peut pas distinguer « secret absent » de « secret
   erroné » ;
4. lecture du corps **en flux**, interrompue dès le dépassement de 64 000
   octets (413) : un corps `Transfer-Encoding: chunked` reste borné, il ne peut
   pas faire allouer une mémoire non bornée ;
5. JSON invalide → 400 ; event sans `type` ou `app_user_id` → 400 (un 200 le
   perdrait, RevenueCat ne rejoue pas un 2xx) ;
6. `app_user_id` non-uuid → 200 `skipped` (filet de sécurité, cf. § 0) ;
7. garde d'environnement : un event `SANDBOX` n'est appliqué que si le profil
   porte `is_tester = true` (migration 0007) ; tout autre environnement que
   `PRODUCTION` est ignoré en 200 ;
8. écriture par la RPC `apply_revenuecat_event(...)`, qui met à jour
   `profiles.is_premium`, `premium_expires_at` et `revenuecat_app_user_id` puis
   ignore un event plus ancien que le dernier appliqué ; profil inconnu
   (`no_profile`) → 500 pour déclencher les tentatives de RevenueCat.

```typescript
// index.ts : câblage runtime ; le handler injecte secret, RPC et drapeau testeur.
const handle = createHandler({
  getSecret: () => Deno.env.get('REVENUECAT_WEBHOOK_SECRET'),
  applyEvent: (params) => supabase.rpc('apply_revenuecat_event', params),
  isTester: async (appUserId) => {
    // lecture de profiles.is_tester avec la clé service_role
    /* ... */
  },
});
Deno.serve(handle);
```

`deno check`, `deno lint` et `deno test` du handler tournent en CI (job
« Check Edge Functions ») : `tsc` ne peut pas vérifier ce module (import
`https://esm.sh/...` et globales `Deno`).

```bash
supabase functions deploy revenuecat-webhook
supabase secrets set --env-file supabase/functions/.env
```

### 7.3 Fallback côté client

Dans `src/services/purchases/premiumStore.ts` (`refreshPremium`), lire aussi
`profiles.is_premium` depuis Supabase comme source secondaire (utile si
RevenueCat temporairement injoignable). Piste non retenue dans la version
livrée : le client ne lit pas `profiles.is_premium`, la synchro interroge la RPC
`is_premium()` (`syncEngine`) et RevenueCat reste la source de vérité côté UI.

---

## 8. Phase 5 — Écran "Gérer mon abonnement" (1 jour)

Créer `src/app/compte/abonnement.tsx`.

**Option A (recommandée)** : Customer Center no-code de RevenueCat :

```typescript
import { CustomerCenter } from 'react-native-purchases-ui';
```

**Option B (simple)** : deep link vers les réglages natifs (satisfait l'exigence Apple) :

```typescript
import { Platform, Linking } from 'react-native';

if (Platform.OS === 'ios') {
  Linking.openURL('https://apps.apple.com/account/subscriptions');
} else {
  Linking.openURL('https://play.google.com/store/account/subscriptions');
}
```

---

## 9. Phase 6 — Tests et déploiement (2-3 jours)

| Test                  | Comment                                                                             |
| --------------------- | ----------------------------------------------------------------------------------- |
| Test Store RevenueCat | Sans config store, achat gratuit "1_month_subscription" via `Purchases.configure()` |
| Sandbox Apple         | Compte Sandbox Tester dans App Store Connect → Réglages iPhone → App Store          |
| License Tester Google | Play Console → Setup → License testing                                              |
| Restauration          | Désinstaller/réinstaller → `appUserID` restaure les achats                          |
| Webhook               | Logs Supabase Edge Function                                                         |
| Cross-device          | Achat iPhone → même compte Android → premium actif                                  |
| Cache offline         | Couper réseau → statut premium persiste (cache SDK ~5 min)                          |

```bash
eas build --profile preview --platform all
```

---

## 10. Checklist finale

```
□ Phase 1 : Produits créés App Store Connect + Play Console (IDs identiques)
□ Phase 2 : Projet RevenueCat configuré (clés, entitlement "premium", offering "default", paywall publié, webhook)
□ Phase 3 : SDK installé, fichiers créés (revenuecat.ts, premiumStore.ts, usePremiumAccess.ts, screens/paywall/index.tsx + index.native.tsx, app/paywall.tsx)
□ Phase 3 : _layout.tsx initialise RevenueCat
□ Phase 3 : SessionProvider lie/délie RevenueCat au login/logout
□ Phase 3 : 4 écrans AdMob masqués si premium
□ Phase 3 : Bouton "Passer Premium" dans les paramètres
□ Phase 4 : Migration SQL profiles.is_premium appliquée
□ Phase 4 : Edge Function webhook déployée et testée
□ Phase 5 : Écran "Gérer abonnement" (Customer Center ou lien natif)
□ Phase 6 : Tests sandbox OK, build EAS preview OK
□ Phase 6 : Soumission stores avec captures du paywall
```

---

## 11. Variables d'environnement à définir

```bash
# .env (ou secrets EAS)
EXPO_PUBLIC_REVENUECAT_IOS_KEY=appl_xxxxxxxxxxxx
EXPO_PUBLIC_REVENUECAT_ANDROID_KEY=goog_xxxxxxxxxxxx
EXPO_PUBLIC_REVENUECAT_WEB_KEY=web_xxxxxxxxxxxx   # app "RevenueCat Billing (Web)"
EXPO_PUBLIC_REVENUECAT_WEB_PAYWALL_URL=https://pay.rev.cat/xxxxxxxxxxxx
# Portail de gestion web (Stripe) : secours quand customerInfo.managementURL
# est absent.
EXPO_PUBLIC_REVENUECAT_WEB_PORTAL_URL=https://billing.stripe.com/p/session/xxxxxxxxxxxx
```

---

## 12. Phase 7 — Web (RevenueCat Billing / Stripe)

Le web utilise **RevenueCat Billing** (Stripe) via le **paywall hébergé** :
mêmes entitlements que iOS/Android, mais **sans redemption** côté application
(voir « Limites web connues »). L'achat est attribué au compte par
`app_user_id`, donc le webhook met à jour `profiles.is_premium` comme pour le
mobile.

### Dashboard RevenueCat

1. **Connecter Stripe** : Project settings → Connect Stripe account (ou créer un sandbox claimable pour tester).
2. **Créer l'app Web** : Project → Apps → ajouter une app **RevenueCat Billing (Web)** → copier sa **clé API web** (`web_...`).
3. **Produits web** : Products → New → choisir l'app Web Billing → IDs identiques aux stores :
   `premium_monthly` (2,99 €/mois) et `premium_yearly` (14,99 €/an).
4. **Les rattacher** à l'entitlement `premium` et à l'offering `default` (mêmes packages `$rc_monthly` / `$rc_annual`) — le SDK choisit automatiquement le produit selon la plateforme.
5. **URL de retour Stripe** : dans les réglages de l'app web, définir la return URL (ex: `http://localhost:8081/paywall` en dev, `https://<domaine>/paywall` en prod).

### Code livré

- `revenuecat.ts` : clé `EXPO_PUBLIC_REVENUECAT_WEB_KEY`, `isPurchasesConfigured()` vrai sur web, `restore` = relecture du `customerInfo`.
- `src/screens/paywall/index.tsx` → `WebPaywall` : ouvre le **paywall hébergé** RevenueCat (`EXPO_PUBLIC_REVENUECAT_WEB_PAYWALL_URL`) avec `?app_user_id=<user.id>` → Stripe Checkout → retour à la return URL. Sur les deux plateformes, l'absence de clé affiche `AchatIndisponible`.
- `useCleanRedemptionToken.ts` : au montage, retire `redemption_token` de l'URL web. Il n'y a rien à redenrer : l'entitlement arrive par `getCustomerInfo()` sur le même `app_user_id`.
- `src/screens/abonnement` : un abonné web dispose de « Gérer mon abonnement », qui ouvre `customerInfo.managementURL` (portail Stripe), sinon `EXPO_PUBLIC_REVENUECAT_WEB_PORTAL_URL`. Sur web, « Restaurer mes achats » est libellé « Vérifier mon abonnement ».
- `loginRevenueCat(user.id)` fonctionne sur web → abonnement partagé mobile ↔ web.

> **Note SDK v11** : `RevenueCatUI.Paywall` sur web affiche un faux « Preview Paywall » (`shouldUsePreviewAPIMode()` = true sur web). Le vrai achat web passe obligatoirement par le **paywall hébergé** (lien rev.cat) + Stripe, d'où le `WebPaywall` custom.

### Webhooks

Aucun changement : les achats web envoient les mêmes événements (`store: "STRIPE"`, `INITIAL_PURCHASE`, `RENEWAL`, `EXPIRATION`…) → l'Edge Function met à jour `profiles.is_premium` comme pour le mobile.

### Limites web connues

En mode navigateur (SDK `react-native-purchases` 11), `isWebPurchaseRedemptionURL`,
`redeemWebPurchase`, `getProducts`, `purchaseProduct` et `restorePurchases`
lèvent « not supported on web platform ». Le web ne passe donc pas par une
redemption : il s'appuie sur `app_user_id` (paywall hébergé) et sur le statut
serveur écrit par le webhook. `restorePurchases()` y est une simple relecture du
`customerInfo`.
