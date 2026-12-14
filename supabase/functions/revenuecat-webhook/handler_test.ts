// Tests Deno du transport du webhook.
//
// Nom en `_test.ts` pour que `deno test` ne ramasse pas `event.test.ts`, qui
// est un test Jest (globals describe/it/expect) exécuté par la CI Node.

import {
  createHandler,
  MAX_BODY_BYTES,
  type ApplyEventParams,
  type WebhookDeps,
} from './handler.ts';

const SECRET = 'secret-de-test';
const AUTH = { authorization: `Bearer ${SECRET}` };

function assert(condition: unknown, message = 'assertion échouée'): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEquals<T>(actual: T, expected: T): void {
  const left = JSON.stringify(actual);
  const right = JSON.stringify(expected);
  assert(left === right, `attendu ${right}, reçu ${left}`);
}

function makeHandler(overrides: Partial<WebhookDeps> = {}) {
  const calls: ApplyEventParams[] = [];
  const handle = createHandler({
    getSecret: () => SECRET,
    applyEvent: (params) => {
      calls.push(params);
      return Promise.resolve({ data: 'applied', error: null });
    },
    isTester: () => Promise.resolve(false),
    ...overrides,
  });
  return { handle, calls };
}

function post(body: BodyInit, headers: Record<string, string> = AUTH) {
  return new Request('https://example.test/revenuecat-webhook', {
    method: 'POST',
    headers,
    body,
  });
}

const RENEWAL = JSON.stringify({
  event: {
    type: 'RENEWAL',
    app_user_id: '11111111-1111-1111-1111-111111111111',
    entitlement_ids: ['premium'],
    event_timestamp_ms: 1767225600000,
  },
});

Deno.test('refuse les méthodes autres que POST', async () => {
  const { handle } = makeHandler();
  const res = await handle(
    new Request('https://example.test/revenuecat-webhook'),
  );
  assertEquals(res.status, 405);
});

Deno.test('refuse une requête sans Authorization', async () => {
  const { handle, calls } = makeHandler();
  const res = await handle(post(RENEWAL, {}));
  assertEquals(res.status, 401);
  assertEquals(calls.length, 0);
});

Deno.test('répond 401 quand le secret n est pas configuré', async () => {
  const { handle } = makeHandler({ getSecret: () => undefined });
  const res = await handle(post(RENEWAL, { authorization: 'Bearer ' }));
  assertEquals(res.status, 401);
});

Deno.test('refuse un Authorization erroné', async () => {
  const { handle } = makeHandler();
  const res = await handle(post(RENEWAL, { authorization: 'Bearer autre' }));
  assertEquals(res.status, 401);
});

Deno.test('rejette un corps qui dépasse la limite annoncée', async () => {
  const { handle } = makeHandler();
  const res = await handle(
    post(RENEWAL, { ...AUTH, 'content-length': String(MAX_BODY_BYTES + 1) }),
  );
  assertEquals(res.status, 413);
});

Deno.test('rejette un corps chunked qui dépasse la limite lue', async () => {
  const { handle, calls } = makeHandler();
  const chunk = new Uint8Array(40_000).fill(65);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(chunk);
      controller.enqueue(chunk);
      controller.close();
    },
  });
  const res = await handle(
    new Request('https://example.test/revenuecat-webhook', {
      method: 'POST',
      headers: AUTH,
      body,
      duplex: 'half',
    } as RequestInit),
  );
  assertEquals(res.status, 413);
  assertEquals(calls.length, 0);
});

Deno.test('rejette un JSON invalide', async () => {
  const { handle } = makeHandler();
  const res = await handle(post('{ pas du json'));
  assertEquals(res.status, 400);
});

Deno.test('rejette un payload sans type ni app_user_id', async () => {
  const { handle } = makeHandler();
  const res = await handle(post(JSON.stringify({ event: {} })));
  assertEquals(res.status, 400);
});

Deno.test('ignore un app_user_id qui n est pas un uuid', async () => {
  const { handle, calls } = makeHandler();
  const res = await handle(
    post(JSON.stringify({ type: 'RENEWAL', app_user_id: 'anonyme' })),
  );
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.skipped, 'non-uuid app_user_id');
  assertEquals(calls.length, 0);
});

Deno.test('ignore un event TEST authentifié', async () => {
  const { handle, calls } = makeHandler();
  const res = await handle(
    post(JSON.stringify({ type: 'TEST', app_user_id: 'anonyme' })),
  );
  assertEquals(res.status, 200);
  assertEquals(calls.length, 0);
});

Deno.test('transmet le mapping de l event à la RPC', async () => {
  const { handle, calls } = makeHandler();
  const res = await handle(post(RENEWAL));
  assertEquals(res.status, 200);
  assertEquals(calls, [
    {
      p_app_user_id: '11111111-1111-1111-1111-111111111111',
      p_is_premium: true,
      p_set_expires: false,
      p_expires_at: null,
      p_event_at: '2026-01-01T00:00:00.000Z',
    },
  ]);
  const body = await res.json();
  assertEquals(body.applied, true);
});

Deno.test('un entitlement sans is_active accorde le premium', async () => {
  const { handle, calls } = makeHandler();
  const res = await handle(
    post(
      JSON.stringify({
        event: {
          type: 'RENEWAL',
          app_user_id: '11111111-1111-1111-1111-111111111111',
          entitlement_ids: ['premium'],
          entitlements: {
            premium: { expires_date: '2026-02-01T00:00:00Z' },
          },
        },
      }),
    ),
  );
  assertEquals(res.status, 200);
  assertEquals(calls[0].p_is_premium, true);
  assertEquals(calls[0].p_set_expires, true);
});

Deno.test('répond 500 quand la RPC échoue', async () => {
  const { handle } = makeHandler({
    applyEvent: () =>
      Promise.resolve({ data: null, error: { message: 'boom' } }),
  });
  const res = await handle(post(RENEWAL));
  assertEquals(res.status, 500);
});

Deno.test('répond 500 quand le profil est introuvable', async () => {
  const { handle } = makeHandler({
    applyEvent: () => Promise.resolve({ data: 'no_profile', error: null }),
  });
  const res = await handle(post(RENEWAL));
  assertEquals(res.status, 500);
});

Deno.test('répond 200 avec applied true pour un event appliqué', async () => {
  const { handle } = makeHandler();
  const res = await handle(post(RENEWAL));
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.outcome, 'applied');
  assertEquals(body.applied, true);
});

const SANDBOX_RENEWAL = JSON.stringify({
  event: {
    type: 'RENEWAL',
    app_user_id: '11111111-1111-1111-1111-111111111111',
    entitlement_ids: ['premium'],
    environment: 'SANDBOX',
  },
});

Deno.test('ignore un SANDBOX pour un compte non testeur', async () => {
  const { handle, calls } = makeHandler();
  const res = await handle(post(SANDBOX_RENEWAL));
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.skipped, 'environment SANDBOX');
  assertEquals(calls.length, 0);
});

Deno.test('applique un SANDBOX pour un compte testeur', async () => {
  const { handle, calls } = makeHandler({
    isTester: () => Promise.resolve(true),
  });
  const res = await handle(post(SANDBOX_RENEWAL));
  assertEquals(res.status, 200);
  assertEquals(calls.length, 1);
});

Deno.test('refuse SANDBOX si la lecture is_tester échoue', async () => {
  const { handle, calls } = makeHandler({
    isTester: () => Promise.reject(new Error('db down')),
  });
  const res = await handle(post(SANDBOX_RENEWAL));
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.skipped, 'environment SANDBOX');
  assertEquals(calls.length, 0);
});
