import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { codexClaim } from './support/agent-session.ts';
import { auditRows, fetchValues, runInput } from './support/audit.ts';
import { issueGrant } from './support/grants.ts';
import {
  approvalFixture,
  ask,
  database,
  decide,
  pending,
  setMark,
  stripe,
} from './support/owner-approval.ts';

it('machine runs keep shared run facts and approval events leave agent claims empty', async () => {
  const app = await approvalFixture();
  try {
    const secrets = [stripe, database];
    const input = { secrets, agentSession: codexClaim };
    const limited = await issueGrant(app, ['me']);
    expect((await fetchValues(app, limited.token, input)).status).toBe(403);
    await setMark(app);
    expect((await fetchValues(app, app.token, input)).status).toBe(503);
    const attempt = randomUUID();
    const approval = await pending(app, app.token, attempt, input);
    expect((await decide(app, approval.id)).status).toBe(200);
    expect((await ask(app, app.token, attempt, input)).status).toBe(200);
    const rows = await auditRows(app);
    expect(rows).toHaveLength(10);
    for (const outcome of [
      'denied',
      'approval_refused',
      'approval_requested',
      'approval_granted',
      'delivered',
    ]) {
      const group = rows.filter((row) => row.outcome === outcome);
      expect(group.map((row) => row.path).sort()).toEqual([...secrets].sort());
      expect(new Set(group.map((row) => row.run_id)).size).toBe(1);
      expect(new Set(group.map((row) => row.at)).size).toBe(1);
      for (const row of group) {
        expect(row).toMatchObject({
          purpose: runInput().purpose,
          working_directory: runInput().workingDirectory,
          executable: runInput().executable,
          agent:
            outcome === 'denied' || outcome === 'delivered'
              ? codexClaim.agent
              : null,
          agent_session:
            outcome === 'denied' || outcome === 'delivered'
              ? codexClaim.session
              : null,
          agent_thread:
            outcome === 'denied' || outcome === 'delivered'
              ? codexClaim.thread
              : null,
        });
        expect(row.run_id).toEqual(expect.any(String));
        expect(row.machine_id).toEqual(expect.any(String));
        expect(row.machine_name).toEqual(expect.any(String));
      }
    }
    expect(
      rows.filter((row) => row.outcome === 'approval_granted'),
    ).toMatchObject([
      {
        run_id: approval.id,
        approval_id: approval.id,
        approval_remember: 'once',
      },
      {
        run_id: approval.id,
        approval_id: approval.id,
        approval_remember: 'once',
      },
    ]);
  } finally {
    await app.close();
  }
});
