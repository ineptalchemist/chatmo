// Image content sniffing shared by upload validation, the media proxy, the
// avatar proxy and native blob upload (D38). A browser-supplied (or
// upstream-declared) MIME type is never trusted to decide the image type:
// bytes are checked against the accepted signatures.

export const ACCEPTED_MEDIA_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type AcceptedImageMimeType = (typeof ACCEPTED_MEDIA_MIME_TYPES)[number];

export function detectImageMimeType(image: Uint8Array): AcceptedImageMimeType | null {
  const startsWith = (offset: number, signature: readonly number[]): boolean => {
    if (image.length < offset + signature.length) return false;
    for (let i = 0; i < signature.length; i += 1) {
      if (image[offset + i] !== signature[i]) return false;
    }
    return true;
  };
  if (startsWith(0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(0, [0x52, 0x49, 0x46, 0x46]) && startsWith(8, [0x57, 0x45, 0x42, 0x50])) {
    return 'image/webp';
  }
  return null;
}
