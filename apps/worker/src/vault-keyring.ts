import { SecretKeyUnavailable, VaultNotConfigured } from '@nook/contract';
import { Effect, Redacted, Schema } from 'effect';
import { HttpApiError } from 'effect/http-api';
import { decodeBase64UrlBytes, encodeBase64UrlBytes } from './base64url.ts';
import { unavailable } from './http-errors.ts';

const Envelope = Schema.Struct({
  key_id: Schema.String,
  iv: Schema.String,
  ciphertext: Schema.String,
});
type Envelope = typeof Envelope.Type;
type Keyring = { keyId: string; key: CryptoKey };
function notConfigured() {
  return new VaultNotConfigured({
    message:
      'This installation has no VAULT_KEY. Add it as a Worker secret, then try again.',
  });
}
function rawKey(binding: string) {
  const trimmed = binding.trim();
  if (!/^[A-Za-z0-9+/]{43}=$/.test(trimmed)) throw notConfigured();
  const bytes = Uint8Array.from(atob(trimmed), (character) =>
    character.charCodeAt(0),
  );
  if (bytes.length !== 32 || btoa(String.fromCharCode(...bytes)) !== trimmed)
    throw notConfigured();
  return bytes;
}
let cached: { binding: string; ring: Keyring } | undefined;
export function parseKeyring(binding = '') {
  return Effect.tryPromise({
    try: async () => {
      if (cached?.binding === binding) return cached.ring;
      const bytes = rawKey(binding);
      const [key, fingerprint] = await Promise.all([
        crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, [
          'encrypt',
          'decrypt',
        ]),
        crypto.subtle.digest('SHA-256', bytes),
      ]);
      const ring = {
        key,
        keyId: Array.from(new Uint8Array(fingerprint), (byte) =>
          byte.toString(16).padStart(2, '0'),
        )
          .join('')
          .slice(0, 16),
      };
      cached = { binding, ring };
      return ring;
    },
    catch: notConfigured,
  });
}
export function seal(
  ring: Keyring,
  path: string,
  value: Redacted.Redacted<string>,
) {
  return Effect.tryPromise({
    try: async () => {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ciphertext = await crypto.subtle.encrypt(
        {
          name: 'AES-GCM',
          iv,
          additionalData: new TextEncoder().encode(path),
          tagLength: 128,
        },
        ring.key,
        new TextEncoder().encode(Redacted.value(value)),
      );
      return {
        key_id: ring.keyId,
        iv: encodeBase64UrlBytes(iv),
        ciphertext: encodeBase64UrlBytes(ciphertext),
      };
    },
    catch: () => new HttpApiError.ServiceUnavailable(),
  });
}
export function open(ring: Keyring, path: string, envelope: Envelope) {
  return Effect.tryPromise({
    try: async () => {
      if (envelope.key_id !== ring.keyId) throw new Error('Unknown key');
      const bytes = await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: decodeBase64UrlBytes(envelope.iv),
          additionalData: new TextEncoder().encode(path),
          tagLength: 128,
        },
        ring.key,
        decodeBase64UrlBytes(envelope.ciphertext),
      );
      return Redacted.make(
        new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
          bytes,
        ),
      );
    },
    catch: () => new HttpApiError.ServiceUnavailable(),
  });
}
export function openStoredSecret(ring: Keyring, path: string, row: unknown) {
  return Effect.gen(function* () {
    const envelope =
      yield* Schema.decodeUnknownEffect(Envelope)(row).pipe(unavailable);
    return yield* open(ring, path, envelope).pipe(
      Effect.mapError(
        () =>
          new SecretKeyUnavailable({
            message: `Cannot open a secret encrypted with key ${envelope.key_id}.`,
          }),
      ),
    );
  });
}
