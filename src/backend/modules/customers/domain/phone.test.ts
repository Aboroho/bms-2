import { describe, expect, it } from 'vitest';
import { normalisePhone, validatePrimaryPhones } from './phone';

describe('customer phone rules', () => {
  it('normalises punctuation without making phone numbers unique', () => {
    expect(normalisePhone('+880 1712-345678')).toBe('8801712345678');
  });

  it('rejects phone numbers outside international digit limits', () => {
    expect(() => normalisePhone('1234')).toThrow();
    expect(() => normalisePhone('1234567890123456')).toThrow();
  });

  it('requires one primary phone when phone rows exist', () => {
    expect(() => validatePrimaryPhones([{ isPrimary: true }, { isPrimary: false }])).not.toThrow();
    expect(() => validatePrimaryPhones([{ isPrimary: false }])).toThrow();
    expect(() => validatePrimaryPhones([])).toThrow();
  });
});
