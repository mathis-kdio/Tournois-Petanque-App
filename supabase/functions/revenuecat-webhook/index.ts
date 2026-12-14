// Edge Function Supabase : webhook RevenueCat.
// Déploiement : supabase functions deploy revenuecat-webhook
//
// Secret : REVENUECAT_WEBHOOK_SECRET (supabase secrets set) doit être reporté
// dans RevenueCat comme header `Authorization: Bearer <valeur>`. Sans secret,
// plus rien n'est accepté : la fonction répond 401 comme à un secret erroné,
// sans révéler lequel des deux cas s'applique.
//
// Invariant amont (docs/plan-revenuecat.md § 0) : les achats sont toujours faits
// par un compte connecté, donc app_user_id = profiles.id = auth.users.id.
//
// Ce fichier ne garde que le câblage du runtime (env, client Supabase,
// serveur) : l'interprétation vit dans `event.ts` et le transport testable dans
// `handler.ts`.

// Version épinglée : le tag flottant `@2` résolvait la dernière 2.x à chaque
// déploiement, donc deux déploiements du même commit pouvaient embarquer du code
// différent.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';

import { createHandler } from './handler.ts';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

const handle = createHandler({
  getSecret: () => Deno.env.get('REVENUECAT_WEBHOOK_SECRET'),
  applyEvent: async (params) => {
    const { data, error } = await supabase.rpc(
      'apply_revenuecat_event',
      params,
    );
    return {
      data: (data as string | null) ?? null,
      error: error ? { message: error.message } : null,
    };
  },
  // Seul un compte explicitement marqué en base peut recevoir un statut
  // sandbox (migration 0007) ; la colonne est protégée par le trigger.
  isTester: async (appUserId) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('is_tester')
      .eq('id', appUserId)
      .maybeSingle();
    if (error) {
      throw error;
    }
    return data?.is_tester === true;
  },
});

// `Deno.serve` est le serveur HTTP natif du runtime : plus besoin d'importer
// `std/http`, dont le millésime 2023 n'était gardé que pour `serve`.
Deno.serve(handle);
