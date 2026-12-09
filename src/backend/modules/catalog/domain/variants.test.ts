import { describe, expect, it } from 'vitest';
import { attributeCombinationKey, generateAttributeCombinations, makeVariantSku } from './variants';

describe('catalog variant combinations', () => {
  it('generates the full cartesian product in attribute order', () => {
    expect(generateAttributeCombinations([{ attributeId: 'color', valueIds: ['black', 'tan'] }, { attributeId: 'size', valueIds: ['s', 'm'] }])).toEqual([['black', 's'], ['black', 'm'], ['tan', 's'], ['tan', 'm']]);
  });
  it('returns one empty combination for a product without attributes', () => {
    expect(generateAttributeCombinations([])).toEqual([[]]);
  });
  it('rejects duplicate attributes, duplicate values, and variant counts over the limit', () => {
    expect(() => generateAttributeCombinations([{ attributeId: 'a', valueIds: ['x'] }, { attributeId: 'a', valueIds: ['y'] }])).toThrow(/only once/);
    expect(() => generateAttributeCombinations([{ attributeId: 'a', valueIds: ['x', 'x'] }])).toThrow(/Duplicate/);
    expect(() => generateAttributeCombinations([{ attributeId: 'a', valueIds: ['1', '2', '3'] }, { attributeId: 'b', valueIds: ['x', 'y'] }], 5)).toThrow(/no more than/);
  });
  it('composes unique combination keys and sanitized SKU suffixes', () => {
    expect(attributeCombinationKey(['black', 'size-40'])).toBe('black|size-40');
    expect(makeVariantSku(' tote 01 ', ['Black / Red', 'Size 40'])).toBe('TOTE-01-BLACKRED-SIZE40');
  });
});
