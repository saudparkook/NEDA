// تنظیمات این سیستم. رمزها با حساب ویندوز همین کاربر قفل می‌شوند (DPAPI).
import { safeStorage } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { HubAddress, Identity } from './client'
import type { HubData } from './hub'

export interface Config {
  me: Identity
  address: HubAddress
  hubId?: string
  hub?: { data: HubData; cert: string; key: string; fingerprint: string }
  trayHintShown?: boolean
  /** کلید میانبر پیام فوری؛ خالی یعنی خاموش */
  hotkey?: string
  bar?: { on: boolean; x?: number; y?: number }
}

const PREFIX = 'enc:'
const lock = (s: string): string =>
  safeStorage.isEncryptionAvailable() ? PREFIX + safeStorage.encryptString(s).toString('base64') : s
const unlock = (s: string): string =>
  s.startsWith(PREFIX) ? safeStorage.decryptString(Buffer.from(s.slice(PREFIX.length), 'base64')) : s

export function loadConfig(file: string): Config | undefined {
  if (!existsSync(file)) return undefined
  try {
    const c = JSON.parse(readFileSync(file, 'utf8')) as Config
    c.me.token = unlock(c.me.token)
    if (c.hub) c.hub.key = unlock(c.hub.key)
    return c
  } catch (e) {
    // فایل خراب را نگه می‌داریم تا چیزی بی‌خبر از بین نرود.
    console.error('[config]', e)
    renameSync(file, `${file}.broken-${Date.now()}`)
    return undefined
  }
}

export function saveConfig(file: string, c: Config): void {
  const safe: Config = {
    ...c,
    me: { ...c.me, token: lock(c.me.token) },
    hub: c.hub && { ...c.hub, key: lock(c.hub.key) }
  }
  // اول فایل موقت، تا قطع برق وسط نوشتن فایل اصلی را خراب نکند.
  writeFileSync(`${file}.tmp`, JSON.stringify(safe, null, 2))
  renameSync(`${file}.tmp`, file)
}
