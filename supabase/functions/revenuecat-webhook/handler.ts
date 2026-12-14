// Transport HTTP du webhook RevenueCat.
//
// Aucun effet de bord à l'import : `index.ts` est le seul à démarrer le serveur
// et à lire l'environnement. Ce module reçoit ses dépendances, ce qui permet de
// le charger et de le tester (Deno.test) sans runtime Edge ni réseau.

import {
  analyseEvent,
  isIgnored,
  timingSafeEqual,
  type RevenueCatEvent,
} from './event.ts';

/** Paramètres de la RPC `apply_revenuecat_event`. */
export type ApplyEventParams = {
  p_app_user_id: string;
  p_is_premium: boolean | null;
  p_set_expires: boolean;
  p_expires_at: string | null;
  p_event_at: string | null;
};

/** Réponse exploitable de la RPC (`data` = applied / stale / no_profile). */
export type ApplyEventResult = {
  data: string | null;
  error: { message: string } | null;
};

export interface WebhookDeps {
  /** Secret attendu ; `undefined` = non configuré, donc tout est refusé. */
  getSecret: () => string | undefined;
  /** Appel de la RPC d'écriture. */
  applyEvent: (params: ApplyEventParams) => Promise<ApplyEventResult>;
  /** Vrai si le profil est marqué compte de test (`profiles.is_tester`). */
  isTester: (appUserId: string) => Promise<boolean>;
}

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
 * puis pendant la lecture du flux, car un corps `Transfer-Encoding: chunked`
 * n'a pas de `content-length` — la pré-garde seule serait contournable.
 */
export const MAX_BODY_BYTES = 64_000;

/**
 * Lit le corps en flux et s'arrête dès que la limite est franchie.
 *
 * `req.arrayBuffer()` allouait l'intégralité du corps avant le contrôle de
 * taille : une requête chunked sans `content-length` faisait donc allouer une
 * mémoire non bornée. Ici, le flux est annulé dès le dépassement. `null`
 * signifie « corps trop volumineux ».
 */
export async function readBoundedBody(
  req: Request,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const body = req.body;
  if (!body) {
    return new Uint8Array(0);
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        // Annule le flux : inutile de lire la suite d'un corps qu'on refuse.
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const buf = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buf.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return buf;
}

/** Corps accepté : payload v2 (`{ event }`) ou v1 (l'event à la racine). */
type WebhookBody = RevenueCatEvent & { event?: RevenueCatEvent };

/**
 * Construit le handler HTTP du webhook pour des dépendances données.
 *
 * L'authentification passe avant la lecture du corps : la fonction est
 * publiquement joignable (`verify_jwt = false`), inutile de lui faire allouer
 * un payload anonyme.
 */
export function createHandler(
  deps: WebhookDeps,
): (req: Request) => Promise<Response> {
  return async function handle(req: Request): Promise<Response> {
    if (req.method !== 'POST') {
      return json({ error: 'method not allowed' }, 405);
    }

    // Un secret absent et un secret erroné donnent la même réponse :
    // distinguer les deux laissait un appelant anonyme déduire la
    // configuration.
    const secret = deps.getSecret();
    const contentLength = Number(req.headers.get('content-length') ?? '0');
    if (contentLength > MAX_BODY_BYTES) {
      return json({ error: 'payload too large' }, 413);
    }
    if (
      !secret ||
      !timingSafeEqual(
        req.headers.get('authorization') ?? '',
        `Bearer ${secret}`,
      )
    ) {
      return json({ error: 'unauthorized' }, 401);
    }

    const buf = await readBoundedBody(req, MAX_BODY_BYTES);
    if (!buf) {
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

    // Payload authentifié mais inexploitable : répondre 200 le ferait perdre,
    // RevenueCat ne rejouant pas un 2xx. Le 400 est assumé — un retry vaut
    // mieux qu'un octroi perdu.
    if (!type || !appUserId) {
      return json({ error: 'missing fields' }, 400);
    }

    // Filet de sécurité, pas un cas nominal : events de test, événement émis
    // avant le logIn, achat hors de l'app. Aucun profil ne peut correspondre,
    // on les ignore (200, sans retry) plutôt que de caster un uuid invalide en
    // boucle.
    if (!UUID_RE.test(appUserId)) {
      return json({ received: true, type, skipped: 'non-uuid app_user_id' });
    }

    // Un événement SANDBOX n'est appliqué qu'aux comptes de test explicitement
    // marqués : un statut de recette ne doit pas ouvrir le premium réel. Une
    // lecture en échec reste fail-closed (sandbox refusé).
    let allowSandbox = false;
    if (event.environment === 'SANDBOX') {
      try {
        allowSandbox = await deps.isTester(appUserId);
      } catch (err) {
        console.error('[revenuecat-webhook] is_tester illisible', err);
      }
    }

    const analysis = analyseEvent(event, { allowSandbox });
    if (isIgnored(analysis)) {
      // Un event TEST authentifié arrive ici (type inconnu) : le 200 suffit à
      // confirmer au dashboard que le secret est bien celui configuré.
      return json({ received: true, type, skipped: analysis.skipped });
    }

    const { isPremium, expiresAt, eventAt } = analysis;

    // La RPC ignore un event plus ancien que le dernier appliqué (rejeu,
    // désordre).
    const { data, error } = await deps.applyEvent({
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

    // `no_profile` n'est pas un cas nominal (le profil est créé à
    // l'inscription) : répondre 200 ferait perdre l'octroi, RevenueCat ne
    // rejouant pas l'événement avant le prochain RENEWAL. Un 5xx déclenche ses
    // tentatives.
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
  };
}
