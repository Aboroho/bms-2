import { describe, expect, it } from 'vitest';
import { ADDRESS_ATTEMPT_LIMIT, IDENTIFIER_ATTEMPT_LIMIT, isRateLimited, loginLimitKey } from './login-rate-limit';

describe('login rate-limit policy', () => {
  it('hashes normalized identities without exposing raw values', () => {
    expect(loginLimitKey('identifier', ' ADMIN@EXAMPLE.COM ')).toBe(loginLimitKey('identifier', 'admin@example.com'));
    expect(loginLimitKey('identifier', 'admin@example.com')).not.toBe('admin@example.com');
    expect(loginLimitKey('identifier', 'admin@example.com')).not.toBe(loginLimitKey('address', 'admin@example.com'));
  });
  it('uses stricter per-account and broader per-address thresholds', () => {
    expect(IDENTIFIER_ATTEMPT_LIMIT).toBe(5);
    expect(ADDRESS_ATTEMPT_LIMIT).toBe(30);
  });
  it('expires a blocked window and accepts attempts below the threshold', () => {
    const now = new Date('2026-12-08T12:00:00Z');
    expect(isRateLimited({ attempts: 5, windowStartedAt: new Date('2026-12-08T11:50:00Z'), blockedUntil: new Date('2026-12-08T12:05:00Z') }, now, 5)).toBe(true);
    expect(isRateLimited({ attempts: 5, windowStartedAt: new Date('2026-12-08T11:40:00Z'), blockedUntil: new Date('2026-12-08T12:01:00Z') }, now, 5)).toBe(false);
    expect(isRateLimited({ attempts: 4, windowStartedAt: new Date('2026-12-08T11:50:00Z'), blockedUntil: null }, now, 5)).toBe(false);
  });
});
