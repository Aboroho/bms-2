import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';

export type SupportedImage = 'image/jpeg' | 'image/png' | 'image/webp';
const signatures: Array<{ mime: SupportedImage; test: (bytes: Uint8Array) => boolean }> = [
  { mime: 'image/jpeg', test: (bytes) => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff },
  { mime: 'image/png', test: (bytes) => bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a },
  { mime: 'image/webp', test: (bytes) => bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP' },
];

export function sniffSupportedImage(bytes: Uint8Array, claimedMime?: string): SupportedImage | null {
  const detected = signatures.find((signature) => signature.test(bytes))?.mime ?? null;
  if (!detected || (claimedMime && claimedMime !== detected)) return null;
  return detected;
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts;
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0) || (a === 192 && b === 2) || (a === 198 && (b === 18 || b === 19 || b === 51)) || (a === 203 && b === 0);
}

export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return !isPrivateIpv4(address);
  if (version !== 6) return false;
  const ip = address.toLowerCase();
  if (ip === '::' || ip === '::1' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb') || ip.startsWith('fec') || ip.startsWith('ff') || ip.startsWith('2001:db8:') || ip.startsWith('2002:') || ip.startsWith('::ffff:')) return false;
  return true;
}

export async function validateExternalImageUrl(raw: string): Promise<string> {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error('Enter a valid absolute image URL.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !url.hostname) throw new Error('Image URLs must use HTTP or HTTPS without embedded credentials.');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.test') || host.endsWith('.invalid')) throw new Error('Local and reserved hostnames are not allowed for external images.');
  const version = isIP(host);
  if (version) {
    if (!isPublicAddress(host)) throw new Error('Private or reserved network addresses are not allowed.');
  } else {
    let addresses: { address: string; family: number }[];
    try { addresses = await lookup(host, { all: true, verbatim: true }); }
    catch { throw new Error('The image host could not be resolved.'); }
    if (!addresses.length || addresses.some((entry) => !isPublicAddress(entry.address))) throw new Error('The image host resolves to a private or reserved network address.');
  }
  url.hash = '';
  return url.toString();
}
