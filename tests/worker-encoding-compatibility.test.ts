import { createCipheriv, createHash } from 'node:crypto';
import { Effect, Redacted } from 'effect';
import { expect, it } from 'vitest';
import { open, parseKeyring } from '../apps/worker/src/vault-keyring.ts';
import {
  memoryFixture,
  memoryRuntime,
  seedMemories,
} from './support/memory.ts';

it('the vault opens an independently encoded AES-GCM envelope with URL-safe bytes', async () => {
  const key = Buffer.alloc(32, 251);
  const iv = Buffer.alloc(12, 255);
  const path = 'work/acme/KEY';
  const value = 'synthetic\né🙂\n';
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(path));
  const ciphertext = Buffer.concat([
    cipher.update(value, 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  const ring = await Effect.runPromise(parseKeyring(key.toString('base64')));
  const opened = await Effect.runPromise(
    open(ring, path, {
      key_id: createHash('sha256').update(key).digest('hex').slice(0, 16),
      iv: iv.toString('base64url'),
      ciphertext: ciphertext.toString('base64url'),
    }),
  );
  expect(Redacted.value(opened) === value).toBe(true);
});

it('memory cursors keep the exact versioned base64url encoding accepted by earlier clients', async () => {
  const app = await memoryRuntime();
  try {
    const at = '2026-10-09T14:00:00.000Z';
    const seeds = Array.from({ length: 26 }, (_, index) =>
      memoryFixture(index + 100, { bucket: 'work/acme', createdAt: at }),
    );
    await seedMemories(app, seeds);
    const query = `${app.origin}/api/memories?bucket=work/acme&scope=bucket`;
    const first = await fetch(query);
    expect(first.status).toBe(200);
    const page = (await first.json()) as { next: string };
    const ordered = [...seeds].sort((a, b) => b.id.localeCompare(a.id));
    const payload = {
      bucket: 'work/acme',
      scope: 'bucket',
      at,
      id: ordered[24].id,
    };
    const checksum = createHash('sha256')
      .update(JSON.stringify(payload))
      .digest('hex');
    const historical = Buffer.from(
      JSON.stringify({ v: 1, ...payload, checksum }),
    ).toString('base64url');
    expect(page.next).toBe(historical);
    const next = await fetch(`${query}&cursor=${historical}`);
    expect(next.status).toBe(200);
    expect(await next.json()).toMatchObject({
      memories: [{ id: ordered[25].id }],
      next: null,
    });
  } finally {
    await app.close();
  }
});
