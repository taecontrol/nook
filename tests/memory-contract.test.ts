import { OpenApi } from 'effect/http-api';
import { expect, it } from 'vitest';
import { Api } from '../packages/contract/src/index.ts';

const invalidMemory = '"#/components/schemas/nook_InvalidMemoryEncoded"';
const paths = OpenApi.fromApi(Api).paths;

it('HTTP forget declares the InvalidMemory error reference', () => {
  expect(
    JSON.stringify(paths['/api/memories/{id}']?.delete?.responses),
  ).toContain(invalidMemory);
});

it.each(['/api/memories', '/api/memories/search'])(
  'HTTP %s declares only reachable memory errors',
  (path) => {
    const errors = JSON.stringify(paths[path]?.get?.responses);
    expect(errors).toContain('BucketNotFound');
    expect(errors).not.toContain(invalidMemory);
  },
);
