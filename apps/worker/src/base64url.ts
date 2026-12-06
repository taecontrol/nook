export function encodeBase64UrlText(text: string) {
  return btoa(text)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}
export function decodeBase64UrlText(text: string) {
  return atob(text.replaceAll('-', '+').replaceAll('_', '/'));
}
export function encodeBase64UrlBytes(bytes: ArrayBuffer | Uint8Array) {
  return encodeBase64UrlText(
    Array.from(new Uint8Array(bytes), (byte) => String.fromCharCode(byte)).join(
      '',
    ),
  );
}
export function decodeBase64UrlBytes(text: string) {
  return Uint8Array.from(decodeBase64UrlText(text), (character) =>
    character.charCodeAt(0),
  );
}
