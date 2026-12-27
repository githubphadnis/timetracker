import { describe, it, expect } from 'vitest';
import { hashPin, verifyPin } from '../../server/auth/pin.js';

describe('PIN hashing', () => {
  it('verifies a correct PIN', () => {
    const hash = hashPin('1234');
    expect(verifyPin('1234', hash)).toBe(true);
  });

  it('rejects a wrong PIN', () => {
    const hash = hashPin('1234');
    expect(verifyPin('0000', hash)).toBe(false);
  });

  it('handles leading zeros', () => {
    const hash = hashPin('0987');
    expect(verifyPin('0987', hash)).toBe(true);
    expect(verifyPin('987', hash)).toBe(false);
  });

  it('different PINs produce different hashes', () => {
    const h1 = hashPin('1111');
    const h2 = hashPin('1111');
    expect(h1).not.toBe(h2); // random salt
    expect(verifyPin('1111', h1)).toBe(true);
    expect(verifyPin('1111', h2)).toBe(true);
  });

  it('rejects malformed hash', () => {
    expect(verifyPin('1234', 'not-a-hash')).toBe(false);
    expect(verifyPin('1234', 'salt:')).toBe(false);
    expect(verifyPin('1234', ':hash')).toBe(false);
  });
});
