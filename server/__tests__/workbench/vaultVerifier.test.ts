import { describe, expect, test } from 'bun:test';
import {
  computeFailureState,
  hashClientVerifier,
  verifyClientVerifier,
} from '../../workbench/vaultRouter';

describe('Vault Server Verifier & Brute-Force Lockout', () => {
  test('scrypt + timingSafeEqual verifier hash accepts valid verifier and rejects invalid', () => {
    const verifier = 'a'.repeat(64);
    const hash = hashClientVerifier(verifier);
    expect(hash.startsWith('scrypt:')).toBe(true);
    expect(verifyClientVerifier(verifier, hash)).toBe(true);
    expect(verifyClientVerifier('b'.repeat(64), hash)).toBe(false);
    expect(verifyClientVerifier(verifier, 'invalid:hash')).toBe(false);
  });

  test('locks vault for 15 minutes on the 5th consecutive failed attempt', () => {
    const baseNow = new Date('2026-12-06T00:00:00Z');
    const s1 = computeFailureState(0, baseNow);
    expect(s1.isNowLocked).toBe(false);
    expect(s1.remainingAttempts).toBe(4);

    const s4 = computeFailureState(3, baseNow);
    expect(s4.isNowLocked).toBe(false);
    expect(s4.remainingAttempts).toBe(1);

    const s5 = computeFailureState(4, baseNow);
    expect(s5.isNowLocked).toBe(true);
    expect(s5.failedAttempts).toBe(0);
    expect(s5.lockedUntil?.getTime()).toBe(baseNow.getTime() + 15 * 60 * 1000);
  });
});
