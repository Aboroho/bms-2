import { describe, expect, it } from 'vitest';
import { isPublicAddress, sniffSupportedImage, validateExternalImageUrl } from './media';

describe('catalog media validation', () => {
  it('detects supported image signatures and rejects mismatched MIME declarations', () => {
    expect(sniffSupportedImage(Uint8Array.from([0xff, 0xd8, 0xff, 0x00]), 'image/jpeg')).toBe('image/jpeg');
    expect(sniffSupportedImage(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png')).toBe('image/png');
    expect(sniffSupportedImage(Uint8Array.from([...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP')]), 'image/webp')).toBe('image/webp');
    expect(sniffSupportedImage(Uint8Array.from([0xff, 0xd8, 0xff]), 'image/png')).toBeNull();
    expect(sniffSupportedImage(Uint8Array.from([0, 1, 2]), 'image/jpeg')).toBeNull();
  });
  it('blocks private, loopback, link-local and reserved address ranges', () => {
    for (const address of ['127.0.0.1', '10.0.0.5', '172.16.2.3', '192.168.1.2', '169.254.1.3', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1']) expect(isPublicAddress(address)).toBe(false);
    expect(isPublicAddress('8.8.8.8')).toBe(true);
  });
  it('rejects non-HTTP schemes, credentials, localhost and private IP image URLs', async () => {
    await expect(validateExternalImageUrl('file:///etc/passwd')).rejects.toThrow(/HTTP or HTTPS/);
    await expect(validateExternalImageUrl('https://user:pass@example.com/photo.jpg')).rejects.toThrow(/credentials/);
    await expect(validateExternalImageUrl('http://localhost/private.png')).rejects.toThrow(/Local/);
    await expect(validateExternalImageUrl('http://192.168.1.2/image.jpg')).rejects.toThrow(/Private/);
    await expect(validateExternalImageUrl('https://8.8.8.8/image.jpg')).resolves.toBe('https://8.8.8.8/image.jpg');
  });
});
