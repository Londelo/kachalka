/**
 * Mint a token that keys one workout set line inside one workout log.
 *
 * Four separate draws, each rendered with `Number.prototype.toString(16)`, so
 * every part is anywhere from 1 to 8 hex characters and the whole token from 4
 * to 32. Callers depend on nothing about that length.
 */
export function generateId(): string {
  return crypto.getRandomValues(new Uint32Array(4))[0].toString(16) +
    crypto.getRandomValues(new Uint32Array(4))[0].toString(16) +
    crypto.getRandomValues(new Uint32Array(4))[0].toString(16) +
    crypto.getRandomValues(new Uint32Array(4))[0].toString(16)
}
