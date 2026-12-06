import { expect, it } from 'vitest';
import { vaultRuntime } from './support/vault.ts';

// Returned by the public owner API at 9278ce8 after 26 machine creations with
// uppercase UUIDs. Keep this independent of newly generated audit IDs so a
// change to creation cannot hide incompatibility with previously issued cursors.
const historicalCreationCursor =
  'eyJhdCI6IjIwMjYtMTAtMDlUMTg6NDI6MzkuNzUxWiIsImlkIjoiQUFBQUFBQUEtQUFBQS00QUFBLThBQUEtMDAwMDAwMDAwMDAxIn0';

it('the owner can reuse a previously emitted uppercase creation cursor after its history is absent', async () => {
  const app = await vaultRuntime();
  try {
    const response = await fetch(
      `${app.origin}/api/audit?cursor=${encodeURIComponent(historicalCreationCursor)}`,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ entries: [], next: null });
  } finally {
    await app.close();
  }
});
