import { D1Client } from '@effect/sql-d1';
import {
  type AccessLifetime,
  AlreadyHandled,
  accessLifetimeMs,
  authorizationPath,
  authorizationRequestLifetimeMs,
  BucketGrant,
  Expired,
  formatUserCode,
  GrantBucketNotFound,
  grantBucketNotFoundMessage,
  InvalidBucketGrant,
  InvalidMachineName,
  MachineAccessChanged,
  MachineUnauthorized,
  machineNameError,
  NoMatchingRequest,
  normalizeGrant,
  normalizeUserCode,
  PendingLimit,
  PollDenied,
  PollExpired,
  PollInvalid,
  PollPending,
  userCodeLength,
  WholeInstallationGrant,
} from '@nook/contract';
import { Effect, Schema } from 'effect';
import { HttpApiError } from 'effect/http-api';
import { SqlSchema } from 'effect/sql';
import { encodeBase64UrlBytes } from './base64url.ts';
import { sha256 } from './digest.ts';
import { unavailable } from './http-errors.ts';

const RequestRow = Schema.Struct({
  device_hash: Schema.String,
  user_code: Schema.String,
  suggested_name: Schema.String,
  client: Schema.String,
  machine_name: Schema.NullOr(Schema.String),
  grant_json: Schema.String,
  status: Schema.Literals(['pending', 'approved', 'denied']),
  requested_at: Schema.Number,
  expires_at: Schema.Number,
  access_expires_at: Schema.NullOr(Schema.Number),
});
type RequestRow = typeof RequestRow.Type;
const TokenRow = Schema.Struct({
  id: Schema.String,
  token_hash: Schema.String,
  access_expires_at: Schema.NullOr(Schema.Number),
  machine_name: Schema.String,
  grant_json: Schema.String,
});
const MachineRow = Schema.Struct({
  id: Schema.String,
  machine_name: Schema.String,
  grant_json: Schema.fromJsonString(BucketGrant),
  created_at: Schema.Number,
  last_used_at: Schema.NullOr(Schema.Number),
  access_expires_at: Schema.NullOr(Schema.Number),
});
const AccessRow = Schema.Struct({
  ...MachineRow.fields,
  selected_exist: Schema.Number,
});
function isoOrNull(value: number | null) {
  return value === null ? null : new Date(value).toISOString();
}
function machine(row: typeof MachineRow.Type) {
  return {
    id: row.id,
    name: row.machine_name,
    grant: row.grant_json,
    approvedAt: new Date(row.created_at).toISOString(),
    expiresAt: isoOrNull(row.access_expires_at),
    lastUsedAt: isoOrNull(row.last_used_at),
  };
}
function decodeGrant(value: unknown) {
  return Schema.decodeUnknownEffect(BucketGrant)(value).pipe(
    Effect.mapError(
      () =>
        new InvalidBucketGrant({
          message: 'Choose at least one existing bucket, or All buckets.',
        }),
    ),
  );
}
function selectedBucketsExist(sql: D1Client.D1Client, json: string) {
  return sql`(${json}='"all"' OR NOT EXISTS (SELECT 1 FROM json_each(${json}) root WHERE NOT EXISTS (SELECT 1 FROM buckets WHERE path=root.value)))`;
}
function savedGrant(
  updated: readonly unknown[],
  remaining: readonly unknown[],
) {
  return Effect.gen(function* () {
    if (updated.length) {
      const row = yield* Schema.decodeUnknownEffect(MachineRow)(
        updated[0],
      ).pipe(unavailable);
      return machine(row);
    }
    if (!remaining.length)
      return yield* Effect.fail(new HttpApiError.NotFound());
    const current = yield* Schema.decodeUnknownEffect(AccessRow)(
      remaining[0],
    ).pipe(unavailable);
    if (!current.selected_exist)
      return yield* Effect.fail(
        new GrantBucketNotFound({
          message: grantBucketNotFoundMessage,
        }),
      );
    return yield* Effect.fail(
      new MachineAccessChanged({ current: current.grant_json }),
    );
  });
}
function randomCode() {
  return encodeBase64UrlBytes(crypto.getRandomValues(new Uint8Array(32)));
}
function userCode() {
  const alphabet = 'BCDFGHJKLMNPQRSTVWXZ';
  const unbiasedByteLimit = 256 - (256 % alphabet.length);
  let result = '';
  while (result.length < userCodeLength) {
    for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
      if (byte < unbiasedByteLimit && result.length < userCodeLength)
        result += alphabet[byte % alphabet.length];
    }
  }
  return formatUserCode(result);
}
function requirePending(
  row: RequestRow | undefined,
): Effect.Effect<RequestRow, NoMatchingRequest | Expired | AlreadyHandled> {
  if (!row) return Effect.fail(new NoMatchingRequest());
  if (row.expires_at <= Date.now()) return Effect.fail(new Expired());
  if (row.status !== 'pending') return Effect.fail(new AlreadyHandled());
  return Effect.succeed(row);
}
function pollState(
  row: RequestRow | undefined,
): Effect.Effect<void, PollInvalid | PollExpired | PollPending | PollDenied> {
  if (!row) return Effect.fail(new PollInvalid());
  if (row.expires_at <= Date.now()) return Effect.fail(new PollExpired());
  if (row.status === 'pending') return Effect.fail(new PollPending());
  if (row.status === 'denied') return Effect.fail(new PollDenied());
  return Effect.void;
}
function identity(row: typeof TokenRow.Type) {
  return Schema.decodeUnknownEffect(Schema.fromJsonString(BucketGrant))(
    row.grant_json,
  ).pipe(
    unavailable,
    Effect.map((grant) => ({
      machine: row.machine_name,
      grant,
      expiresAt: isoOrNull(row.access_expires_at),
    })),
  );
}
export const machineOperations = Effect.gen(function* () {
  const sql = yield* D1Client.D1Client;
  const tokenColumns = sql.csv(
    Object.keys(TokenRow.fields).map((column) => sql`${sql(column)}`),
  );
  const machineColumns = sql.csv(
    Object.keys(MachineRow.fields).map((column) => sql`${sql(column)}`),
  );
  const findCode = SqlSchema.findAll({
    Request: Schema.String,
    Result: RequestRow,
    execute: (code) =>
      sql`SELECT * FROM authorizations WHERE user_code=${formatUserCode(normalizeUserCode(code))}`,
  });
  const findDevice = SqlSchema.findAll({
    Request: Schema.String,
    Result: RequestRow,
    execute: (hash) =>
      sql`SELECT * FROM authorizations WHERE device_hash=${hash}`,
  });
  const authenticateToken = SqlSchema.findAll({
    Request: Schema.String,
    Result: TokenRow,
    execute: (hash) =>
      sql`UPDATE machine_tokens SET last_used_at=unixepoch('subsec')*1000 WHERE token_hash=${hash} RETURNING ${tokenColumns}`,
  });
  const refusedExpiry = SqlSchema.findAll({
    Request: Schema.String,
    Result: Schema.Struct({ access_expires_at: Schema.Number }),
    execute: (hash) =>
      sql`SELECT access_expires_at FROM machine_tokens WHERE token_hash=${hash} AND access_expires_at IS NOT NULL`,
  });
  const listRows = SqlSchema.findAll({
    Request: Schema.Void,
    Result: MachineRow,
    execute: () =>
      sql`SELECT ${machineColumns} FROM machine_tokens ORDER BY created_at, id`,
  });
  const lookup = (code: string) =>
    findCode(code).pipe(
      unavailable,
      Effect.flatMap((rows) => requirePending(rows[0])),
    );
  const authenticated = (authorization: string) =>
    Effect.gen(function* () {
      const token = /^Bearer (nook_[A-Za-z0-9_-]{43})$/.exec(
        authorization,
      )?.[1];
      if (!token) return yield* Effect.fail(new MachineUnauthorized({}));
      const hash = yield* Effect.promise(() => sha256(token));
      const [row] = yield* authenticateToken(hash).pipe(unavailable);
      if (!row) {
        const [expired] = yield* refusedExpiry(hash).pipe(unavailable);
        return yield* Effect.fail(
          new MachineUnauthorized(
            expired
              ? { expiredAt: new Date(expired.access_expires_at).toISOString() }
              : {},
          ),
        );
      }
      return row;
    });
  const authenticate = (authorization: string) =>
    authenticated(authorization).pipe(
      Effect.flatMap((row) =>
        identity(row).pipe(
          Effect.map((result) => ({
            ...result,
            id: row.id,
            grantJson: row.grant_json,
          })),
        ),
      ),
    );
  const approveRequest = (
    code: string,
    name: string,
    grant: BucketGrant,
    lifetime?: AccessLifetime,
  ) =>
    Effect.gen(function* () {
      const row = yield* lookup(code);
      const grantJson = JSON.stringify(normalizeGrant(grant));
      const chosenJson = JSON.stringify(grant);
      const duration = accessLifetimeMs[lifetime ?? 'never'];
      const [updated, remaining] = yield* sql
        .batch([
          sql`UPDATE authorizations SET status='approved', machine_name=${name}, grant_json=${grantJson}, access_expires_at=CASE WHEN ${duration} IS NULL THEN NULL ELSE CAST(unixepoch('subsec')*1000 AS INTEGER)+${duration} END WHERE device_hash=${row.device_hash} AND status='pending' AND expires_at>unixepoch('subsec')*1000 AND ${selectedBucketsExist(sql, chosenJson)} RETURNING device_hash`,
          sql<RequestRow>`SELECT * FROM authorizations WHERE device_hash=${row.device_hash}`,
        ])
        .pipe(unavailable);
      if (!updated.length) {
        yield* requirePending(remaining[0]);
        return yield* Effect.fail(
          new GrantBucketNotFound({
            message: grantBucketNotFoundMessage,
          }),
        );
      }
    });
  return {
    create: (origin: string, suggestedName: string, client: string) =>
      Effect.gen(function* () {
        const now = Date.now();
        const deviceCode = randomCode();
        const hash = yield* Effect.promise(() => sha256(deviceCode));
        const code = userCode();
        const [, inserted] = yield* sql
          .batch([
            sql`DELETE FROM authorizations WHERE expires_at<=unixepoch('subsec')*1000`,
            sql`INSERT INTO authorizations(device_hash, user_code, suggested_name, client, requested_at, expires_at) SELECT ${hash}, ${code}, ${suggestedName}, ${client}, ${now}, ${now + authorizationRequestLifetimeMs} WHERE (SELECT count(*) FROM authorizations WHERE status='pending' AND expires_at>unixepoch('subsec')*1000)<20 RETURNING user_code`,
          ])
          .pipe(unavailable);
        if (!inserted.length) return yield* Effect.fail(new PendingLimit());
        return {
          deviceCode,
          userCode: code,
          verificationUrl: `${origin}${authorizationPath}`,
          expiresIn: authorizationRequestLifetimeMs / 1000,
          interval: 2,
        };
      }),
    lookup: (code: string) =>
      lookup(code).pipe(
        Effect.map((row) => ({
          suggestedName: row.suggested_name,
          client: row.client,
          requestedAt: new Date(row.requested_at).toISOString(),
          expiresAt: new Date(row.expires_at).toISOString(),
        })),
      ),
    approve: (
      code: string,
      name: string,
      grant: unknown,
      lifetime?: AccessLifetime,
    ) => {
      const message = machineNameError(name);
      return message
        ? Effect.fail(new InvalidMachineName({ message }))
        : decodeGrant(grant).pipe(
            Effect.flatMap((grant) =>
              approveRequest(code, name.trim(), grant, lifetime),
            ),
          );
    },
    deny: (code: string) =>
      Effect.gen(function* () {
        const row = yield* lookup(code);
        const [updated, remaining] = yield* sql
          .batch([
            sql`UPDATE authorizations SET status='denied' WHERE device_hash=${row.device_hash} AND status='pending' AND expires_at>unixepoch('subsec')*1000 RETURNING device_hash`,
            sql<RequestRow>`SELECT * FROM authorizations WHERE device_hash=${row.device_hash}`,
          ])
          .pipe(unavailable);
        if (!updated.length) {
          yield* requirePending(remaining[0]);
          return yield* Effect.fail(new HttpApiError.ServiceUnavailable());
        }
      }),
    poll: (deviceCode: string) =>
      Effect.gen(function* () {
        const deviceHash = yield* Effect.promise(() => sha256(deviceCode));
        const [row] = yield* findDevice(deviceHash).pipe(unavailable);
        yield* pollState(row);
        const token = `nook_${randomCode()}`;
        const tokenHash = yield* Effect.promise(() => sha256(token));
        const [inserted] = yield* sql
          .batch([
            sql<
              typeof TokenRow.Type
            >`INSERT INTO machine_tokens(token_hash, machine_name, grant_json, created_at, id, access_expires_at) SELECT ${tokenHash}, machine_name, grant_json, ${Date.now()}, ${crypto.randomUUID()}, access_expires_at FROM authorizations WHERE device_hash=${deviceHash} AND status='approved' AND expires_at>unixepoch('subsec')*1000 RETURNING ${tokenColumns}`,
            sql`DELETE FROM authorizations WHERE device_hash=${deviceHash} AND EXISTS (SELECT 1 FROM machine_tokens WHERE token_hash=${tokenHash})`,
          ])
          .pipe(unavailable);
        if (!inserted.length)
          return yield* Effect.fail(
            row.expires_at <= Date.now()
              ? new PollExpired()
              : new PollInvalid(),
          );
        const { machine, grant } = yield* identity(inserted[0]);
        return { token, machine, grant };
      }),
    list: () =>
      Effect.gen(function* () {
        yield* WholeInstallationGrant;
        const rows = yield* listRows().pipe(unavailable);
        return {
          machines: rows.map(machine),
        };
      }),
    saveGrant: (id: string, grant: unknown, previous: unknown) =>
      Effect.gen(function* () {
        yield* WholeInstallationGrant;
        const next = yield* decodeGrant(grant);
        const prior = yield* decodeGrant(previous);
        const nextJson = JSON.stringify(normalizeGrant(next));
        const priorJson = JSON.stringify(normalizeGrant(prior));
        const selectedJson = JSON.stringify(next);
        const expectedOrSavedGrant = sql`(grant_json=${priorJson} OR grant_json=${nextJson})`;
        const [updated, remaining] = yield* sql
          .batch([
            sql`UPDATE machine_tokens SET grant_json=${nextJson} WHERE id=${id} AND ${expectedOrSavedGrant} AND ${selectedBucketsExist(sql, selectedJson)} RETURNING ${machineColumns}`,
            sql`SELECT ${machineColumns}, ${selectedBucketsExist(sql, selectedJson)} AS selected_exist FROM machine_tokens WHERE id=${id}`,
          ])
          .pipe(unavailable);
        return yield* savedGrant(updated, remaining);
      }),
    revoke: (id: string) =>
      Effect.gen(function* () {
        yield* WholeInstallationGrant;
        yield* sql
          .batch([sql`DELETE FROM machine_tokens WHERE id=${id}`])
          .pipe(unavailable);
      }),
    authenticate,
    whoami: (authorization: string) =>
      authenticate(authorization).pipe(
        Effect.map(({ machine, grant, expiresAt }) => ({
          machine,
          grant,
          expiresAt,
        })),
      ),
    logout: (authorization: string) =>
      authenticated(authorization).pipe(
        Effect.flatMap((row) =>
          sql
            .batch([
              sql`DELETE FROM machine_tokens WHERE token_hash=${row.token_hash}`,
            ])
            .pipe(unavailable, Effect.asVoid),
        ),
      ),
  };
});
