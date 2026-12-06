import type { SqlClient } from 'effect/sql';
import type { Fragment } from 'effect/sql/Statement';

export function insideBucket(
  sql: SqlClient.SqlClient,
  path: Fragment,
  root: string,
) {
  return sql`(${path} = ${root} OR ${path} LIKE ${`${root}/%`})`;
}
