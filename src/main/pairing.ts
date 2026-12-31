import { createHash } from 'node:crypto'

/**
 * کد شش‌رقمی که هر دو طرف جداگانه حساب می‌کنند. اگر کسی وسط راه نشسته باشد
 * گواهی دیگری به سیستم جدید می‌دهد و کدها با هم فرق می‌کنند.
 */
export function pairingCode(fingerprint: string, deviceId: string, token: string): string {
  const h = createHash('sha256').update(`${fingerprint}|${deviceId}|${token}`).digest()
  return String(h.readUInt32BE(0) % 1_000_000).padStart(6, '0')
}
