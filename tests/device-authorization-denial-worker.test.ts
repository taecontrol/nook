import { beforeEach, expect, it } from 'vitest';
import {
  createAuthorization,
  jsonRequest,
  ownerRuntime,
} from './support/authorizations.ts';
import { runtime, type TestRuntime } from './support/runtime.ts';

let app: TestRuntime;
beforeEach(async () => {
  app = await ownerRuntime(await runtime());
  return () => app.close();
});

it('denial returns no content and preserves every request column except its status', async () => {
  const pending = await createAuthorization(app);
  const db = await app.mf.getD1Database('DB');
  const before = await db.prepare('SELECT * FROM authorizations').first();
  expect(before).toMatchObject({
    status: 'pending',
    machine_name: null,
    grant_json: '"all"',
    access_expires_at: null,
  });
  const response = await jsonRequest(
    app,
    `/api/authorizations/${pending.userCode}/deny`,
  );
  expect(response.status).toBe(204);
  expect(await response.text()).toBe('');
  expect(await db.prepare('SELECT * FROM authorizations').first()).toEqual({
    ...before,
    status: 'denied',
  });
  expect(
    await db.prepare('SELECT count(*) AS count FROM machine_tokens').first(),
  ).toEqual({ count: 0 });
});

it.each([
  {
    state: 'missing',
    change: 'DELETE FROM authorizations',
    status: 404,
    tag: 'NoMatchingRequest',
  },
  {
    state: 'expired',
    change: 'UPDATE authorizations SET expires_at=0',
    status: 410,
    tag: 'Expired',
  },
  {
    state: 'approved',
    change: "UPDATE authorizations SET status='approved'",
    status: 409,
    tag: 'AlreadyHandled',
  },
  {
    state: 'denied',
    change: "UPDATE authorizations SET status='denied'",
    status: 409,
    tag: 'AlreadyHandled',
  },
])(
  'a request that is $state returns $status when denied without changing a row',
  async ({ change, status, tag }) => {
    const pending = await createAuthorization(app);
    const db = await app.mf.getD1Database('DB');
    await db.prepare(change).run();
    const before = (await db.prepare('SELECT * FROM authorizations').all())
      .results;
    const response = await jsonRequest(
      app,
      `/api/authorizations/${pending.userCode}/deny`,
    );
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ _tag: tag });
    expect(
      (await db.prepare('SELECT * FROM authorizations').all()).results,
    ).toEqual(before);
  },
);

it('denial reports an unavailable write when D1 leaves the request pending', async () => {
  const pending = await createAuthorization(app);
  const db = await app.mf.getD1Database('DB');
  const before = await db.prepare('SELECT * FROM authorizations').first();
  await db
    .prepare(
      "CREATE TRIGGER ignore_denial BEFORE UPDATE ON authorizations WHEN NEW.status='denied' BEGIN SELECT RAISE(IGNORE); END",
    )
    .run();
  const response = await jsonRequest(
    app,
    `/api/authorizations/${pending.userCode}/deny`,
  );
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ _tag: 'ServiceUnavailable' });
  expect(await db.prepare('SELECT * FROM authorizations').first()).toEqual(
    before,
  );
});
