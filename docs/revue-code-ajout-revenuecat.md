# Revue de code — branche `ajout-revenuecat`

> Périmètre : `git diff main` — 65 fichiers, 3 331 insertions, 75 suppressions. Merge-base `0ccfd8d`.
> **Document revu et corrigé le 2026-12-13** : chaque point a été re-vérifié sur le code réel (lignes, mécanismes), les vérifications annoncées ont été rejouées, et le projet Supabase hébergé (`pjwgepngyhmvvaranelt`) a été inspecté.
> Chaque point porte un **statut** : `Valide` = constat exact ; `Partiel` = fond juste mais un détail, une lignée ou une sévérité est faux ; `Appliqué` = correctif livré ; `Faux` = à écarter (aucun point ne l'est totalement après vérification).
> Numérotation stable : les trous correspondent à des points retirés de la liste.
> **État des correctifs** : **37 points appliqués** — #2, #41 et #47 en première passe, puis 34 autres points en seconde passe le même jour (un commit par point, détail en § 9.3). Les points restants sont soit à arbitrer (§ 8), soit des non-traitements assumés (§ 9.1 et § 9.4).
> Les points liés à l'Edge Function `revenuecat-webhook` sont regroupés dans un tableau à part (§ 3).

## Synthèse après vérification

| Statut | Nombre |
| --- | --- |
| `Valide` | 8 |
| `Partiel` | 10 |
| `Appliqué` | 37 |
| `Faux` | 0 |

Les 18 lignes non passées en `Appliqué` se répartissent ainsi : 2 correctifs **partiellement** livrés (#50, sans le renommage `hasApiKey()` ; #53, sans le `deno check` en CI), 2 non-traitements assumés du bruit i18n (#55, #56 — § 9.4) et 14 points structurants à arbitrer (§ 8 : #5, #8, #17, #24–#28, #32, #34, #39, #42–#44).

Les corrections apportées à la version initiale portent sur :

- **sévérités** : #4, #22, #24, #25, #26, #27, #28, #29, #37, #38, #39, #50, #52, #54, #56, #57, #59, #60, #61 revues à la baisse ; #6, #13, #16, #19 confirmés majeurs ;
- **sous-affirmations fausses** retirées ou rectifiées : #3 (pubs désactivées), #5 (« sans aucun message »), #7 (« pas de retry après achat »), #8 (« curseur avancé » — déjà corrigé dans le diff), #17 (« autorise `syncCycle` non gardé »), #21 (« rejeu en boucle »), #24 (`ON CONFLICT` non couvert), #25 (« réactivent les policies du starter »), #27 (« suppression inutile »), #28 (« incohérence »), #32 (mécanisme du double cycle), #33 (« hors `finally` »), #37 (impact du faux `Error`), #39 (deux citations de tests), #41 (comptage « 6 abonnements »), #44 (« trait pour trait »), #47 (« réimplémente `_openURL` »), #54 (`project_id`), #56 (`tsconfig.json`), #60 (« 12 autres routes ») ;
- **constats ajoutés** hors revue initiale : état réel de la base hébergée (§ 6), mutex à 120 s, `adoptReplace` qui purge avant le pull, blocage du logout après expiration premium ;
- **reclassement** : les points applicatifs sont triés par sévérité réelle, le SQL reste avec les nitpicks, le webhook a son propre tableau (§ 3).

## Vérifications exécutées (rejouées le 2026-12-13)

| Vérification | Résultat |
| --- | --- |
| `npx jest src/services/purchases src/services/sync src/hooks src/components/SyncRefreshButton.test.tsx` — **avant correctifs** | 10 suites / **99 tests verts** — conforme |
| `npx tsc --noEmit` | **61 erreurs** sur 8 fichiers. **Une seule** concerne un fichier du diff ; les 60 autres sont dans `src/store/reducers/*` (48), `src/screens/pdf-export/index.tsx` (3) et `src/screens/joueurs-tournoi/index.tsx` (1), jamais touchés par la branche — `tsc` était donc déjà rouge sur `main` |
| `npx eslint` sur le périmètre | 2 erreurs `react-hooks/set-state-in-effect` **préexistantes** dans les bannières AdMob |
| **Après application de #2, #41 et #47** (re-mesure du 2026-12-13) | `jest` : 12 suites / **112 tests verts** (+2 suites, +13 tests) ; `tsc` : **61 erreurs, inchangé** (aucune introduite, la prop `activeThumbColor` toujours présente) ; `eslint` : **0 problème** sur les fichiers de #2, et les 2 erreurs AdMob préexistantes sur le reste du périmètre |
| **Après la 2e passe : 34 points** (re-mesure du 2026-12-13) | Périmètre de référence élargi au webhook : 15 suites / **153 tests verts** (base : 10 suites / 99 tests) ; suite complète `npx jest` : 25 suites / **247 tests verts** ; `npx tsc --noEmit` : **61 erreurs, inchangé** (dont l'unique erreur du diff, `activeThumbColor`, assumée) ; `eslint` sur les fichiers touchés : **0 erreur**, seuls des warnings préexistants (`react-doctor/*`) ; `npx prettier --check` : conforme |
| Base hébergée (prod) | **`public.is_premium()` n'existe pas** et aucune policy `premium_required` n'est présente → `0005_premium_gate.sql` **n'est pas déployée** ; `0004_premium_hardening.sql` est appliquée sous un autre nom (`premium_hardening`) → voir § 6. 1 155 profils, **0 `is_premium`**, 1 `revenuecat_app_user_id`, `premium_event_at` toujours NULL : la chaîne d'octroi n'a encore jamais rien accordé en prod. Contrôle du 2026-12-13 : `apply_revenuecat_event` renvoie toujours `boolean` et sa signature est inchangée ⇒ **`0006` n'est pas déployée non plus** |

---

## 1. Majeurs (application)

| # | Statut | Sévérité | Fichier:ligne | Constat vérifié | Correctif |
| --- | --- | --- | --- | --- | --- |
| 2 | `Appliqué` | **Majeur** | `premiumStore.ts:70-98` + `src/app/_layout.tsx:86-89` + `SessionProvider.tsx:22-31,52-67` | La 1re lecture premium part de `initPremiumListener()` (`refreshPremium()`), donc **avant** que `SessionProvider` n'ait fini `await getSession()` puis `Purchases.logIn(userId)`. `inFlightRefresh` déduplique **sans identité** : le `refreshPremium()` post-`logIn` réutilise la promesse anonyme. Une lecture anonyme qui résout **après** le listener du SDK écrase l'état juste (`applyCustomerInfo(false)`). Résultat : `guard()` envoie un abonné au paywall. | **Appliqué (§ 9.3)** : époque dans `premiumStore` (`resetPremium` et `applyLoginCustomerInfo` invalident les lectures en vol, `inFlightRefresh` libéré) et `loginRevenueCat` remonte le `customerInfo` de `logIn`, appliqué directement par `SessionProvider`. |
| 3 | `Appliqué` | **Majeur** | `premiumStore.ts:63-67` + `SessionProvider.tsx:56-66` | `resetPremium()` force `isLoading = isPurchasesConfigured()` ; si `linkRevenueCat()` rejette, le `catch` publie `markSessionNotLinked()` et **ne referme jamais** `isLoading` → `guard()` (`usePremiumAccess.ts:17`) renvoie `true` en boucle et `/compte/abonnement` reste sur « ... ». Nuances : les **pubs ne sont pas désactivées** (elles dépendent de `isPremium === false`), et un nouvel événement auth ou un retour réseau referme l'état de façon incidente. | `setLoading(false)` (ou `refreshPremium()`) dans un `finally` du rattachement. | **Appliqué (§ 9.3)** :
| 5 | `Valide` | **Majeur** | `premiumStore.ts:10,73-77,108-110` + `autoSyncSetting.ts:29-33` + `syncTrigger.tsx:131-134` | Clé RevenueCat absente ⇒ `isPremium` reste `false` par construction ⇒ toute synchro est coupée (le gating est bien **introduit par cette branche**). Le paywall répond « Achats indisponibles ». En revanche « sans aucun message » est faux : toast `sync_auto_premium`, cadenas et écran dédié existent — mais le message (« Réservé aux membres Premium ») est **trompeur** dans ce cas. | Exposer un état `unknown` / `premiumAvailable` ; ne pas appliquer le gating premium quand le SDK n'est pas configuré (la RLS tranche). |
| 6 | `Appliqué` | **Majeur** | `syncTrigger.tsx:203-207` | `if (!isPremium) return` sort de l'effet de login **avant** `prepareLoginSync()` (`:213`), seul appelant de `purgeSyncedRows()` / `setLocalDataOwner()` / `setAdoptionPending()` (`syncAccount.ts:159-199`). Aucune purge n'existe au `SIGNED_OUT` (`SessionProvider.tsx:82-89`). Sur appareil partagé, un non-abonné voit les données du compte précédent ; le propriétaire local n'est jamais réenregistré. Aucune écriture n'est poussée vers le mauvais compte (synchro coupée) : c'est une fuite locale, pas une corruption distante. | Garder `prepareLoginSync()` hors du gate ; ne conditionner que `runCycle()`. Point le plus sérieux de la revue. | **Appliqué (§ 9.3)** :
| 8 | `Partiel` | **Majeur** (le reste) | `syncEngine.ts:525-543` + `syncAccount.ts:249-254` | Un SELECT refusé par `premium_required` renvoie 0 ligne sans erreur et `runPull` retourne `{pulled:0, errors:[]}` = succès (`syncTrigger.tsx:167-170` met `lastSyncRef` à jour) : exact. **En revanche « curseur avancé » est périmé** : le diff ajoute `if (premiumActive !== false)` (`syncEngine.ts:534-541`), donc le curseur n'avance plus quand le serveur refuse — un test le couvre. Restent valides : aucun signal utilisateur, `remoteAccountHasData()` (`syncAccount.ts:221-239`) lit un refus comme « compte vide » (donc un mauvais choix d'adoption proposé), et `adoptReplace` **purge avant** le pull (`:251`) dont les `errors` sont ignorés (`syncTrigger.tsx:297`). | Si `fetched.length === 0 && isServerPremiumActive() === false` → remonter une erreur explicite ; vérifier le premium **avant** la purge d'`adoptReplace`. |
| 13 | `Appliqué` | **Majeur** | `useWebPurchaseRedemption.ts:30-58` | `redemptionAttempted` est remis à `false` uniquement quand le redeem **jette** (`:38-42`), pas sur l'issue `'retryable'` (`:50-51`), alors que l'URL est conservée : aucun nouvel essai possible dans la session, un rechargement manuel est nécessaire. Le correctif initial (« nouvel essai sur la prochaine notification `linked` ») est **insuffisant** : `SessionProvider.tsx:53-55` ne republie jamais `linked` pour le même utilisateur. | `redemptionAttempted = false` dans la branche `retryable`, plus un déclencheur explicite (timer court ou action utilisateur). | **Appliqué (§ 9.3)** :
| 16 | `Appliqué` | **Majeur** | `screens/compte/components/BlockLogoutAlertDialog.tsx:107-111` | Le bouton « Réessayer la synchro » disparaît pour un non-premium sans explication ; il ne reste que « forcer » (perte de données) ou annuler. Aggravant constaté : `useForceSync()` (`screens/compte/hooks/useForceSync.ts:15-18`) **n'est pas gaté premium**, donc le bouton retiré fonctionnerait. Nuance : le texte ne promet pas explicitement un nouvel essai, c'est la disparition qui est muette. | Texte conditionnel + bouton « Passer Premium » à la place du bouton masqué (ou afficher le bouton, puisqu'il fonctionne). | **Appliqué (§ 9.3)** :
| 19 | `Appliqué` | **Majeur** | `components/supabase/SessionProvider.tsx:24-31,50-67` | (a) `linkedUserId` initialisé à `undefined` : au démarrage **sans** session, `undefined === undefined` ⇒ ni `logoutRevenueCat()` ni `markSessionNotLinked()` ; le SDK garde l'identité RC persistée et `initPremiumListener` lit son `customerInfo`. (b) Passage direct A → B sans `logOut`. (c) `markSessionLinked` est publié dans le `.then` **sans** vérifier que la session n'a pas changé, tandis que le `catch` est gardé sur `linkedUserId` mais appelle `markSessionNotLinked()` **hors** du `if` → l'échec de A écrase un lien B réussi. | Sentinelle `'unset'`, `logOut()` si l'identifiant diffère, jeton de génération comparé avant chaque publication. | **Appliqué (§ 9.3)** :
| 35 | `Appliqué` | **Majeur a11y** / mineur code | `AutoSyncToggle.tsx:19-23,42-50` | `Pressable` (accessible par défaut) englobe le `Switch` : la ligne devient un seul élément a11y et le switch n'est plus focalisable (certain sur iOS, variable sur Android) ; `onPress={guard}` ne bascule rien pour un premium ; aucun `accessibilityState`/`hint` alors que `sync_auto_premium` existe. | `accessibilityRole="switch"` + `accessibilityState={{checked, disabled}}` sur la ligne, `accessible={false}` sur le switch, `onPress` qui bascule quand ce n'est pas verrouillé. | **Appliqué (§ 9.3)** :

## 2. Mineurs (application)

| # | Statut | Sévérité | Fichier:ligne | Constat vérifié | Correctif |
| --- | --- | --- | --- | --- | --- |
| 4 | `Appliqué` | **Mineur** | `premiumStore.ts:107-118` + `revenuecat.common.ts:144-153` | `listenerInitialized = true` est posé avant l'inscription réelle, dont l'échec est avalé par un `console.warn`. Un échec d'import ou de `configure()` ⇒ listener jamais réinstallé pour la session. Impact borné : les refresh explicites subsistent (login, retour réseau, `restoreAndApply`). | `addCustomerInfoListener` en `Promise<void>`, drapeau posé dans le `.then`, remis à `false` dans le `catch`. | **Appliqué (§ 9.3)** :
| 7 | `Appliqué` | **Mineur** (défaut) | `syncEngine.ts:366-380` | Exact : `42501` est traité comme définitif et le `break` ne sort que de la boucle `attempt`, pas de `PUSH_ORDER` → un upsert refusé + une erreur identique par table restante ; le commentaire « arrêter » (`:367`) est faux. En revanche **« pas de retry après achat » est faux** : `isPremium` est dans les deps de l'effet de login (`syncTrigger.tsx:280`), l'achat relance `prepareLoginSync()` + `runCycle('app_open')`. | Drapeau `premiumRequired`, sortie de la boucle `attempt` **et** de la boucle des tables quand `accountDeleted` ou `premiumRequired` est vrai. Constat annexe (non listé initialement) : après expiration, l'outbox ne se vide plus ⇒ `checkLogout()` (`syncAccount.ts:280-285`) bloque toute déconnexion normale. | **Appliqué (§ 9.3)** :
| 12 | `Appliqué` | **Mineur** | `.gitignore:15` + `supabase/.gitignore:6-8` + `.env.example` | Exact : `.gitignore` n'ignore que `.env.local`, `supabase/.gitignore` (fichier **neuf**, template CLI) n'ignore que `.env.local` / `.env.keys` / `.env.*.local`, et `.env.example` (neuf, 4 lignes) ne documente que les `EXPO_PUBLIC_REVENUECAT_*`. Imprécisions : le trou racine est **préexistant sur `main`**, aucun `.env` n'existe dans l'arbre, et les deux secrets serveur ne se posent pas dans un `.env` de repo (`REVENUECAT_WEBHOOK_SECRET` via `supabase secrets set`, cf. en-tête du webhook l. 4 ; `SUPABASE_SERVICE_ROLE_KEY` injectée par la plateforme). | Ajouter `.env` aux deux `.gitignore` et documenter les 2 secrets serveur dans `.env.example`, dans une section séparée. | **Appliqué (§ 9.3)** :
| 14 | `Appliqué` | **Mineur** | `revenuecat.common.ts:155-170` + `useWebPurchaseRedemption.ts:48-58` | Le `customerInfo` renvoyé par le SDK sur `SUCCESS` est jeté (`redeemWebPurchaseFromUrl` ne retourne que l'issue), le store est rafraîchi par un `refreshPremium()` **non attendu**, puis l'URL est nettoyée. Incohérence interne : `paywall/index.native.tsx:20-24` applique bien le `customerInfo` directement. « Non-premium jusqu'au prochain lancement » n'est pas démontré (le listener web peut converger). | Propager `customerInfo` dans le résultat et `applyCustomerInfo()` de façon synchrone avant `replaceState`. | **Appliqué (§ 9.3)** :
| 15 | `Appliqué` | **Mineur** | `src/screens/paywall/components/AchatIndisponible.tsx:8-14` | Écran sans header ni bouton, et le header est désactivé globalement (`_layout.tsx:111`). « Bloqué » est excessif : le back OS et le back navigateur restent disponibles — c'est une **affordance** manquante, pas une impasse dure. | `TopBarBack` ou bouton `t('annuler')` → `router.canGoBack() ? router.back() : router.replace('/')`. | **Appliqué (§ 9.3)** :
| 17 | `Partiel` | **Mineur** | `usePremiumAccess.ts:16-22` + `useManualRefresh.tsx:28` + `compte/index.tsx:71-72` | Contradiction confirmée : `guard()` échoue **ouvert** pendant `isLoading`, `getIsPremium()` échoue **fermé** → un abonné lit « Réservé aux membres Premium » pendant l'hydratation. L'ordre `guard()` avant `if (!user)` est exact, mais l'affirmation « autorise `forceSync()` → `syncCycle()` non gardé (RLS 42501 au démarrage à froid) » est **fausse** : la garde `user` / `actionLoading` suit immédiatement, et `useForceSync` revérifie `user`. | Une règle explicite `'yes' / 'no' / 'unknown'` consommée par l'UI **et** par `runCycle` ; ordonner `if (!user)` avant `guard()`. |
| 29 | `Appliqué` | **Mineur** | `paywall/index.native.tsx:22,35` + `WebPaywall.tsx:46` | `router.back()` sans `canGoBack()` — exact (`grep canGoBack src/` = 0). Scénario étroit et conséquence faible : un `GO_BACK` non géré est un no-op (bouton mort), pas un blocage. | `router.canGoBack() ? router.back() : router.replace('/')`. | **Appliqué (§ 9.3)** :
| 30 | `Appliqué` | **Mineur** | `compte/hooks/useAutoSyncEnabled.ts:13-15,31` | `enabled: stored ?? true` affiche le switch ON avant la lecture (visible seulement pour un premium ayant désactivé) ; `getAutoSyncEnabled()` sans `.catch()` ⇒ un rejet laisse `stored === undefined` **à vie**, donc `isLoading` permanent et switch définitivement désactivé. | `.catch(() => setStored(true))` + ne rien afficher tant que `stored === undefined`. | **Appliqué (§ 9.3)** :
| 31 | `Appliqué` | **Mineur** | `syncTrigger.tsx:128-174,330,351,360` | `runCycle` n'a pas de `catch` autour de `await isAutoSyncActive()` et de la chaîne `syncCycle().then().finally()`. 3 appelants sur 4 n'attendent pas la promesse (`:330`, `:351`, `:360` via `useManualRefresh.tsx:39` et `SyncRefreshButton.tsx:18`) → rejets non gérés. Nuance : la source la plus probable est `syncCycle` (DB/transaction), pas AsyncStorage. | `try/catch/finally` autour du corps ; `lastSyncRef.current = 0` en cas d'échec. | **Appliqué (§ 9.3)** :
| 32 | `Partiel` | **Mineur** | `syncTrigger.tsx:280,330` | `isPremium` est bien dans les deps de l'effet de login, mais le mécanisme décrit est **faux** : l'effet NetInfo a `[userId, runCycle]` en deps et ne lit jamais `isPremium`. Effet réel : chaque bascule premium rejoue `prepareLoginSync()` (jusqu'à 9 `select … limit(1)`) et un cycle redondant ; le second cycle est de toute façon refusé par le mutex. Constat annexe : quand un cycle est refusé par le mutex, son `.finally` fait retomber `isSyncing` alors qu'un cycle tourne encore. | Lire le premium via une ref, garder `[userId, runCycle, runPush]` en deps, séquencer l'adoption par `userId`. |
| 33 | `Appliqué` | **Mineur** | `screens/abonnement/index.tsx:37-57,64-91` | Le booléen de `restoreAndApply()` est ignoré (aucun retour si rien n'est restauré — exigence Apple) et sur web `restore` = simple `getCustomerInfo`, donc le bouton ne fait rien tout en affichant un spinner : exact. « `setRestoring(false)` hors `finally` » n'est pas un bug (`Alert.alert` est synchrone). | Exploiter le retour (toast « aucun achat trouvé ») et masquer/annoter le bouton quand le restore est un no-op. | **Appliqué (§ 9.3)** :
| 34 | `Valide` | **Mineur** | `screens/abonnement/index.tsx:79-85` | Sur web, un premium n'obtient aucune action (`Platform.OS !== 'web' && …` rend `false`). Nuance : la résiliation Stripe se fait hors app ; il manque un lien de portail, pas une fonction cassée. | Lien équivalent web ou masquer la section avec explication. |
| 38 | `Appliqué` | **Mineur** | `screens/compte/index.tsx:71-72,113-117` | `guard()` est bien évalué avant `if (!user)`, mais le cas est **inatteignable** : bouton désactivé sans `user` ou pendant `actionLoading`, et route protégée par `Stack.Protected` (`src/app/compte/_layout.tsx:8`). Seule la partie a11y tient : `LockIcon` est le seul signal « premium requis », sans label ni hint. | Ajouter `accessibilityHint={t('sync_auto_premium')}` et/ou un libellé ; inverser l'ordre des gardes par cohérence. | **Appliqué (§ 9.3)** :
| 39 | `Partiel` | **Mineur** | `autoSyncSetting.test.ts:77-84`, `revenuecat.common.test.ts:106-117`, `useSyncRefreshProps.test.tsx:77,94`, `premiumStore.test.ts:6,82-88` | Fonds exact : le test « la synchro manuelle reste ouverte » n'exerce pas la synchro manuelle, `useSyncRefreshProps` n'asserte que `placement` (ne distingue pas `sync_auto_premium` de `sync_hors_ligne_toast`), le test « sans clé API » mocke `isPurchasesConfigured → true`, et il n'existe **aucun test** de `syncTrigger` ni du webhook. Deux citations faux : `revenuecat.common.test.ts:106-117` **a** une assertion (`.not.toThrow()`, faible) et `premiumStore.test.ts:28-31` sont des fixtures `as any`, pas un test. | Extraire `shouldRunSync({trigger, isPremium, autoSyncEnabled})` et la tester ; asserter le **message** ; typer les mocks ; renommer les tests. |
| 42 | `Valide` | **Mineur** | `autoSyncSetting.ts:29-33`, `useManualRefresh.tsx:26-31`, `usePremiumAccess.ts:15-22`, `syncTrigger.tsx:131-134,204` | Règle « synchro ⇒ premium » implémentée **au moins 4 fois** avec des réactions différentes (silence, silence, toast, paywall) et `isAutoSyncActive()` relit AsyncStorage à chaque cycle et chaque push debouncé. Le commentaire « règle unique » est faux. | `canSync()` (`'yes' / 'no' / 'unknown'`) + cache mémoire invalidé par le toggle ; les écrans ne décident que de la réaction. |
| 43 | `Valide` | **Mineur** | `SyncRefreshButton.tsx:14-19` + `useManualRefresh.tsx:28-31` | Double gate sur le même bouton (`guard()` puis `getIsPremium()`), avec deux politiques opposées pendant le chargement. Chemin web uniquement (`SyncRefreshButton.tsx:21`). | Un seul point de décision (voir #17 / #42). |
| 53 | `Valide` | **Mineur** | `tsconfig.json:43-46` + `eslint.config.js:20` | `exclude` remplace celui d'`expo/tsconfig.base` (`tsc --showConfig` inclut désormais `babel.config.cts`, `eslint.config.js`, `jest.config.js`, `metro.config.js`, `tailwind.config.js`) ; `supabase` est ignoré par eslint et `supabase/functions` exclu de `tsc` ⇒ la Edge Function n'est **jamais** typée ni lintée. « Perd `android`, `ios` » est sans effet (dossiers inexistants, workflow managé). | Recopier l'`exclude` de base + `supabase`, et ajouter un `supabase/functions/tsconfig.json` (lib Deno) + `deno check`/`deno lint` en CI. | **Partiellement appliqué (§ 9.3)** :

## 3. Webhook RevenueCat (Edge Function)

`supabase/functions/revenuecat-webhook/index.ts` — fonction déployée (`verify_jwt: false`, version 14 en prod). #53 (couverture `tsc`/`eslint` de la fonction) est traité avec les mineurs applicatifs.

| # | Statut | Sévérité | Fichier:ligne | Constat vérifié | Correctif |
| --- | --- | --- | --- | --- | --- |
| 9 | `Appliqué` | **Mineur** | `index.ts:59-78` + `config.jsonc:472-476` | Mécanique exacte : `body = await req.json()` (l. 61) précède le contrôle `Authorization` (l. 73-78), sur une fonction `verify_jwt = false`. Sévérité surestimée : tout appel anonyme finit en 401, la plateforme Edge borne déjà le corps, aucun effet métier. Léger décalage de lignes (`config.jsonc:472-476`, pas 469-477). | Contrôler l'en-tête **avant** `req.json()` (durcissement, pas correctif de sécurité). | **Appliqué (§ 9.3)** :
| 10 | `Appliqué` | **Mineur** (majeur si 0005 déployée) | `0004_premium_hardening.sql:56,79-80` + `index.ts:172-177` | Côté SQL, `apply_revenuecat_event` renvoie un `boolean` qui confond « événement périmé » (voulu) et « profil inexistant » ; côté webhook, `applied: data === true` est renvoyé en **200** dans les deux cas, sans log. Un octroi perdu ne rejoue pas avant le prochain `RENEWAL`. Le cas « périmé » étant intentionnel, seul `no_profile` est un trou — rare, `handle_new_user` créant le profil (`0001:446`). | Retourner `text` (`'applied' / 'stale' / 'no_profile'`) ; 5xx + log sur `no_profile`. | **Appliqué (§ 9.3)** :
| 20 | `Appliqué` | Nitpick | `index.ts:76` | `auth !== \`Bearer ${secret}\`` : non constant-time. Attaque impraticable via HTTPS + jitter, bonne pratique uniquement. | Comparer des `Uint8Array` en XOR. | **Appliqué (§ 9.3)** :
| 21 | `Appliqué` | Nitpick | `index.ts:122-124,155-157` | `new Date(x).toISOString()` jette un `RangeError` sur une valeur non numérique (garde = truthiness seule) → 500. En revanche « RevenueCat rejoue en boucle » est faux : le nombre de tentatives est borné. | `Number.isFinite(x)` avant conversion, sinon `undefined`. | **Appliqué (§ 9.3)** :
| 22 | `Appliqué` | Mineur | `index.ts:54,59` | Handler anonyme passé à `serve()`, `body: any`, aucune fonction exportée, **aucun test** sous `supabase/` (le module client en a 202 lignes). | Extraire `export async function handle(req)` + un type `RevenueCatEvent`, tester `targetsPremium`, `expirationFromEvent` et le mapping ACTIVE/NEUTRAL/REVOKE. | **Appliqué (§ 9.3)** :
| 23 | `Appliqué` | Mineur | `index.ts:11-12` | `esm.sh/@supabase/supabase-js@2` résout la dernière 2.x à chaque déploiement ; `std@0.168.0` ne sert que pour `serve` (millésime 2023, pas 2022). | Épingler une version exacte et passer à `Deno.serve`. | **Appliqué (§ 9.3)** :

## 4. Refactorisations et simplifications

| # | Statut | Sévérité | Fichier:ligne | Constat vérifié | Correctif |
| --- | --- | --- | --- | --- | --- |
| 41 | `Appliqué` | Nitpick | `premiumStore.ts:120-126` | Deux hooks pour un état unique `{isPremium, isLoading}` déjà remplacé par référence stable. Comptage initial faux (« 6 abonnements sur 3 sites ») : `usePremiumAccess` a 4 consommateurs (`SyncRefreshButton`, `compte/index`, `AutoSyncToggle`, `BlockLogoutAlertDialog`) + `abonnement/index` (2) + `syncTrigger` (1) + 2 bannières ⇒ jusqu'à ~13 souscriptions. | **Appliqué (§ 9.3)** : un seul `usePremiumState()` (`useSyncExternalStore(subscribe, getState, getState)`), les 5 consommateurs destructurent `isPremium` / `isLoading`. |
| 44 | `Partiel` | Nitpick | `AutoSyncToggle.tsx:24-51` | Réimplémente l'essentiel de `src/components/Item.tsx` (mêmes classes, taille d'icône, couleur), mais « trait pour trait, seul le slot de droite » est inexact : le cadenas est dans le groupe **gauche** et l'`arrow-right` disparaît ; l'API actuelle d'`Item` ne peut pas exprimer cette ligne. | Ajouter une prop `rightSlot` (et un slot gauche) à `Item`, ou extraire `ItemRow`. |
| 47 | `Appliqué` | Nitpick | `abonnement/index.tsx:15-35` | Le fichier fait sa propre sélection `Platform.OS` + `Linking.openURL(...).catch(...)`. « Réimplémente `_openURL` » n'est que partiel : seul l'appel d'ouverture est dupliqué (avec un `.catch` que `_openURL` n'a pas), et réutiliser `_openPlateformLink` tel quel **casserait le web** (`src/utils/link.ts:3-5` ignore ses arguments). | **Appliqué (§ 9.3)** : `storeSubscriptions.ts` porte les URLs en constantes, `storeSubscriptionsUrl(platform)` et `openStoreSubscriptions()` (testés) ; l'écran n'a plus ni `Linking` ni URL en dur. |
| 49 | `Appliqué` | Nitpick | `paywall/index.tsx:6-8` / `index.native.tsx:12-14` | Même garde `!isPurchasesConfigured() → <AchatIndisponible/>` dans les deux variantes (duplication en partie imposée par la résolution `.native.tsx`). | Déplacer la garde dans `src/app/paywall.tsx`, point d'entrée unique. | **Appliqué (§ 9.3)** :
| 50 | `Valide` | Nitpick | `revenuecat.common.ts:84,109-111,169` | `apiKey!` (protégé en amont par `if (!apiKey)`, donc sans risque) ; `?? 'failed'` mort car le `Record` est exhaustif (et contredit le commentaire du `Record`) ; `isPurchasesConfigured()` signifie « clé API présente ». Les deux premiers sont factuels, le troisième relève du nommage. | `apiKey` en paramètre typé `string`, supprimer le `??`, renommer `hasApiKey()`. | **Partiellement appliqué (§ 9.3)** :
| 51 | `Appliqué` | Nitpick | `syncEngine.ts:201-214` | Le JSDoc de `runPush` (13 lignes) est collé au helper `pgErrorCode` ; la doc de `runPush` (défini l. 263) est orpheline. | Remonter les 4 helpers au-dessus du bloc JSDoc. | **Appliqué (§ 9.3)** :
| 52 | `Appliqué` | Nitpick | `autoSyncSetting.ts:14-17` + `useAutoSyncEnabled.ts:31` | La valeur par défaut `true` est écrite deux fois ; `isAutoSyncActive` nomme « auto actif » une règle qui mélange premium et réglage local. | Exporter `AUTO_SYNC_DEFAULT`, renommer `canAutoSync()`. | **Appliqué (§ 9.3)** :

## 5. Nitpicks (application et migrations)

| # | Statut | Sévérité | Fichier:ligne | Constat vérifié | Correctif |
| --- | --- | --- | --- | --- | --- |
| 24 | `Partiel` | Nitpick | `0004_premium_hardening.sql:29-44` | Le trigger est `BEFORE UPDATE` seulement : l'`INSERT` n'est pas couvert — exact. En revanche « `ON CONFLICT DO UPDATE` non couvert » est **faux** (il déclenche bien `BEFORE UPDATE`), et le trou est inexploitable : `INSERT` n'est granté que sur `(id, username, full_name, avatar_url, website)`. Le trigger est même redondant avec les grants colonnes. | `BEFORE INSERT OR UPDATE` avec `NEW.is_premium := false` sur `INSERT` (défense en profondeur). |
| 25 | `Partiel` | Nitpick | `0004:12-18` | `REVOKE` puis re-`GRANT` colonnes confirmé ; `grep "from('profiles')"` = **0** dans `src/` ; la ligne 18 est bien redondante avec `0001:459-463`. Mais « réactivent les policies permissives du starter » n'est pas démontrable depuis le repo (aucune migration ne crée de policy `UPDATE` sur `profiles`), et les grants excluent les colonnes premium : la surface rouverte se limite à 4 colonnes non premium. | Revoke sec sans re-grant ; supprimer la ligne 18. |
| 26 | `Valide` | Nitpick | `0003_premium_status.sql:10-12` | Index partiel `profiles_is_premium_idx` sur un booléen jamais filtré (tous les accès passent par la PK `id`) — présent aussi en prod. Motif identique à celui pour lequel `0002` a droppé les `*_pull_idx`. | Supprimer l'index. |
| 27 | `Partiel` | Nitpick | `0004:89-94` | Au HEAD, aucune migration ne crée `profiles_select_own` (la policy réelle est `profiles_owner_select`, `0001:478`), et elle n'existe pas en prod : no-op sur base fraîche. Mais la `0003` de la branche l'a créée avant d'être réécrite ⇒ sur une base où cette révision a été appliquée, le `DROP` est la **seule** façon de la retirer. Le vrai reproche est d'avoir réécrit une migration déjà appliquée. | Conserver le `DROP`, et à l'avenir ajouter une migration au lieu de réécrire. |
| 28 | `Partiel` | Nitpick | `0005_premium_gate.sql:42-43` | « La 2e instruction annule la 1re » est littéralement vrai mais c'est l'idiome « reset à un état connu puis grant minimal » (identique en `0004:84-87`) ; le `REVOKE … FROM PUBLIC` reste effectif pour `PUBLIC`/`anon`. Aucun changement fonctionnel. | Aucun (ou `REVOKE … FROM PUBLIC, anon;` par lisibilité). |
| 36 | `Appliqué` | Nitpick | `src/app/paywall.tsx:13-15` | `session === undefined` est inatteignable : `SessionProvider.tsx:110` ne rend les enfants qu'après `setLoading(false)`, posé dans le même batch que `setSession`. `!session` couvre déjà `undefined`. | Supprimer la branche et resserrer le type du contexte à `Session` ou `null`. | **Appliqué (§ 9.3)** :
| 37 | `Appliqué` | Nitpick / mineur | `AdMobInscriptionsBanner.native.tsx:28-34`, `AdMobMatchDetailBanner.native.tsx:28-34`, `AdMobGenerationTournoiInterstitiel.native.tsx:40-43` | (a) vrai : `fetchConsent()` + `setState` tournent pour une bannière jamais affichée (l'erreur eslint préexistante) ; (b) vrai : le refus premium passe par un faux `Error('premium: no ads')`, mais **sans impact** — le consommateur (`generation-matchs/index.tsx:73-77`) le traite comme « pub fermée » et navigue normalement ; (c) vrai mais **préexistant à `main`** : ce diff n'ajoute que les gardes premium. | Conditionner l'effet de consentement à `!isPremium` ; retour explicite (`'ready' / 'skipped'`) au lieu du faux `Error` ; retourner un `unsubscribe`. | **Appliqué (§ 9.3)** :
| 40 | `Appliqué` | Nitpick | `services/purchases/sessionLink.ts:19-22` | `listeners.forEach` sans garde : un listener qui jette fait rejeter `markSessionLinked()`, interprété par `SessionProvider` comme un échec de rattachement. Aucun abonné actuel ne jette de façon synchrone. Même motif dans `premiumStore.ts:14-16`. | Itérer sur une copie avec `try { l(state) } catch {}`. | **Appliqué (§ 9.3)** :
| 54 | `Appliqué` | Nitpick | `supabase/config.jsonc` | Le fichier est bien le template `supabase init` (CLI v3, format `config.jsonc`) + le bloc `functions["revenuecat-webhook"].verify_jwt = false` (`:472-476`), sans aucun secret (10 `env(...)`, tous hors périmètre). En revanche « `project_id` ≠ projet hébergé » n'est pas un défaut : le fichier documente que c'est l'identifiant **local** (commentaire `:5-7`), et c'est le nom du dossier. Restent exacts : `auth.site_url` 127.0.0.1, `additional_redirect_urls` locaux, `minimum_password_length: 6`. | En-tête « local uniquement » ; neutraliser/commenter les clés hors périmètre avant tout `config push`. | **Appliqué (§ 9.3)** :
| 55 | `Valide` | Nitpick | `src/assets/languages/*.json` (12) + `syncTrigger.tsx:8,400` + `syncEngine.test.ts:572,574` | Le remplacement `…` → `...` touche les 12 fichiers de langue (1 ligne chacun) et 4 lignes de code (2 dans `syncTrigger`, 2 dans `syncEngine.test.ts`) — soit 32 lignes au total, sans rapport avec RevenueCat. La citation `syncEngine.test.ts:522` est fausse. 5 fichiers (`ar/it/mg/sv/th`) ne sont pas importés par `i18n.js`. | Revertir ces hunks (les fichiers de langue seront réécrits par Crowdin de toute façon). |
| 56 | `Partiel` | Nitpick | `src/assets/languages/*.json` | `fr.json` et `en.json` finissaient par `\n` sur `main` et finissent par `}` : régression réelle, mais elle concerne **les 12 fichiers**, pas 2. `tsconfig.json` est un **faux positif** : il n'avait déjà pas de newline final sur `main` (le `\ No newline` du diff porte sur une ligne de contexte, valable des deux côtés). | Rétablir le saut de ligne final (surtout avant la prochaine sync Crowdin). |
| 57 | `Appliqué` | Nitpick | `useWebPurchaseRedemption.ts:49` | `refreshPremium()` flottant sans `void`, alors que la même fonction écrit `void attempt(...)` l. 63. Aucune règle `no-floating-promises` n'est configurée. | `void refreshPremium()`. | **Appliqué (§ 9.3)** :
| 58 | `Appliqué` | Nitpick | `useWebPurchaseRedemption.ts:57-58` | `replaceState({}, '', pathname)` supprime tous les query params et le hash (pas seulement le jeton RC) et ne prévient pas Expo Router. Portée limitée au web et aux issues `redeemed`/`failed`. | Retirer uniquement les paramètres RC via `URLSearchParams` + `router.replace(pathname)`. | **Appliqué (§ 9.3)** :
| 59 | `Appliqué` | Nitpick | `BlockLogoutAlertDialog.tsx:16-21`, `compte/index.tsx:9-10` | Imports `@/services/sync/...` avant `@/services/purchases/...`. Aucune règle `import/order` n'est configurée (`eslint` = 0 problème sur ces fichiers) : c'est purement conventionnel. | Placer `purchases` avant `sync`. | **Appliqué (§ 9.3)** :
| 60 | `Appliqué` | Nitpick | `src/app/paywall.tsx:23` | `edges={['left','right']}` est la seule occurrence du repo (`grep "edges=" src/` = 1), sans effet sur web. « Les 12 autres routes » est faux : **26** fichiers `src/app/**` utilisent le wrapper `SafeAreaView` sans `edges`. | Aligner sur les autres routes. | **Appliqué (§ 9.3)** :
| 61 | `Appliqué` | Nitpick | `abonnement/index.tsx:64-68,87` | `'...'` en dur comme placeholder de chargement (non traduit, non lu par a11y) alors que le repo a `<Loading/>` (8+ écrans) et `<Spinner/>` ; le CTA « Passer Premium » n'est conditionné qu'à `isPremium`, donc il s'affiche pendant `isLoading`. | `<Loading/>` et CTA conditionné à `!isLoading`. | **Appliqué (§ 9.3)** :

## 6. Constats hors revue initiale

| Sujet | Constat | Impact |
| --- | --- | --- |
| Migrations vs base hébergée | L'historique appliqué contient `0003_premium_status` et `premium_hardening`, **pas** `0004_premium_hardening` ni `0005_premium_gate` sous ces noms. `public.is_premium()` est absente et aucune policy `premium_required` n'existe. | Le contenu de `0004` est bien en prod (sous un autre nom), mais **`0005` n'est pas déployée** : tout le bloc 42501 / pull refusé (#7, #8) est dormant. Un déploiement de `0005` couperait la synchro de tous les non-premium, comme l'avertit son en-tête. |
| Chaîne d'octroi jamais exercée | 1 155 profils, `0` avec `is_premium`, `1` avec `revenuecat_app_user_id`, `premium_event_at` toujours NULL. | Aucun octroi n'a encore été observé en prod : argument pour ne pas appliquer `0005` avant un achat sandbox de bout en bout, et pour vérifier #10 en conditions réelles. |
| Mutex de synchro | `syncEngine.ts:62-81` : simple booléen de module, libéré d'office après `SYNC_LOCK_TIMEOUT_MS = 120_000`. | Un pull long (nouvel appareil, réseau lent) autorise un second cycle concurrent au bout de 2 min. |
| `adoptReplace` | `syncAccount.ts:249-254` : purge **puis** `pull()`, dont les `errors` sont ignorés (`syncTrigger.tsx:297`). | « Remplacer » sur un serveur qui refuse la lecture (0005) vide l'appareil sans rien récupérer ni message. |
| Logout après expiration | L'outbox ne se vide plus (42501 définitif) ⇒ `checkLogout()` (`syncAccount.ts:266-269`) renvoie `canLogout: false` en boucle. | L'utilisateur est poussé vers le logout destructif ; à arbitrer avec #7 et #16. |

## 7. Ordre de traitement révisé

> Mise à jour du 2026-12-13 après la 2e passe : les lots 1 à 8 ci-dessous sont **livrés** (détail en § 9.3). Ce qui reste tient en trois lignes ; le reste du plan initial est conservé pour mémoire.

**Reste à faire, par ordre de valeur**

1. **Déployer `0006_revenuecat_event_outcome.sql`** (sinon le webhook déployé attend encore un `boolean` de `apply_revenuecat_event`) puis `0005_premium_gate.sql` — décision produit, rien ne doit être poussé sans arbitrage (§ 8).
2. **Arbitrer les points structurants** : #5 (état `unknown` quand le SDK n'est pas configuré), #8 (erreur explicite sur un pull refusé), #17/#42/#43 (une seule règle de gating), #32 (deps de l'effet de login), #34 (lien de gestion web), #39 (qualité des tests), #44 (`Item` avec `rightSlot`), #24–#28 (nouvelles migrations SQL plutôt que réécriture de `0004`/`0005`).
3. **Câbler `deno check` en CI** (étape prête, § 9.4) et laisser Crowdin traiter #55/#56.

<details>
<summary>Plan initial (livré, conservé pour mémoire)</summary>

1. **#6, #19** : fuite des données du compte précédent sur appareil partagé, et rattachement RC faux. Aucun autre point ne casse à ce point le contrat de confidentialité ou l'identité d'achat.
2. **#3, #17, #43** : état premium restant (une seule règle `'yes' / 'no' / 'unknown'`, `isLoading` refermé sur l'échec de rattachement).
3. **#13, #14** : chaîne « je paie → je suis premium » côté web.
4. **#7, #8** (avec #16) : refus premium silencieux, avant d'envisager le déploiement de `0005`.
5. **#10, #9, #22, #23** (§ 3) et **#12** : webhook et secrets (dont la doc `.env.example`).
6. **#15, #16**, a11y (#35, #38) : UX.
7. Le reste par lots : SQL (#24–#28), tooling (#53), refactos (#44, #49–#52), bruit (#55–#61).

</details>

## 8. Questions restantes à arbitrer

| Question | Impact |
| --- | --- |
| Après un achat, `premiumStore` (RevenueCat) et la RLS (`profiles.is_premium`, webhook) font-ils foi tous les deux, ou faut-il lire `rpc('is_premium')` et faire un OR côté client (fallback § 7.3 du plan) ? | Détermine #5, #7, #8, #17. |
| `isLoading` doit-il échouer **ouvert** (accès laissé passer) ou **fermé** (paywall) quand le SDK met du temps ? Aujourd'hui le code fait les deux selon l'appelant. | Détermine #3, #17, #43. |
| Quand déployer `0005_premium_gate.sql` ? La migration coupe la synchro de **tous** les non-premium et aucun octroi n'a encore été observé en prod. | Si non, #8 reste dormant mais #7/#16 (outbox bloquée) deviennent visibles dès le premier abonné expiré. |
| Le contenu de `0004` étant déjà en prod sous le nom `premium_hardening`, comment réaligner l'historique de migrations (renommage / `migration repair`) ? | Conditionne la reproductibilité des déploiements futurs. |

## 9. Historique — points retirés, non-traitements et correctifs

Section de traçabilité : elle conserve ce qui a été **écarté** du plan d'action, ce qui a été **invalidé** lors de la vérification, et ce qui a été **livré**. Les points retirés gardent leur numéro d'origine (d'où les trous dans les tableaux).

### 9.1 Points retirés sans correction — arbitrage du 2026-12-13

| # | Sujet | Décision | Motif | Si le sujet revient |
| --- | --- | --- | --- | --- |
| #1 | `activeThumbColor` absent de `SwitchProps` (`AutoSyncToggle.tsx:47`) | Non corrigé (assumé) | La prop **fonctionne au runtime** (transmise telle quelle, ignorée par le SDK) : l'erreur `TS2769` est cosmétique, et `tsc` était déjà rouge sur `main` (60 erreurs dans des fichiers jamais touchés par la branche). | Typer la prop dans `src/components/ui/switch/styled-switch.tsx` et `.native.tsx`, **sans** la supprimer. |
| #11 | 16 clés i18n présentes seulement dans `fr.json` | Non corrigé localement | `crowdin.yml` a `src/assets/languages/fr.json` en `source` : toute retouche manuelle des 11 autres fichiers serait écrasée au prochain sync. | Synchroniser Crowdin. D'ici là, les 6 locales actives non françaises (`en-US`, `en-GB`, `pl-PL`, `nl-NL`, `de-DE`, `dk-DK`) affichent le français sur le paywall et l'écran abonnement. |
| #18 | `webPaywallUrl.ts` : hôte de l'URL paywall non validé | Retiré de la liste | L'URL vient d'un `EXPO_PUBLIC_*` figé au build et non contrôlé par l'utilisateur : durcissement anti-misconfiguration, pas une injection. | Allowlist d'hôte (`pay.rev.cat` ou suffixe configurable) le jour où la variable devient dynamique. |
| #45 | `AdMobInscriptionsBanner` et `AdMobMatchDetailBanner` quasi identiques | Retiré de la liste | Duplication **préexistante à `main`**, hors périmètre de la branche. | Factoriser dans un `AdMobBanner` paramétré si les bannières évoluent. |
| #46 | `src/app/compte/abonnement.tsx` : copie du wrapper thème + `SafeAreaView` | Retiré de la liste | Motif appliqué par **26 fichiers** `src/app/**` : c'est la convention du repo, pas une régression de la branche. | Refacto transverse (`SettingsScreen`), à traiter hors revue. |
| #48 | `Text(t('avantages_premium'))` + `<Avantages/>` dupliqué | Retiré de la liste | 2 occurrences, aucun impact fonctionnel. | Porter le titre dans `Avantages` (`titre?: boolean`). |

### 9.2 Affirmations de la v1 tombées à la vérification

Elles ont été corrigées dans les tableaux (§ 1 à § 5) plutôt que gardées telles quelles :

- **déjà corrigé dans la branche** : #8 (« curseur avancé » — `syncEngine.ts:534-541` garde l'avancée du curseur, test dédié).
- **faux positifs** : #56 (`tsconfig.json` n'avait déjà pas de newline final sur `main`), #54 (`project_id` est l'identifiant local documenté par le fichier), #24 (`ON CONFLICT DO UPDATE` déclenche bien les triggers `BEFORE UPDATE`), #28 (le `REVOKE` puis `GRANT` est l'idiome « reset + grant minimal », pas une incohérence).
- **sévérité ou mécanisme surestimés** : #3 (les pubs ne sont pas désactivées), #5 (« sans aucun message » — les messages existent mais sont trompeurs), #7 (« pas de retry après achat »), #9 (tout anonyme finit en 401), #17 (« `syncCycle` non gardé »), #21 (« rejeu en boucle »), #25 (« réactivent les policies du starter »), #27 (« `DROP` inutile »), #32 (mécanisme du double cycle), #33 (« hors `finally` »), #37 (impact du faux `Error`), #47 (« réimplémente `_openURL` »).
- **chiffres faux** : #11 (328/312 et non 329/313, `i18n.js` à la racine), #39 (deux citations de tests), #41 (« 6 abonnements » au lieu de ~13), #44 (« trait pour trait »), #60 (« 12 autres routes » au lieu de 26).

### 9.3 Correctifs appliqués — 2026-12-13

#### #2 — lecture premium époquée et `customerInfo` du `logIn`

| Avant | Après |
| --- | --- |
| `refreshPremium()` dédupliqué sans identité : la lecture anonyme du démarrage pouvait gagner après `logIn` | Époque incrémentée par `resetPremium()` **et** `applyLoginCustomerInfo()` ; une lecture d'une époque antérieure n'écrit plus l'état et ne referme plus `isLoading` (`inFlightRefresh` est libéré au changement d'époque) |
| `loginRevenueCat()` renvoyait `void`, `customerInfo` du `logIn` jeté | `loginRevenueCat()` renvoie `CustomerInfo` ; `SessionProvider` l'applique via `applyLoginCustomerInfo()` (statut juste **et** chargement refermé), sans relecture réseau |

- `premiumStore.ts` : `epoch`, `resetPremium()` qui incrémente et libère `inFlightRefresh`, `doRefreshPremium(epochAtStart)` qui ignore un résultat périmé, `applyLoginCustomerInfo()` (nouveau) qui applique et clôt `isLoading`.
- `revenuecat.common.ts` : `loginRevenueCat()` retourne `result?.customerInfo` (`undefined` si le SDK n'est pas configuré).
- `components/supabase/SessionProvider.tsx` : applique directement le `customerInfo` du `logIn`, avec repli sur `refreshPremium()` s'il est absent.
- Tests : `premiumStore.test.ts` (+3 : lecture ignorée après changement de compte, non-déduplication après reset, application directe du `logIn`) ; `premiumStore.hooks.test.tsx` (+1 : `isLoading` refermé) ; `revenuecat.common.test.ts` (+1 : `customerInfo` remonté).

#### #41 — un seul hook d'état premium

| Avant | Après |
| --- | --- |
| `useIsPremium()` + `usePremiumLoading()` ⇒ deux `useSyncExternalStore` par consommateur | `usePremiumState()` ⇒ un abonnement, retourne `{ isPremium, isLoading }` |

- `premiumStore.ts` : `getIsLoading()` remplacé par `getState()` (instantané stable — `patch()` ne remplace l'objet d'état que si un champ change) ; `PremiumState` exporté ; les deux hooks supprimés.
- 5 sites consommateurs migrés : `usePremiumAccess.ts`, `syncTrigger.tsx`, `AdMobInscriptionsBanner.native.tsx`, `AdMobMatchDetailBanner.native.tsx`, `screens/abonnement/index.tsx` — ils destructurent désormais `{ isPremium }` ou `{ isPremium, isLoading }`.
- Tests : mock de `usePremiumAccess.test.tsx` réécrit sur `usePremiumState` ; `premiumStore.hooks.test.tsx` (nouveau) vérifie l'état initial (`isLoading: true`, clé API présente) puis les transitions, tous exposés par le même hook.

#### #47 — portail d'abonnement des stores extrait

| Avant | Après |
| --- | --- |
| `abonnement/index.tsx` : `Platform.OS === 'ios' ? … : 'android' ? … : null`, URLs en dur dans le corps de la fonction, `Linking.openURL(...).catch(...)` | `storeSubscriptions.ts` : `STORE_SUBSCRIPTIONS_URL` (constantes), `storeSubscriptionsUrl(platform)` (pur, `null` hors store), `openStoreSubscriptions()` (ouverture + `catch`) |

- `screens/abonnement/index.tsx` : import `{ openStoreSubscriptions }`, suppression de la fonction locale et de l'import `Linking` ; `Platform` reste utilisé pour masquer le bouton sur web.
- `storeSubscriptions.test.ts` (nouveau, 7 tests) : URL par plateforme, `null` sur `web` et `windows`, ouverture du bon portail, no-op sur web, `.catch` qui absorbe un échec d'ouverture.
- `openStoreSubscriptions()` reste **sans paramètre** : la fonction sert directement de `onPress` (un paramètre, même optionnel, casse `tsc` en `TS2322` — le handler reçoit l'événement de press).

#### 2e passe — 34 points, un commit par point

Même méthode : chaque constat a été rejoué sur le code réel avant correction, puis un commit dédié par point (le webhook a son propre lot, § 3).

| # | Correctif livré | Vérification |
| --- | --- | --- |
| 3 | `settlePremiumLoading()` dans `premiumStore`, publié par le `catch` de `SessionProvider` quand `linkRevenueCat()` échoue : `isLoading` ne reste plus ouvert, donc `guard()` ne renvoie plus `true` indéfiniment. | `premiumStore.test.ts` (+1) |
| 4 | `addCustomerInfoListener()` renvoie `Promise<void>` ; `initPremiumListener()` relâche `listenerInitialized` dans le `catch` : un listener raté peut être réinstallé. | `revenuecat.common.test.ts` (mocks passés en `async`) |
| 6 | `prepareLoginSync()` sorti du gate premium : purge des données du compte précédent et réenregistrement du propriétaire local rejoués pour **tout** compte connecté ; seul `runCycle()` reste premium. | suite sync |
| 7 | Refus `42501` : `premiumRequired` coupe la boucle de batches **et** le reste de `PUSH_ORDER` (avant, chaque table suivante retentait et échouait). | `syncEngine.test.ts` |
| 9 | Webhook : contrôle `Authorization` **avant** `req.json()`, plus `MAX_BODY_BYTES = 64 000` → 413 sur corps trop gros. | revue |
| 10 | Migration `0006` : `apply_revenuecat_event` renvoie `applied / stale / no_profile` ; le webhook répond **500 + log** sur `no_profile` pour déclencher un rejeu RevenueCat. | signature live vérifiée (`pg_proc`) ; **migration non déployée** |
| 12 | `.env` et `supabase/.env` ignorés par git ; section « secrets serveur » ajoutée à `.env.example`. | `git status` |
| 13 | Garde `redemptionAttempted` rouverte + **un** nouvel essai différé (`RETRY_DELAY_MS = 5 000`) après échec transitoire, timer nettoyé au démontage. | tests `purchases` |
| 14 | `redeemWebPurchaseFromUrl()` renvoie `{ outcome, customerInfo }` ; le hook applique ce `customerInfo` **synchroniquement** (`applyCustomerInfo`) et ne garde `refreshPremium()` qu'en repli. | `revenuecat.common.test.ts` (SUCCESS propage `customerInfo`) |
| 15 | `AchatIndisponible` : bouton « Retourner à l'accueil » (`useGoBack`), l'écran n'ayant ni header ni bouton. | eslint / tsc |
| 16 | `BlockLogoutAlertDialog` : pour un non-premium, texte « Réservé aux membres Premium » + bouton **Passer Premium** au lieu d'un bouton retiré sans explication. | eslint / tsc |
| 19 | `SessionProvider` : sentinelle `UNSET`, `LinkParams`/`isCurrent`, `logOut` RevenueCat sur un changement A→B et garde de génération contre les réponses périmées. | suite `components/supabase` |
| 20 | Webhook : secret comparé en **temps constant** (`timingSafeEqual`, XOR sur `Uint8Array`). | `event.test.ts` (4 cas) |
| 21 | `toIso()` : `Number.isFinite` + bornes avant `new Date(...)`, plus aucun `RangeError` sur `expiration_at_ms` / `event_timestamp_ms` ; un horodatage illisible est ignoré. | `event.test.ts` (8 valeurs + 2 conversions) |
| 22 | `event.ts` : logique pure extraite (`analyseEvent`, `toIso`, `timingSafeEqual`, types `RevenueCatEvent` / `EventAnalysis`) ; `export async function handle(req)` et plus de `body: any`. | **`event.test.ts` : 33 tests** |
| 23 | `Deno.serve` natif (plus de `std@0.168.0` importé pour `serve`) et `@supabase/supabase-js@2.119.0` épinglé. | revue |
| 29 | `useGoBack()` (nouveau, testé) : `back()` si la pile le permet, sinon `replace('/')` ; utilisé par le paywall natif et `WebPaywall`. | `useGoBack.test.ts` (2 cas) |
| 30 | `useAutoSyncEnabled` : `.catch(() => setStored(AUTO_SYNC_DEFAULT))`, `enabled` reste `boolean \| undefined`, la ligne compare `enabled === true` → plus de fausse bascule avant la lecture. | `AutoSyncToggle` |
| 31 | `runCycle()` : `try/catch/finally`, `lastSyncRef.current = 0` en cas d'échec, `isSyncing` refermé seulement si ce cycle l'avait ouvert. | suite sync (55 tests) |
| 33 | `restaurer()` : le booléen de `restoreAndApply()` est exploité (alerte « Aucun abonnement actif ») et `restoring` est remis à zéro dans un `finally`. | eslint / tsc |
| 35 | Ligne « synchro auto » : `accessibilityRole="switch"`, `accessibilityState`, `accessibilityHint` et `onPress` qui bascule réellement. | `AutoSyncToggle` |
| 36 | `src/app/paywall.tsx` : branche `session === undefined` supprimée (état devenu inatteignable depuis #19). | eslint |
| 37 | Bannières : lecture du consentement conditionnée à `!isPremium` (avec `catch` → non personnalisé) ; interstitiel : `initInterstitial()` renvoie `boolean` au lieu du faux `Error('premium: no ads')`, `onAd*` renvoient leur désabonnement, le consommateur nettoie au démontage. | eslint |
| 38 | `compte/index.tsx` : `if (!user)` évalué avant `guard()` et `accessibilityHint` sur le bouton de synchro forcée. | eslint |
| 40 | `sessionLink.publish` : copie du tableau + `try/catch` par listener — un listener fautif n'empêche plus les autres d'être notifiés. | `sessionLink.test.ts` |
| 49 | Garde `!isPurchasesConfigured()` remontée dans `src/app/paywall.tsx` (point d'entrée unique) ; les deux variantes de `screens/paywall` n'en portent plus. | jest `src/screens` + `src/services/purchases` |
| 51 | Les quatre helpers de `syncEngine` remontés au-dessus du JSDoc : la documentation de `runPush` est de nouveau collée à sa fonction. | eslint |
| 52 | `AUTO_SYNC_DEFAULT` exporté (partagé par le réglage et l'UI), `isAutoSyncActive()` renommé `canAutoSync()`. | suite sync |
| 54 | `supabase/config.jsonc` : en-tête « fichier local uniquement » + avertissement sur `supabase config push`. | revue |
| 57 | `void refreshPremium()` : promesse explicitement ignorée. | eslint |
| 58 | `redemptionUrl.ts` : `REDEMPTION_TOKEN_PARAM` + `urlWithoutRedemptionToken()` — seul le jeton est retiré, pas la query entière. | `redemptionUrl.test.ts` (3 cas) |
| 59 | Imports `purchases` avant `sync` sur les deux écrans de compte. | eslint |
| 60 | `edges={['left','right']}` retiré (les insets verticaux reprennent leur rôle). | eslint |
| 61 | `abonnement/index.tsx` : `<Spinner aria-label={t('chargement')} />` au lieu de `'...'`, et CTA masqué pendant `isLoading`. | eslint |

Deux correctifs sont **partiels** :

- **#50** : `ensureConfigured()` capture `const key = apiKey` (type `string`, plus de `apiKey!`) et le `?? 'failed'` du `Record` exhaustif est supprimé ; le renommage `isPurchasesConfigured()` → `hasApiKey()` n'a pas été fait (nommage, une vingtaine de sites, aucun gain fonctionnel).
- **#53** : `tsconfig.json` reprend l'`exclude` d'`expo/tsconfig.base` (+ `supabase`) et un `supabase/functions/tsconfig.json` (lib Deno) type désormais la fonction Edge ; l'étape `deno check` en CI reste à câbler (§ 9.4).

#### Fichiers touchés

| Fichier | Nature |
| --- | --- |
| `src/services/purchases/premiumStore.ts` | modifié (#2 + #41) |
| `src/services/purchases/revenuecat.common.ts` | modifié (#2) |
| `src/components/supabase/SessionProvider.tsx` | modifié (#2) |
| `src/services/purchases/usePremiumAccess.ts` | modifié (#41) |
| `src/services/sync/syncTrigger.tsx` | modifié (#41) |
| `src/components/adMob/AdMobInscriptionsBanner.native.tsx` | modifié (#41) |
| `src/components/adMob/AdMobMatchDetailBanner.native.tsx` | modifié (#41) |
| `src/screens/abonnement/index.tsx` | modifié (#41 + #47) |
| `src/services/purchases/usePremiumAccess.test.tsx` | modifié (#41, mock) |
| `src/services/purchases/premiumStore.test.ts` | modifié (#2, +3 tests) |
| `src/services/purchases/revenuecat.common.test.ts` | modifié (#2, +1 test) |
| `src/services/purchases/premiumStore.hooks.test.tsx` | **nouveau** (#41 puis #2, 2 tests) |
| `src/services/purchases/storeSubscriptions.ts` | **nouveau** (#47) |
| `src/services/purchases/storeSubscriptions.test.ts` | **nouveau** (#47, 7 tests) |

**2e passe — fichiers touchés**

| Fichier | Nature |
| --- | --- |
| `src/services/purchases/premiumStore.ts` | modifié (#3, #30, #57) |
| `src/services/purchases/revenuecat.common.ts` | modifié (#4, #14, #50) |
| `src/services/purchases/useWebPurchaseRedemption.ts` | modifié (#13, #14) |
| `src/services/purchases/redemptionUrl.ts` + `redemptionUrl.test.ts` | **nouveaux** (#58, 3 tests) |
| `src/services/purchases/sessionLink.ts` | modifié (#40) |
| `src/components/supabase/SessionProvider.tsx` | modifié (#3, #19) |
| `src/hooks/useGoBack.ts` + `useGoBack.test.ts` | **nouveaux** (#29, 2 tests) |
| `src/app/paywall.tsx`, `src/screens/paywall/index.tsx`, `index.native.tsx` | modifiés (#36, #49) |
| `src/screens/paywall/components/AchatIndisponible.tsx` | modifié (#15) |
| `src/screens/compte/index.tsx`, `components/BlockLogoutAlertDialog.tsx`, `components/AutoSyncToggle.tsx`, `hooks/useAutoSyncEnabled.ts` | modifiés (#16, #30, #35, #38, #52, #59) |
| `src/services/sync/syncTrigger.tsx`, `syncEngine.ts`, `autoSyncSetting.ts` (+ `.test.ts`) | modifiés (#6, #7, #31, #51, #52) |
| `src/screens/abonnement/index.tsx` | modifié (#33, #61) |
| `src/components/adMob/*.native.tsx`, `AdMobGenerationTournoiInterstitiel.tsx`, `src/screens/generation-matchs/index.tsx` | modifiés (#37) |
| `supabase/functions/revenuecat-webhook/index.ts` | modifié (#9, #10, #20–#23) |
| `supabase/functions/revenuecat-webhook/event.ts` + `event.test.ts` | **nouveaux** (#22, 33 tests) |
| `supabase/migrations/0006_revenuecat_event_outcome.sql` | **nouveau** (#10) |
| `supabase/config.jsonc`, `supabase/functions/tsconfig.json`, `tsconfig.json` | modifiés / **nouveau** (#53, #54) |
| `.gitignore`, `.env.example` | modifiés (#12) |

#### Commits

| # | Commit |
| --- | --- |
| #41 | `f8d2dfa8` Consolidate premium status into a single state hook |
| #47 | `ba83395e` Extract store subscription portal handling (+ `a36acff3` retrait des commentaires du module) |
| #2 | `37d54fdb` Éviter les états premium obsolètes lors du changement de compte |
| #3 | `050e85b4` Settle premium loading when the RevenueCat link fails |
| #4 | `9459e126` Reinstall the customer info listener after a failed init |
| #6 | `bbf9c3d0` Run login adoption regardless of the premium gate |
| #7 | `c9e85ed1` Stop the whole push when the server refuses on premium (42501) |
| #9 | `667e1e9a` Authenticate the RevenueCat webhook before parsing its body |
| #10 | `e4885350` Report the webhook RPC outcome as applied, stale or no_profile |
| #12 | `9a1811a5` Ignore server env files and document the webhook secrets |
| #13 | `7ee6ebf3` Retry a web redemption after a transient failure |
| #14 | `11288f06` Apply the redemption customer info without waiting for a refresh |
| #15 | `dcdbf87b` Add a back action to the unavailable purchase screen |
| #16 | `ea57e960` Offer the paywall instead of hiding the retry button for non-premium |
| #19 | `814916ca` Guard RevenueCat linking against stale sessions |
| #20 | `51cd71df` Compare the webhook secret in constant time |
| #21 | `0fb2e455` Ignore unusable webhook timestamps instead of throwing |
| #22 | `8bd409ac` Extract the webhook event mapping into a tested module |
| #23 | `429531f3` Pin supabase-js and serve with the native Deno server |
| #29 | `f196cd12` Fall back to home when the paywall cannot go back |
| #30 | `a013d9c1` Do not flash the auto-sync toggle before its setting loads |
| #31 | `1176395b` Catch and log sync cycle failures instead of leaking rejections |
| #33 | `8fec1182` Report an empty restore result and always clear the restoring state |
| #35 | `f1daf3ff` Expose the auto-sync row as a switch to assistive technologies |
| #36 | `55e71f5f` Drop the unreachable session loading branch on the paywall route |
| #37 | `714b7698` Skip the ad consent work for premium and unsubscribe ad listeners |
| #38 | `67254a59` Check the signed-in user before the premium guard on the account screen |
| #40 | `a4423180` Isolate session link listeners from each other |
| #49 | `3b990315` Move the purchases configuration guard into the paywall route |
| #50 | `b424067a` Type the purchases API key instead of asserting it *(partiel)* |
| #51 | `2be3d18e` Move the push helpers above the runPush doc block |
| #52 | `a6810301` Share the auto sync default and rename the gating helper |
| #53 | `efd03e65` Restore the base tsconfig excludes and type the edge function separately *(partiel)* |
| #54 | `38efcc19` Document that the Supabase config file is local only |
| #57 | `94736f40` Mark the premium refresh as fire-and-forget after a redemption |
| #58 | `bcafb61e` Strip only the redemption token from the return URL |
| #59 | `90cec276` Order service imports alphabetically on account screens |
| #60 | `3c890aec` Align safe area insets on the paywall route |
| #61 | `3b459891` Replace the hardcoded loading placeholder and hide the CTA while loading |

#### Re-mesure du 2026-12-13

| Commande | Résultat |
| --- | --- |
| `npx jest src/services/purchases src/services/sync src/hooks src/components/SyncRefreshButton.test.tsx` | 12 suites / **112 tests verts** (base : 10 suites / 99 tests) |
| `npx tsc --noEmit` | **61 erreurs** — identique à la base, aucune dans les fichiers touchés |
| `npx eslint` sur les fichiers de #2 | **0 problème** |
| `npx eslint` sur le périmètre #41/#47 | 2 erreurs seulement : les `react-hooks/set-state-in-effect` préexistantes des bannières AdMob |

#### Re-mesure de la 2e passe (2026-12-13)

| Commande | Résultat |
| --- | --- |
| `npx jest src/services/purchases src/services/sync src/hooks src/components/SyncRefreshButton.test.tsx supabase/functions` | 15 suites / **153 tests verts** (base : 10 suites / 99 tests ; +33 pour `event.test.ts`) |
| `npx jest` (suite complète) | 25 suites / **247 tests verts**, 0 échec |
| `npx tsc --noEmit` | **61 erreurs**, identique à la base — dont l'unique erreur du diff (`activeThumbColor`, #1 assumé) |
| `npx eslint` sur les fichiers touchés | **0 erreur** ; seuls des warnings `react-doctor/*` préexistants |
| `npx prettier --check` sur les fichiers touchés | conforme |
| `deno check supabase/functions/revenuecat-webhook/index.ts` | **non exécuté** : Deno n'est pas installé sur la machine de revue (§ 9.4) |

#### Écueils rencontrés (utiles pour la suite)

- `jest.spyOn(Linking, 'openURL')` combiné à `restoreAllMocks()` ne remet pas l'historique d'appels à zéro entre deux tests : le cas « pas d'ouverture sur web » voyait l'appel du test précédent. Correctif retenu : `jest.spyOn(...).mockReset()` dans le `beforeEach`.
- Un paramètre optionnel sur `openStoreSubscriptions` faisait échouer `tsc` (`TS2322`) dès que la fonction était passée à `onPress` : le handler reçoit l'événement de press, donc la signature doit rester `() => void`.
- **Tester une Edge Function** : importer `index.ts` depuis Jest est impossible (`Deno`, `deno.land`, `esm.sh`). La logique a donc été sortie dans `event.ts`, sans aucune dépendance Deno/réseau — c'est ce module que `event.test.ts` couvre (33 tests). Le transport HTTP reste non testé.
- **Fichiers hors périmètre eslint/prettier** : `supabase/**` est ignoré par eslint et exclu de `tsc` ; `npx prettier --write supabase/...` reste la seule vérification de style possible, d'où le passage systématique après chaque édition du webhook.
- **`sed 's/$/\r/'` sur un fichier déjà CRLF** fabrique des `\r\r\n` : ce dépôt est intégralement CRLF, donc toute retouche de masse passe par `perl -0777 -pi -e 's/\r\n/\n/g; s/\n/\r\n/g'` suivi d'un contrôle `crlf > 0, lf-only = 0`.
- **Mock de `jest.mock`** : la fabrique ne peut référencer que des variables préfixées `mock` (sinon « module factory is not allowed to reference out-of-scope variables ») — rencontré sur `revenuecat.common.test.ts`.

#### Non traité volontairement

Voir § 9.4 : #55 et #56 (bruit i18n, réécrit par Crowdin), le renommage `hasApiKey()` de #50, le `deno check` en CI de #53 et le déploiement de `0006`.

### 9.4 Non-traitements et reports du 2026-12-13

| # / sujet | Décision | Motif | Si le sujet revient |
| --- | --- | --- | --- |
| #55 (`…` → `...` dans 12 fichiers de langue + 4 lignes de code) | **Non reverté** | Les fichiers `src/assets/languages/*.json` sont générés depuis Crowdin (`crowdin.yml` a `fr.json` en `source`) : tout revert manuel serait écrasé à la prochaine synchronisation, et le bruit est déjà committé sur la branche. | Faire porter le revert par Crowdin, ou un commit dédié « revert bruit i18n » si le diff doit être nettoyé avant merge. |
| #56 (saut de ligne final des 12 fichiers de langue) | **Non corrigé** | Même raison que #55 : ces fichiers seront réécrits par Crowdin. Aucun impact runtime (`JSON.parse` tolère l'absence de `\n` final). | Ajouter `insert_final_newline = true` dans `.editorconfig` pour les futurs fichiers générés. |
| #50 — renommage `isPurchasesConfigured()` → `hasApiKey()` | **Non fait** | Le nom actuel est compris de tous les appelants ; renommer une vingtaine de sites pour une nuance de vocabulaire n'apporte pas de correctif. Les deux défauts factuels (assertion `!` et `?? 'failed'` mort) sont corrigés. | Renommer lors d'une passe de nommage du service `purchases`. |
| #53 — `deno check` / `deno lint` en CI | **Reporté** | Deno n'est pas installé sur la machine de revue : ajouter un job non vérifiable localement a été écarté. La configuration est prête (`supabase/functions/tsconfig.json`). | Job GitHub Actions : `denoland/setup-deno@v2` (`deno-version: v2.x`) puis `deno check supabase/functions/revenuecat-webhook/index.ts`. |
| #10 — `0006_revenuecat_event_outcome.sql` | **Écrite, non déployée** | Une migration touche la base de production : elle attend une décision explicite. Le webhook déployé reste compatible (`applied: data === true` côté ancien code) tant que la migration n'est pas poussée. | `supabase db push` (ou coller le SQL dans l'éditeur) **puis** redéployer la fonction. |
| Points structurants #5, #8, #17, #24–#28, #32, #34, #39, #42–#44 | **À arbitrer** | Ce sont des choix de conception (état premium `unknown`, règle de gating unique, refonte des migrations SQL, `Item` avec slot droit) qui dépassent une correction de revue. | § 8 liste les questions à trancher, avec la proposition technique de chaque point. |
