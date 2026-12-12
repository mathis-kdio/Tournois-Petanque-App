# Plan de mise en place RevenueCat — Tournois Pétanque App

> Date : 2026-05-15
> Version app : 4.0.0-beta-2
> Auteur : Mathis Cadio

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
│  │ usePremium()│───▶│ RevenueCat   │───▶│ App Store /   │   │
│  │  (hook)     │◄───│ SDK          │◄───│ Google Play    │   │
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

#### `src/services/purchases/usePremium.ts`

```typescript
import Purchases from 'react-native-purchases';
import { useEffect, useState, useCallback } from 'react';

const PREMIUM_ENTITLEMENT = 'premium';

export function usePremium() {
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

#### `src/components/paywall/PremiumPaywall.tsx`

```typescript
import { Paywall } from 'react-native-purchases-ui';
import { useRouter } from 'expo-router';

export default function PremiumPaywallScreen() {
  const router = useRouter();

  return (
    <Paywall
      options={{ offering: undefined }} // offering "default"
      onPurchaseCompleted={({ customerInfo }) => {
        if (customerInfo.entitlements.active['premium']) router.back();
      }}
      onRestoreCompleted={({ customerInfo }) => {
        if (customerInfo.entitlements.active['premium']) router.back();
      }}
      onDismiss={() => router.back()}
    />
  );
}
```

#### `src/app/paywall.tsx`

```typescript
import PremiumPaywallScreen from '@/components/paywall/PremiumPaywall';
export default PremiumPaywallScreen;
```

### 6.3 Fichiers à modifier

| Fichier                                            | Modification                                                                                                |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `src/app/_layout.tsx`                              | Ajouter `useEffect(() => initRevenueCat(), [])` dans `RootLayout`                                           |
| `src/components/supabase/SessionProvider.tsx`      | Dans `onAuthStateChange` : `session?.user` → `loginRevenueCat(session.user.id)`, sinon `logoutRevenueCat()` |
| `src/screens/choix-mode-tournoi/index.tsx` (~L232) | `{!isPremium && <AdMobInscriptionsBanner />}`                                                               |
| `src/screens/choix-type-tournoi/index.tsx` (~L105) | `{!isPremium && <AdMobInscriptionsBanner />}`                                                               |
| `src/screens/match-detail/index.tsx` (~L262)       | `{!isPremium && <AdMobMatchDetailBanner />}`                                                                |
| `src/screens/generation-matchs/index.tsx`          | `if (!isPremium) showInterstitialAd()`                                                                      |
| `src/screens/parametres/index.tsx`                 | Ajouter un `Item` "Passer Premium" / "Gérer abonnement" dans la section Réglages                            |

---

## 7. Phase 4 — Synchronisation Supabase (2-3 jours)

### 7.1 Migration SQL

`supabase/migrations/0003_premium_status.sql` :

```sql
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_premium boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS premium_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS revenuecat_user_id text;

CREATE INDEX IF NOT EXISTS profiles_premium_idx
  ON public.profiles(is_premium) WHERE is_premium = true;
```

### 7.2 Edge Function webhook

`supabase/functions/revenuecat-webhook/index.ts` :

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

serve(async (req) => {
  const body = await req.json();
  const event = body.event;
  const appUserId = event.app_user_id; // = Supabase user.id (via logIn)
  const entitlements = event.entitlements || {};

  const isPremium = entitlements.premium?.is_active === true;
  const expiresAt = entitlements.premium?.expires_date || null;

  const { error } = await supabase
    .from('profiles')
    .update({
      is_premium: isPremium,
      premium_expires_at: expiresAt,
      revenuecat_user_id: appUserId,
    })
    .eq('id', appUserId);

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
    });
  }
  return new Response(JSON.stringify({ received: true }), {
    headers: { 'Content-Type': 'application/json' },
    status: 200,
  });
});
```

```bash
supabase functions deploy revenuecat-webhook
```

### 7.3 Fallback côté client

Dans `usePremium.ts`, lire aussi `profiles.is_premium` depuis Supabase comme source secondaire (utile si RevenueCat temporairement injoignable).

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
□ Phase 3 : SDK installé, fichiers créés (revenuecat.ts, usePremium.ts, PremiumPaywall.tsx, paywall.tsx)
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
```

---

## 12. Phase 7 — Web (RevenueCat Billing / Stripe)

Le SDK `react-native-purchases` supporte le web : achats web via **RevenueCat Billing** (Stripe),
mêmes entitlements que iOS/Android. Le code est déjà prêt (`Platform.select` sur la clé web,
paywall rendu sur web aussi).

### Dashboard RevenueCat

1. **Connecter Stripe** : Project settings → Connect Stripe account (ou créer un sandbox claimable pour tester).
2. **Créer l'app Web** : Project → Apps → ajouter une app **RevenueCat Billing (Web)** → copier sa **clé API web** (`web_...`).
3. **Produits web** : Products → New → choisir l'app Web Billing → IDs identiques aux stores :
   `premium_monthly` (2,99 €/mois) et `premium_yearly` (14,99 €/an).
4. **Les rattacher** à l'entitlement `premium` et à l'offering `default` (mêmes packages `$rc_monthly` / `$rc_annual`) — le SDK choisit automatiquement le produit selon la plateforme.
5. **URL de retour Stripe** : dans les réglages de l'app web, définir la return URL (ex: `http://localhost:8081/paywall` en dev, `https://<domaine>/paywall` en prod).
6. Le même **paywall no-code** s'affiche sur web (V2 paywalls supportés sur web).

### Code (déjà en place)

- `revenuecat.ts` : `Platform.select({ web: EXPO_PUBLIC_REVENUECAT_WEB_KEY })`, `isPurchasesConfigured()` vrai sur web, `redeemWebPurchaseFromUrl()` (redemption web).
- `useWebPurchaseRedemption.ts` : appelé dans `_layout.tsx` — si l'URL courante est un lien de redemption `rev.cat`, on le redeeme (`Purchases.redeemWebPurchase`) puis `refreshPremium()`.
- `PremiumPaywall.tsx` : sur **mobile** → `RevenueCatUI.Paywall` (natif no-code). Sur **web** → `WebPaywall` (custom) qui ouvre le **paywall hébergé** RevenueCat (`EXPO_PUBLIC_REVENUECAT_WEB_PAYWALL_URL`, lien `rev.cat/...` du dashboard) avec `?app_user_id=<user.id>` → Stripe Checkout → retour à la return URL → redemption auto.
- `restorePurchases()` : sur web, fallback sur `getCustomerInfo()`.
- `loginRevenueCat(user.id)` fonctionne sur web → abonnement partagé mobile ↔ web.

> **Note SDK v11** : `RevenueCatUI.Paywall` sur web affiche un faux « Preview Paywall » (`shouldUsePreviewAPIMode()` = true sur web). Le vrai achat web passe obligatoirement par le **paywall hébergé** (lien rev.cat) + Stripe, d'où le `WebPaywall` custom.

### Webhooks

Aucun changement : les achats web envoient les mêmes événements (`store: "STRIPE"`, `INITIAL_PURCHASE`, `RENEWAL`, `EXPIRATION`…) → l'Edge Function met à jour `profiles.is_premium` comme pour le mobile.

### Limites web connues

`getProducts`, `purchaseProduct`, `restorePurchases` natifs non supportés sur web — on passe par le Paywall + `getCustomerInfo`.
