import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { jsonRequest, ownerRuntime } from './support/authorizations.ts';
import { privateKeyring, readUserCode } from './support/cli.ts';
import { machineProxy } from './support/machine-proxy.ts';
import { expectOutput, waitingOutput } from './support/private-assertions.ts';
import { runtime } from './support/runtime.ts';

it('login prints and opens the configured installation origin when the server advertises another origin', async () => {
  const app = await ownerRuntime(await runtime());
  const keyring = await privateKeyring();
  const proxy = await machineProxy(
    app,
    () => undefined,
    async (response, request) => {
      if (request.path !== '/api/machine/authorizations') return;
      const body = (await response.json()) as { verificationUrl: string };
      expect(body.verificationUrl).toBe(`${app.origin}/cli/authorize`);
    },
  );
  try {
    const child = keyring.start(['login', proxy.origin]);
    const code = await readUserCode(child);
    expectOutput(child.output(), waitingOutput(proxy.origin, code), true);
    expect(
      (await jsonRequest(app, `/api/authorizations/${code}/deny`)).status,
    ).toBe(204);
    expect((await child.done).status).toBe(1);
    expect(
      (await readFile(resolve(keyring.home, 'opened'), 'utf8')).trim(),
    ).toBe(`${proxy.origin}/cli/authorize`);
  } finally {
    try {
      await keyring.close();
    } finally {
      await proxy.close();
      await app.close();
    }
  }
});
