import { D1Client } from '@effect/sql-d1';
import {
  type AgentSessionClaim,
  type ApprovalAuditEntry,
  ApprovalAuditOutcome,
  type ApprovalReference,
  type AuditEntry,
  type AuditFilters,
  type BucketGrant,
  type CreateMachineSecret,
  type FileAuditEntry,
  FileAuditOutcome,
  InvalidAuditFilter,
  isApprovalAuditEntry,
  isClaimValue,
  isFileAuditEntry,
  type MemoryClient,
  normalizeAgentSession,
  type Principal,
  ApprovalRemember as Remember,
  type RunSecrets,
  secretPath,
  splitSecretPath,
  validateBucketPath,
  validateSecretPath,
  WholeInstallationGrant,
} from '@nook/contract';
import { Effect, Schema } from 'effect';
import type { Fragment } from 'effect/sql/Statement';
import { decodeBase64UrlText, encodeBase64UrlText } from './base64url.ts';
import { insideBucket } from './bucket-sql.ts';
import { unavailable } from './http-errors.ts';
import type { OwnerFacts } from './owner-request.ts';

export type AuditMachine = { id: string; machine: string; grant: BucketGrant };
const Facts = Schema.Struct({
  id: Schema.String,
  at: Schema.String,
  path: Schema.String,
  purpose: Schema.String,
});
const MachineFacts = Facts.mapFields((fields) => ({
  ...fields,
  machine_id: Schema.String,
  machine_name: Schema.String,
  working_directory: Schema.String,
  agent: Schema.NullOr(Schema.String),
  agent_session: Schema.NullOr(Schema.String),
  agent_thread: Schema.NullOr(Schema.String),
}));
const Row = Schema.Union([
  MachineFacts.mapFields((fields) => ({
    ...fields,
    outcome: Schema.Literals(['delivered', 'denied']),
    executable: Schema.String,
    run_id: Schema.String,
    approval_id: Schema.optionalKey(Schema.NullOr(Schema.String)),
    approval_remember: Schema.optionalKey(Schema.NullOr(Remember)),
  })),
  MachineFacts.mapFields((fields) => ({
    ...fields,
    outcome: Schema.Literal('created'),
    executable: Schema.Null,
    run_id: Schema.Null,
  })),
  Facts.mapFields((fields) => ({
    ...fields,
    outcome: Schema.Literal('revealed'),
    ip: Schema.NullOr(Schema.String),
    country: Schema.NullOr(Schema.String),
    machine_id: Schema.Null,
    machine_name: Schema.Null,
    working_directory: Schema.Null,
    executable: Schema.Null,
    run_id: Schema.Null,
  })),
]);
type Row = typeof Row.Type;
const FileRow = Schema.Struct({
  id: Schema.String,
  at: Schema.String,
  outcome: FileAuditOutcome,
  bucket: Schema.String,
  memory_id: Schema.String,
  file_name: Schema.String,
  file_size: Schema.Number,
  file_sha256: Schema.String,
  replaced_sha256: Schema.NullOr(Schema.String),
  client_name: Schema.String,
  client_version: Schema.NullOr(Schema.String),
  machine_id: Schema.NullOr(Schema.String),
  machine_name: Schema.NullOr(Schema.String),
  ip: Schema.NullOr(Schema.String),
  country: Schema.NullOr(Schema.String),
});
function fileEntry(row: typeof FileRow.Type): FileAuditEntry {
  return {
    id: row.id,
    at: row.at,
    outcome: row.outcome,
    bucket: row.bucket,
    memoryId: row.memory_id,
    name: row.file_name,
    size: row.file_size,
    sha256: row.file_sha256,
    replacedSha256: row.replaced_sha256,
    principal:
      row.machine_id !== null && row.machine_name !== null
        ? { kind: 'machine', id: row.machine_id, name: row.machine_name }
        : { kind: 'owner' },
    client: { name: row.client_name, version: row.client_version },
    ip: row.ip,
    country: row.country,
  };
}
const ApprovalRow = MachineFacts.mapFields((fields) => ({
  ...fields,
  outcome: ApprovalAuditOutcome,
  executable: Schema.String,
  run_id: Schema.String,
  approval_id: Schema.NullOr(Schema.String),
  approval_remember: Schema.NullOr(Remember),
  ip: Schema.NullOr(Schema.String),
  country: Schema.NullOr(Schema.String),
}));
const AnyRow = Schema.Union([Row, FileRow, ApprovalRow]);
function anyEntry(row: typeof AnyRow.Type): AuditEntry {
  if (isFileAuditEntry(row)) return fileEntry(row);
  return isApprovalAuditEntry(row) ? approvalEntry(row) : entry(row);
}

export type FileActor = {
  principal: Principal;
  client: MemoryClient;
} & Partial<OwnerFacts>;
export function ownerFileActor(
  client: MemoryClient = { name: 'unknown', version: null },
  facts: Partial<OwnerFacts> = {},
): FileActor {
  return { principal: { kind: 'owner' }, client, ...facts };
}
export function machineFileActor(
  machine: { id: string; name: string },
  client: MemoryClient,
): FileActor {
  return {
    principal: { kind: 'machine', id: machine.id, name: machine.name },
    client,
  };
}
export function fileAuditInsert(
  sql: D1Client.D1Client,
  actor: FileActor,
  selection: Fragment,
) {
  const machine = actor.principal.kind === 'machine' ? actor.principal : null;
  const ip = machine ? null : (actor.ip ?? null);
  const country = machine ? null : (actor.country ?? null);
  return sql<{ id: string }>`${auditInsert(
    sql,
    {
      at: new Date().toISOString(),
      outcome: sql`f.outcome`,
      bucket: sql`f.bucket`,
      memory_id: sql`f.memory_id`,
      file_name: sql`f.name`,
      file_size: sql`f.size`,
      file_sha256: sql`f.sha256`,
      replaced_sha256: sql`f.replaced_sha256`,
      machine_id: machine?.id ?? null,
      machine_name: machine?.name ?? null,
      client_name: actor.client.name,
      client_version: actor.client.version,
      ip,
      country,
    },
    sql`FROM (${selection}) f`,
  )} RETURNING id`;
}
function entry(row: Row): AuditEntry {
  const facts = {
    id: row.id,
    at: row.at,
    path: row.path,
    ...splitSecretPath(row.path),
    purpose: row.purpose,
  };
  if (row.outcome === 'revealed')
    return { ...facts, outcome: row.outcome, ip: row.ip, country: row.country };
  const machineFacts = {
    ...facts,
    machine: { id: row.machine_id, name: row.machine_name },
    workingDirectory: row.working_directory,
    agentSession:
      row.agent !== null && row.agent_session !== null
        ? {
            agent: row.agent,
            session: row.agent_session,
            ...(row.agent_thread !== null ? { thread: row.agent_thread } : {}),
          }
        : null,
  };
  return row.outcome === 'created'
    ? { ...machineFacts, outcome: row.outcome }
    : {
        ...machineFacts,
        outcome: row.outcome,
        executable: row.executable,
        runId: row.run_id,
        ...(row.approval_id && row.approval_remember
          ? {
              approval: {
                id: row.approval_id,
                remember: row.approval_remember,
              },
            }
          : {}),
      };
}
function approvalEntry(row: typeof ApprovalRow.Type): ApprovalAuditEntry {
  return {
    id: row.id,
    at: row.at,
    path: row.path,
    ...splitSecretPath(row.path),
    purpose: row.purpose,
    machine: { id: row.machine_id, name: row.machine_name },
    workingDirectory: row.working_directory,
    agentSession: null,
    outcome: row.outcome,
    executable: row.executable,
    runId: row.run_id,
    approval: row.approval_id
      ? { id: row.approval_id, remember: row.approval_remember }
      : null,
    ip: row.ip,
    country: row.country,
  };
}
function randomId(sql: D1Client.D1Client) {
  return sql`lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-8' || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))`;
}
function pathBucket(sql: D1Client.D1Client) {
  return sql`substr(p.value,1,length(p.value)-length(json_extract('["' || replace(p.value,'/','","') || '"]','$[#-1]'))-1)`;
}
type AuditValue = string | number | null | Fragment;
function auditInsert(
  sql: D1Client.D1Client,
  facts: Record<string, AuditValue>,
  selection: Fragment = sql``,
) {
  const row = { id: randomId(sql), ...facts };
  const columns = sql.csv(
    Object.keys(row).map((column) => sql`${sql(column)}`),
  );
  const values = sql.csv(Object.values(row).map((value) => sql`${value}`));
  return sql`INSERT INTO audit_entries(${columns}) SELECT ${values} ${selection}`;
}
type MachineColumns = { id: string | Fragment; machine: string | Fragment };
type MachineInput = {
  purpose: string | Fragment;
  workingDirectory: string | Fragment;
  agentSession?: AgentSessionClaim;
};
function machineColumns(machine: MachineColumns, input: MachineInput) {
  return {
    purpose: input.purpose,
    machine_id: machine.id,
    machine_name: machine.machine,
    working_directory: input.workingDirectory,
    ...claimColumns(input.agentSession),
  };
}
function machineRunColumns(
  machine: MachineColumns,
  input: MachineInput & { executable: string | Fragment },
  runId: string | Fragment = crypto.randomUUID(),
) {
  return {
    ...machineColumns(machine, input),
    executable: input.executable,
    run_id: runId,
  };
}
export function creationAuditInsert(
  sql: D1Client.D1Client,
  machine: Pick<AuditMachine, 'id' | 'machine'>,
  input: CreateMachineSecret,
  at: string,
) {
  return auditInsert(
    sql,
    {
      at,
      outcome: 'created',
      path: secretPath(input),
      bucket: input.bucket,
      ...machineColumns(machine, input),
    },
    sql`WHERE changes() = 1`,
  );
}
function runAuditInsert(
  sql: D1Client.D1Client,
  machine: AuditMachine,
  input: RunSecrets,
  paths: readonly string[],
  outcome: 'delivered' | 'denied' | 'approval_requested' | 'approval_refused',
  approval: {
    id: string;
    remember: ApprovalReference['remember'] | null;
  } | null,
  guard: Fragment,
) {
  return auditInsert(
    sql,
    {
      at: new Date().toISOString(),
      outcome,
      path: sql`p.value`,
      bucket: pathBucket(sql),
      ...machineRunColumns(machine, input),
      approval_id: approval?.id ?? null,
      approval_remember: approval?.remember ?? null,
    },
    sql`FROM json_each(${JSON.stringify(paths)}) p WHERE ${guard}`,
  );
}
export function useInsert(
  sql: D1Client.D1Client,
  machine: AuditMachine,
  input: RunSecrets,
  paths: readonly string[],
  approval: ApprovalReference | null,
  guard: Fragment,
) {
  return sql<{
    id: string;
  }>`${runAuditInsert(sql, machine, input, paths, 'delivered', approval, guard)} RETURNING id`;
}
export function approvalEventInsert(
  sql: D1Client.D1Client,
  event: {
    outcome: 'approval_requested' | 'approval_refused';
    machine: AuditMachine;
    input: RunSecrets;
    paths: readonly string[];
    approval: { id: string; remember: null } | null;
  },
  guard: Fragment,
) {
  return runAuditInsert(
    sql,
    event.machine,
    { ...event.input, agentSession: undefined },
    event.paths,
    event.outcome,
    event.approval,
    guard,
  );
}
export function requestApprovalEventInsert(
  sql: D1Client.D1Client,
  id: string,
  outcome: 'approval_granted' | 'approval_denied' | 'approval_withdrawn',
  guard: Fragment,
  facts: OwnerFacts = {
    ip: null,
    country: null,
  },
) {
  return auditInsert(
    sql,
    {
      at: sql`strftime('%Y-%m-%dT%H:%M:%fZ',unixepoch('subsec'),'unixepoch')`,
      outcome,
      path: sql`p.value`,
      bucket: pathBucket(sql),
      ...machineRunColumns(
        { id: sql`a.machine_id`, machine: sql`a.machine_name` },
        {
          purpose: sql`a.purpose`,
          workingDirectory: sql`a.working_directory`,
          executable: sql`a.executable`,
        },
        sql`a.id`,
      ),
      approval_id: sql`a.id`,
      approval_remember: sql`a.remember`,
      ip: facts.ip,
      country: facts.country,
    },
    sql`FROM approval_requests a,json_each(a.covered_json) p WHERE a.id=${id} AND (${guard})`,
  );
}

function encodeCursor(row: { at: string; id: string }) {
  return encodeBase64UrlText(JSON.stringify({ at: row.at, id: row.id }));
}
function decodeCursor(cursor?: string) {
  if (!cursor) return undefined;
  const decoded = JSON.parse(decodeBase64UrlText(cursor)) as {
    at: string;
    id: string;
  };
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      decoded.id,
    ) ||
    new Date(decoded.at).toISOString() !== decoded.at ||
    encodeCursor(decoded) !== cursor
  )
    throw new InvalidAuditFilter();
  return decoded;
}
function invalidFilters(input: AuditFilters) {
  return (
    (input.bucket && validateBucketPath(input.bucket)) ||
    (input.secret && validateSecretPath(input.secret)) ||
    (input.session !== undefined && !isClaimValue(input.session))
  );
}
function filters(input: AuditFilters) {
  return Effect.try({
    try: () => {
      if (invalidFilters(input)) throw new InvalidAuditFilter();
      return {
        bucket: input.bucket ?? '',
        secret: input.secret ?? '',
        session: input.session,
        cursor: decodeCursor(input.cursor),
      };
    },
    catch: () => new InvalidAuditFilter(),
  });
}
export function claimColumns(claim: AgentSessionClaim | undefined) {
  const normalized = normalizeAgentSession(claim);
  return {
    agent: normalized?.agent ?? null,
    agent_session: normalized?.session ?? null,
    agent_thread: normalized?.thread ?? null,
  };
}
export const auditStore = Effect.gen(function* () {
  const sql = yield* D1Client.D1Client;
  return {
    recordReveal: (path: string, facts: OwnerFacts) =>
      auditInsert(sql, {
        at: new Date().toISOString(),
        outcome: 'revealed',
        path,
        bucket: splitSecretPath(path).bucket,
        purpose: 'Revealed in web app',
        ip: facts.ip,
        country: facts.country,
      }).pipe(unavailable, Effect.asVoid),
    recordDenied: (
      machine: AuditMachine,
      input: RunSecrets,
      paths: readonly string[],
    ) =>
      sql
        .batch([
          runAuditInsert(sql, machine, input, paths, 'denied', null, sql`1`),
        ])
        .pipe(unavailable, Effect.asVoid),
    list: (input: AuditFilters) =>
      Effect.gen(function* () {
        yield* WholeInstallationGrant;
        const { bucket, secret, session, cursor } = yield* filters(input);
        const boundary = cursor
          ? sql`(at < ${cursor.at} OR (at = ${cursor.at} AND id < ${cursor.id}))`
          : sql`1`;
        const sessionFilter =
          session !== undefined ? sql`agent_session = ${session}` : sql`1`;
        const rows =
          yield* sql`SELECT * FROM audit_entries WHERE (${bucket} = '' OR ${insideBucket(sql, sql`bucket`, bucket)}) AND (${secret} = '' OR path = ${secret}) AND ${sessionFilter} AND ${boundary} ORDER BY at DESC, id DESC LIMIT 26`.pipe(
            unavailable,
          );
        const decoded = yield* Schema.decodeUnknownEffect(Schema.Array(AnyRow))(
          rows,
        ).pipe(unavailable);
        const page = decoded.slice(0, 25);
        return {
          entries: page.map(anyEntry),
          next: decoded.length > 25 ? encodeCursor(page[24]) : null,
        };
      }),
  };
});
