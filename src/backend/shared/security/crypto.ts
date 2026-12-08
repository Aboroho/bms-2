import { createHash, randomBytes } from 'node:crypto';

export function newSessionToken() { return randomBytes(32).toString('base64url'); }
export function hashToken(token: string) { return createHash('sha256').update(token).digest('hex'); }
export function hashRequest(value: unknown) { return createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
