import crypto from 'node:crypto';

const SALT_LEN = 16;
const KEY_LEN = 64;

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(SALT_LEN);
  const saltHex = salt.toString('hex');
  const derived = crypto.pbkdf2Sync(pin, salt, 100000, KEY_LEN, 'sha256');
  return `${saltHex}:${derived.toString('hex')}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(hashHex, 'hex');
  const derived = crypto.pbkdf2Sync(pin, salt, 100000, expected.length, 'sha256');
  return crypto.timingSafeEqual(derived, expected);
}

/** Random 4-digit PIN; leading zeros are significant. */
export function generatePin(): string {
  return String(crypto.randomInt(0, 10000)).padStart(4, '0');
}

export function generateDifferentPin(currentHash: string): string {
  for (;;) {
    const pin = generatePin();
    if (!verifyPin(pin, currentHash)) return pin;
  }
}