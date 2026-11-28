/**
 * A request path under /uploads must be exactly what it says: decoded and
 * normalized it must read the same. `..`, `.`, `//` and percent-encoded
 * segments are refused rather than resolved, so a prefix gate such as
 * `/uploads/partner` cannot be walked around via `/uploads/customer/..%2Fpartner/`.
 */
export function uploadPathIsPlain(rawPath: string): boolean {
  let decoded: string;
  try { decoded = decodeURIComponent(rawPath); } catch { return false; }
  if (decoded !== rawPath) return false;
  if (!rawPath.startsWith('/')) return false;
  if (rawPath.includes('\\') || rawPath.includes('\0')) return false;
  const segments = rawPath.split('/').slice(1);
  return segments.every((s) => s !== '' && s !== '.' && s !== '..');
}
