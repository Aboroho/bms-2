import { describe, expect, it } from 'vitest';
import { DomainError } from '@/backend/shared/domain/errors';
import { validateExchangeSelection } from './exchange';

const lines = [{ lineId: 'line-a', quantity: 3, status: 'DELIVERED' }, { lineId: 'line-b', quantity: 1, status: 'RETURNED' }];

describe('exchange selection validation', () => {
  it('accepts a whole or partial delivered quantity', () => {
    expect(validateExchangeSelection(lines, [{ orderLineId: 'line-a', quantity: 2 }])).toEqual([{ line: lines[0], quantity: 2 }]);
  });
  it('rejects duplicate lines and non-delivered states', () => {
    expect(() => validateExchangeSelection(lines, [{ orderLineId: 'line-a', quantity: 1 }, { orderLineId: 'line-a', quantity: 1 }])).toThrow(DomainError);
    expect(() => validateExchangeSelection(lines, [{ orderLineId: 'line-b', quantity: 1 }])).toThrowError(/Delivered/);
  });
  it('rejects quantities outside the eligible range', () => {
    expect(() => validateExchangeSelection(lines, [{ orderLineId: 'line-a', quantity: 4 }])).toThrow(DomainError);
  });
});
