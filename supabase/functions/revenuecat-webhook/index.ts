// Edge Function Supabase : webhook RevenueCat.
// Déploiement : supabase functions deploy revenuecat-webhook
//
// Secret : REVENUECAT_WEBHOOK_SECRET (supabase secrets set) doit être reporté
// dans RevenueCat comme header `Authorization: Bearer <valeur>`. Sans secret,
// seuls les events TEST (sans écriture) sont acceptés, tout le reste est refusé.
//
// Invariant amont (docs/plan-revenuecat.md § 0) : les achats sont toujours faits
// par un compte connecté, donc app_user_id = profiles.id = auth.users.id.
//
// L'interprétation des events vit dans `event.ts` (pure, testée en Jest) ; ce
// fichier ne garde que le transport HTTP et l'écriture en base.

// Version épinglée : le tag flottant `@2` résolvait la dernière 2.x à chaque
// déploiement, donc deux déploiements du même commit pouvaient embarquer du code
// différent.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';

import {
  analyseEvent,
  isIgnored,
  timingSafeEqual,
  type RevenueCatEvent,
} from './event.ts';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Taille maximale acceptée pour un payload RevenueCat (garde-fou).
 *
 * Vérifiée deux fois : sur `content-length` (rejet rapide, avant toute lecture)
 * puis sur les octets réellement lus, car un corps `Transfer-Encoding: chunked`
 * n'a pas de `content-length` — la pré-garde seule serait contournable.
 */
const MAX_BODY_BYTES = 64_000;

/** Corps accepté : payload v2 (`{ event }`) ou v1 (l'event à la racine). */
type WebhookBody = RevenueCatEvent & { event?: RevenueCatEvent };

export async function handle(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return json({ error: 'method not allowed' }, 405);
  }

  // Authentification AVANT de parser le corps : la fonction est publiquement
  // joignable (`verify_jwt = false`), inutile de lui faire allouer un payload
  // anonyme.
  const secret = Deno.env.get('REVENUECAT_WEBHOOK_SECRET');
  const contentLength = Number(req.headers.get('content-length') ?? '0');
  if (contentLength > MAX_BODY_BYTES) {
    return json({ error: 'payload too large' }, 413);
  }
  const expectedAuth = `Bearer ${secret ?? ''}`;
  if (
    secret &&
    !timingSafeEqual(req.headers.get('authorization') ?? '', expectedAuth)
  ) {
    return json({ error: 'unauthorized' }, 401);
  }

  // La pré-garde `content-length` ci-dessus ne borne que ce que le client
  // annonce. On borne donc la lecture réelle, puis on parse depuis ce buffer :
  // le corps n'est lu qu'une fois.
  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.byteLength > MAX_BODY_BYTES) {
    return json({ error: 'payload too large' }, 413);
  }

  let body: WebhookBody;
  try {
    body = JSON.parse(new TextDecoder().decode(buf)) as WebhookBody;
  } catch {
    return json({ error: 'invalid json' }, 400);
  }

  // Payload v2 : { event }, payload v1 : l'event lui-même.
  const event = body?.event ?? body;
  const type: string | undefined = event?.type;
  const appUserId: string | undefined = event?.app_user_id;

  // L'event TEST du dashboard reste accepté sans secret (aucune écriture) pour
  // pouvoir valider la connectivité.
  if (!secret) {
    if (type === 'TEST') {
      console.warn(
        '[revenuecat-webhook] REVENUECAT_WEBHOOK_SECRET absent ou vide : event de test accepté',
      );
      return json({
        received: true,
        type,
        skipped: 'test event',
        secretConfigured: false,
      });
    }
    console.error('[revenuecat-webhook] REVENUECAT_WEBHOOK_SECRET manquant');
    return json({ error: 'webhook secret not configured' }, 500);
  }

  // Payload authentifié mais inexploitable : répondre 200 le ferait perdre,
  // RevenueCat ne rejouant pas un 2xx. Le 400 est assumé — un retry vaut mieux
  // qu'un octroi perdu ; l'event TEST explicite, lui, sort plus haut.
  if (!type || !appUserId) {
    return json({ error: 'missing fields' }, 400);
  }

  // Filet de sécurité, pas un cas nominal : events de test, événement émis avant
  // le logIn, achat hors de l'app. Aucun profil ne peut correspondre, on les
  // ignore (200, sans retry) plutôt que de caster un uuid invalide en boucle.
  if (!UUID_RE.test(appUserId)) {
    return json({ received: true, type, skipped: 'non-uuid app_user_id' });
  }

  const analysis = analyseEvent(event);
  if (isIgnored(analysis)) {
    return json({
      received: true,
      type,
      skipped: analysis.skipped,
      // Diagnostic du bouton « Send test event » : confirme que le secret est
      // vu. `!!secret` serait toujours vrai ici, le cas sans secret sortant plus
      // haut ; on n'annonce donc le diagnostic que là où il renseigne.
      ...(type === 'TEST' ? { secretConfigured: true } : {}),
    });
  }

  const { isPremium, expiresAt, eventAt } = analysis;

  // La RPC ignore un event plus ancien que le dernier appliqué (rejeu, désordre).
  const { data, error } = await supabase.rpc('apply_revenuecat_event', {
    p_app_user_id: appUserId,
    p_is_premium: isPremium ?? null,
    p_set_expires: expiresAt !== undefined,
    p_expires_at: expiresAt ?? null,
    p_event_at: eventAt,
  });

  if (error) {
    console.error('[revenuecat-webhook] update error', error);
    return json({ error: error.message }, 500);
  }

  // `no_profile` n'est pas un cas nominal (le profil est créé à l'inscription) :
  // répondre 200 ferait perdre l'octroi, RevenueCat ne rejouant pas l'événement
  // avant le prochain RENEWAL. Un 5xx déclenche ses tentatives.
  if (data === 'no_profile') {
    console.error('[revenuecat-webhook] profil inconnu', appUserId);
    return json({ received: true, type, outcome: data }, 500);
  }

  return json({
    received: true,
    type,
    isPremium: isPremium ?? null,
    outcome: data,
    applied: data === 'applied',
  });
}

// `Deno.serve` est le serveur HTTP natif du runtime : plus besoin d'importer
// `std/http`, dont le millésime 2023 n'était gardé que pour `serve`.
Deno.serve(handle);
