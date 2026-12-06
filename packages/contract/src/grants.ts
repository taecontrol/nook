import { Schema } from 'effect';
import { BucketPath, bucketLineage, RESERVED_BUCKET } from './buckets.ts';

export const BucketScope = Schema.Literals(['bucket', 'inherited']);
export type BucketScope = typeof BucketScope.Type;

export const BucketGrant = Schema.Union([
  Schema.Literal('all'),
  Schema.Array(BucketPath).check(Schema.isMinLength(1)),
]);
export type BucketGrant = typeof BucketGrant.Type;

export function isInsideBucket(path: string, root: string) {
  return path === root || path.startsWith(`${root}/`);
}
export function canRead(grant: BucketGrant, path: string): boolean {
  return (
    grant === 'all' ||
    path === RESERVED_BUCKET ||
    grant.some(
      (root) => isInsideBucket(path, root) || isInsideBucket(root, path),
    )
  );
}
export function canWrite(grant: BucketGrant, path: string): boolean {
  return grant === 'all' || grant.some((root) => isInsideBucket(path, root));
}
export function readLineage(bucket: string) {
  const paths = bucketLineage(bucket).reverse();
  return paths.includes(RESERVED_BUCKET) ? paths : [...paths, RESERVED_BUCKET];
}
export function visiblePaths(
  grant: BucketGrant,
  bucket: string,
  scope: BucketScope,
) {
  return (scope === 'bucket' ? [bucket] : readLineage(bucket)).filter((path) =>
    canRead(grant, path),
  );
}
export function normalizeGrant(grant: BucketGrant): BucketGrant {
  if (grant === 'all') return grant;
  const roots = [...new Set(grant)].sort();
  return roots.filter(
    (path) =>
      !roots.some((root) => path !== root && isInsideBucket(path, root)),
  );
}
export function readOnlyBuckets(grant: BucketGrant): string[] {
  if (grant === 'all') return [];
  const readable = new Set([
    RESERVED_BUCKET,
    ...grant.flatMap((path) => bucketLineage(path).slice(0, -1)),
  ]);
  return [...readable].filter((path) => !canWrite(grant, path)).sort();
}
export function readOnlyText(grant: BucketGrant) {
  return `Read only: ${readOnlyBuckets(grant).join(', ') || 'none'}`;
}
export const limitedAccessText =
  'read/write, including current and future descendants';
export class InvalidBucketGrant extends Schema.Error<InvalidBucketGrant>(
  'nook/InvalidBucketGrant',
)(
  { _tag: Schema.tag('InvalidBucketGrant'), message: Schema.String },
  { httpApiStatus: 400 },
) {}
export const grantBucketNotFoundMessage =
  'Some selected buckets no longer exist. Choose again.';
export class GrantBucketNotFound extends Schema.Error<GrantBucketNotFound>(
  'nook/GrantBucketNotFound',
)(
  { _tag: Schema.tag('GrantBucketNotFound'), message: Schema.String },
  { httpApiStatus: 400 },
) {}
