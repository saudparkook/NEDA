import { X509Certificate, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join as joinPath } from 'node:path'
import { generate } from 'selfsigned'
import { afterEach, beforeAll, beforeEach, expect, test } from 'vitest'
import WebSocket from 'ws'
import { HubClient, type HubAddress } from '../src/main/client'
import { findHubs, startResponder } from '../src/main/discovery'
import { Hub, hashToken, type HubData } from '../src/main/hub'
import { diffNotices } from '../src/main/notices'
import { Store } from '../src/main/store'
import { downloadUpdate, isNewer, readInstaller } from '../src/main/update'
import type { AlertContent, ChatMessage, HistoryItem, IncomingAlert, Level, Snapshot } from '../src/shared/protocol'

const makeCert = async () => {
  const p = await generate([{ name: 'commonName', value: 'Neda' }], { keyType: 'ec', curve: 'P-256' })
  return { cert: p.cert, key: p.private, fingerprint: new X509Certificate(p.cert).fingerprint256 }
}
let cert: Awaited<ReturnType<typeof makeCert>>
let hub: Hub
let store: Store
let data: HubData
const peers: Peer[] = []
const disk = new Map<string, string>()
const files = {
  read: (id: string) => disk.get(id)!,
  write: (id: string, d: string) => void disk.set(id, d),
  remove: (id: string) => void disk.delete(id)
}

const until = async (ok: () => boolean, what = 'condition'): Promise<void> => {
  const end = Date.now() + 4000
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timeout: ${what}`)
    await new Promise((r) => setTimeout(r, 5))
  }
}

class Peer {
  token = randomBytes(32).toString('hex')
  state?: Snapshot
  incoming: IncomingAlert[] = []
  chats: ChatMessage[] = []
  client!: HubClient
  constructor(public id: string) {
    peers.push(this)
  }
  connect(address: Partial<HubAddress> = {}): this {
    this.client = new HubClient(
      { deviceId: this.id, token: this.token, name: this.id, title: 'x' },
      { host: '127.0.0.1', port: hub.port, ...address }
    )
    this.client.on('state', (s) => (this.state = s))
    this.client.on('incoming', (a) => (this.incoming = a))
    this.client.on('chat', (m) => this.chats.push(m))
    this.client.start()
    return this
  }
  status(alert: number, who: string) {
    return this.state!.sent[alert].recipients.find((r) => r.deviceId === who)!
  }
}
const content = (o: Partial<AlertContent> = {}): AlertContent => ({
  text: 'بیا داخل', color: 'blue', sound: 'chime', kind: 'action', actions: ['اومدم', 'صبر کن'],
  urgent: false, private: false, stopOnFirst: false, repeatSec: 0, timeoutSec: 0, ...o
})

let doctor: Peer
const join = (id: string, level: Level = 'staff'): Promise<Peer> => join2(doctor, id, level)
const join2 = async (by: Peer, id: string, level: Level): Promise<Peer> => {
  const p = new Peer(id).connect()
  await until(() => !!by.state?.pending.some((x) => x.id === id), `${id} pending`)
  await by.client.call('device.approve', { deviceId: id, level })
  await until(() => p.client.status.state === 'online', `${id} online`)
  return p
}

beforeAll(async () => {
  cert = await makeCert()
})
beforeEach(async () => {
  doctor = new Peer('doctor')
  data = {
    hubId: 'h1', name: 'مطب', staffToStaff: false, access: {}, buttons: {},
    devices: [{ id: 'doctor', tokenHash: hashToken(doctor.token), name: 'doctor', title: 'x', level: 'owner' }]
  }
  store = new Store(':memory:')
  hub = new Hub({ data, ...cert, port: 0, save: () => {}, files, store, version: '1.2.0', graceMs: 80 })
  await hub.start()
  doctor.connect()
  await until(() => !!doctor.state, 'doctor state')
})
afterEach(async () => {
  for (const p of peers.splice(0)) p.client?.stop()
  await hub.stop()
  store.close()
})

test('سناریو ۱: صدا زدن منشی و جواب فوری', async () => {
  const s = await join('sec')
  await doctor.client.call('alert.send', { to: ['sec'], content: content() })
  await until(() => s.incoming.length === 1)
  await s.client.call('alert.delivered', { alertId: s.incoming[0].id })
  await until(() => doctor.status(0, 'sec').status === 'delivered')
  await s.client.call('alert.respond', { alertId: s.incoming[0].id, action: 'اومدم' })
  await until(() => doctor.status(0, 'sec').status === 'answered')
  expect(doctor.status(0, 'sec').answer).toBe('اومدم')
  await until(() => s.incoming.length === 0)
})

test('سناریو ۲: نوع پیام در سیستم مرکزی اجرا می‌شود', async () => {
  const s = await join('sec')
  await doctor.client.call('alert.send', { to: ['sec'], content: content({ kind: 'read' }) })
  await until(() => s.incoming.length === 1)
  const id = s.incoming[0].id
  expect(s.incoming[0].actions).toEqual([])
  await expect(s.client.call('alert.respond', { alertId: id, action: 'اومدم' })).rejects.toThrow('خواندنی')
  await s.client.call('alert.seen', { alertId: id })
  await until(() => doctor.status(0, 'sec').status === 'seen')

  await doctor.client.call('alert.send', { to: ['sec'], content: content() })
  await until(() => s.incoming.length === 1)
  const id2 = s.incoming[0].id
  await expect(s.client.call('alert.respond', { alertId: id2, text: 'سلام' })).rejects.toThrow('متنی')
  await expect(s.client.call('alert.respond', { alertId: id2, action: 'جعلی' })).rejects.toThrow()

  await doctor.client.call('alert.send', { to: ['sec'], content: content({ kind: 'reply' }) })
  await until(() => s.incoming.length === 2)
  await s.client.call('alert.respond', { alertId: s.incoming[1].id, text: 'دو نفر موندن' })
  await until(() => doctor.status(0, 'sec').answer === 'دو نفر موندن')
})

test('سناریو ۳: بی‌جواب ماندن به فرستنده خبر داده می‌شود', async () => {
  await join('sec')
  const before = doctor.state!
  await doctor.client.call('alert.send', { to: ['sec'], content: content({ timeoutSec: 1 }) })
  await until(() => doctor.state!.sent[0]?.recipients[0].late === true)
  expect(diffNotices(before, doctor.state!).at(-1)?.tone).toBe('warn')
})

test('سناریو ۴: قبول یک نفر هشدار بقیه را قطع می‌کند، جواب منفی نه', async () => {
  const [a, b, c] = [await join('a'), await join('b'), await join('c')]
  await doctor.client.call('alert.send', { to: [], content: content({ stopOnFirst: true }) })
  await until(() => [a, b, c].every((p) => p.incoming.length === 1))
  const alertId = a.incoming[0].id
  await a.client.call('alert.respond', { alertId, action: 'صبر کن' })
  await until(() => doctor.status(0, 'a').status === 'answered')
  expect(b.incoming.length).toBe(1)
  await b.client.call('alert.respond', { alertId, action: 'اومدم' })
  await until(() => c.incoming.length === 0)
  await until(() => doctor.status(0, 'c').status === 'stopped')
})

test('سناریو ۵: پیام گیرنده‌ی آفلاین بعداً پخش نمی‌شود', async () => {
  const s = await join('sec')
  s.client.stop()
  await until(() => !doctor.state!.devices[0].online)
  await doctor.client.call('alert.send', { to: ['sec'], content: content() })
  await until(() => doctor.state!.sent.length === 1)
  expect(doctor.status(0, 'sec').status).toBe('missed')
  s.connect()
  await until(() => s.client.status.state === 'online')
  await new Promise((r) => setTimeout(r, 50))
  expect(s.incoming).toEqual([])
})

test('قطعی کوتاه پیام باز را از بین نمی‌برد ولی قطعی طولانی ثبت می‌شود', async () => {
  const s = await join('sec')
  await doctor.client.call('alert.send', { to: ['sec'], content: content() })
  await until(() => s.incoming.length === 1)
  s.client.stop()
  s.incoming = []
  s.connect()
  await until(() => s.incoming.length === 1, 'redelivery')
  s.client.stop()
  await until(() => doctor.status(0, 'sec').status === 'missed')
})

test('سناریو ۶: پیام فوری در صف جلوتر است', async () => {
  const s = await join('sec')
  for (const [text, urgent] of [['۱', false], ['۲', false], ['فوری', true]] as const) {
    await doctor.client.call('alert.send', { to: ['sec'], content: content({ text, urgent }) })
  }
  await until(() => s.incoming.length === 3)
  expect(s.incoming.map((x) => x.text)).toEqual(['فوری', '۱', '۲'])
})

test('پیام‌های یک میلی‌ثانیه هم به ترتیب ارسال در صف می‌مانند', async () => {
  const s = await join('sec')
  const texts = Array.from({ length: 12 }, (_, i) => String(i))
  await Promise.all(texts.map((text) => doctor.client.call('alert.send', { to: ['sec'], content: content({ text }) })))
  await until(() => s.incoming.length === 12)
  expect(s.incoming.map((x) => x.text)).toEqual(texts)
})

test('سناریو ۷: کارمند فقط با اجازه‌ی همان مدیر پیام می‌دهد', async () => {
  const s = await join('sec')
  const d2 = await join('doctor2', 'manager')
  const send = (to: string) => s.client.call('alert.send', { to: [to], content: content() })
  await expect(send('doctor')).rejects.toThrow('اجازه')
  await d2.client.call('access.set', { deviceId: 'sec', access: { respond: 'none', initiate: true } })
  await expect(send('doctor2')).rejects.toThrow('اجازه') // هنوز عضو تیمش نیست
  await d2.client.call('team.set', { bossId: 'doctor2', staffId: 'sec', on: true })
  await expect(send('doctor')).rejects.toThrow('اجازه')
  await send('doctor2')
  await until(() => d2.incoming.length === 1)
  // ناظر برای دکتر دوم، ولی نه برای دکتر اول
  await d2.client.call('alert.send', { to: ['sec'], content: content({ kind: 'reply' }) })
  await until(() => s.incoming.length === 1)
  expect(s.incoming[0].kind).toBe('read')
  await doctor.client.call('alert.send', { to: ['sec'], content: content({ kind: 'reply' }) })
  await until(() => s.incoming.length === 2)
  expect(s.incoming[1].kind).toBe('reply')
})

test('تیم‌ها: هر پزشک فقط به کارمندهای خودش پیام می‌دهد و منشی می‌تواند مشترک باشد', async () => {
  const d2 = await join('doctor2', 'manager')
  const a = await join('a')
  // کسی که قبول می‌کند، کارمند را به تیم خودش می‌آورد
  const b = new Peer('b').connect()
  await until(() => d2.state!.pending.length === 1)
  await d2.client.call('device.approve', { deviceId: 'b', level: 'staff' })
  await until(() => b.client.status.state === 'online')
  const everyone = (p: Peer, text: string) => p.client.call('alert.send', { to: [], content: content({ text }) })
  await everyone(doctor, 'از یک')
  await everyone(d2, 'از دو')
  await until(() => a.incoming.length === 1 && b.incoming.length === 1)
  expect([a.incoming[0].text, b.incoming[0].text]).toEqual(['از یک', 'از دو'])
  await expect(d2.client.call('alert.send', { to: ['a'], content: content() })).rejects.toThrow('اجازه')
  await expect(d2.client.call('chat.send', { to: 'a', text: 'سلام' })).rejects.toThrow('اجازه')
  // پزشک‌ها مستقیم به هم پیام می‌دهند، ولی «همه» شامل پزشک دیگر نیست
  expect(doctor.incoming).toEqual([])
  await d2.client.call('alert.send', { to: ['doctor'], content: content() })
  await until(() => doctor.incoming.length === 1)
  // منشی مشترک
  await expect(d2.client.call('team.set', { bossId: 'doctor', staffId: 'b', on: true })).rejects.toThrow('مدیر اصلی')
  await expect(a.client.call('team.set', { bossId: 'a', staffId: 'a', on: true })).rejects.toThrow('فقط کارمند')
  await doctor.client.call('team.set', { bossId: 'doctor2', staffId: 'a', on: true })
  await until(() => a.state!.self.bosses.length === 2)
  await everyone(d2, 'هر دو')
  await until(() => a.incoming.length === 2 && b.incoming.length === 2)
  // بیرون رفتن از تیم
  await d2.client.call('team.set', { bossId: 'doctor2', staffId: 'a', on: false })
  await expect(d2.client.call('alert.send', { to: ['a'], content: content() })).rejects.toThrow('اجازه')
})

test('تیم‌ها: منشیِ سیستم مرکزی که کارمند شود، خودش و تیمش به پزشک می‌رسند', async () => {
  // doctor اینجا نقش منشی‌ای را دارد که اول مدیر اصلی بوده
  await join('helper')
  const dr = await join('dr', 'owner')
  expect(dr.state!.devices.find((d) => d.id === 'helper')!.bosses).toEqual(['doctor'])
  await dr.client.call('device.update', { deviceId: 'doctor', name: 'منشی', title: 'منشی', level: 'staff' })
  await until(() => dr.state!.devices.every((d) => d.bosses.includes('dr')))
  // حذف پزشک هم کارمندش را بی‌تیم نمی‌گذارد
  const d2 = await join2(dr, 'd2', 'manager')
  await dr.client.call('team.set', { bossId: 'd2', staffId: 'helper', on: true })
  await dr.client.call('team.set', { bossId: 'dr', staffId: 'helper', on: false })
  await until(() => d2.state!.devices.find((d) => d.id === 'helper')!.bosses.join() === 'd2')
  await dr.client.call('device.remove', { deviceId: 'd2' })
  await until(() => dr.state!.devices.find((d) => d.id === 'helper')!.bosses.join() === 'dr')
})

test('ارتقا از نسخه‌ی بدون تیم: کارمندها برای همه‌ی مدیرها می‌مانند', () => {
  const dev = (id: string, level: Level) => ({ id, tokenHash: 'x', name: id, title: 'x', level })
  const old: HubData = {
    hubId: 'h', name: 'م', staffToStaff: false, access: {}, buttons: {},
    devices: [dev('o', 'owner'), dev('m', 'manager'), dev('s1', 'staff'), dev('s2', 'staff')]
  }
  new Hub({ data: old, ...cert, port: 0, save: () => {}, files, store, version: '1.1.0' })
  expect(old.teams).toEqual({ o: ['s1', 's2'], m: ['s1', 's2'] })
})

test('ارتباط کارمندها با هم با اجازه‌ی مدیر اصلی است', async () => {
  const [a, b] = [await join('a'), await join('b')]
  const send = () => a.client.call('alert.send', { to: ['b'], content: content() })
  await expect(send()).rejects.toThrow('اجازه')
  await doctor.client.call('workspace.update', { name: 'مطب', staffToStaff: true, retentionDays: 30 })
  await send()
  await until(() => b.incoming.length === 1)
})

test('کارمند و مدیر معمولی نمی‌توانند کار مدیر اصلی را بکنند', async () => {
  const s = await join('sec')
  const m = await join('mgr', 'manager')
  for (const p of [s, m]) {
    await expect(
      p.client.call('device.update', { deviceId: p.id, name: 'x', title: 'x', level: 'owner' })
    ).rejects.toThrow('مدیر اصلی')
    await expect(p.client.call('device.remove', { deviceId: 'doctor' })).rejects.toThrow()
  }
  // مدیر معمولی می‌تواند کارمند وصل کند، ولی نه مدیر؛ کارمند هیچ‌کدام
  const n = new Peer('new').connect()
  await until(() => m.state!.pending.length === 1)
  expect(s.state!.pending).toEqual([])
  await expect(s.client.call('device.approve', { deviceId: 'new', level: 'staff' })).rejects.toThrow('فقط مدیر')
  await expect(s.client.call('device.remove', { deviceId: 'new' })).rejects.toThrow()
  await expect(m.client.call('device.approve', { deviceId: 'new', level: 'owner' })).rejects.toThrow('مدیر اصلی')
  await m.client.call('device.approve', { deviceId: 'new', level: 'staff' })
  await until(() => n.client.status.state === 'online')
  await expect(
    s.client.call('access.set', { deviceId: 's', access: { respond: 'reply', initiate: true } })
  ).rejects.toThrow('فقط مدیر')
  await expect(doctor.client.call('device.remove', { deviceId: 'doctor' })).rejects.toThrow('حداقل')
  await expect(
    doctor.client.call('device.update', { deviceId: 'doctor', name: 'x', title: 'x', level: 'staff' })
  ).rejects.toThrow('حداقل')
})

test('سیستم جدید تا تأیید نشود چیزی نمی‌بیند و کد دو طرف یکی است', async () => {
  const p = new Peer('new').connect()
  await until(() => p.client.status.state === 'pending')
  await until(() => doctor.state!.pending.length === 1)
  expect(p.client.status).toEqual({ state: 'pending', code: doctor.state!.pending[0].code })
  expect(p.state).toBeUndefined()
  await expect(p.client.call('alert.send', { to: [], content: content() })).rejects.toThrow()
  await doctor.client.call('device.remove', { deviceId: 'new' })
  await until(() => p.client.status.state === 'denied')
})

test('سیستم ردشده بدون راه‌اندازی دوباره درخواست می‌دهد و بعد از تأیید همیشه خودکار وصل است', async () => {
  const p = new Peer('new').connect()
  await until(() => doctor.state!.pending.length === 1)
  await doctor.client.call('device.remove', { deviceId: 'new' })
  await until(() => p.client.status.state === 'denied')
  p.client.restart()
  await until(() => doctor.state!.pending.length === 1)
  await doctor.client.call('device.approve', { deviceId: 'new', level: 'staff' })
  await until(() => p.client.status.state === 'online')
  p.client.stop()
  await until(() => !doctor.state!.devices.find((d) => d.id === 'new')!.online)
  p.connect()
  await until(() => p.client.status.state === 'online')
  expect(doctor.state!.pending).toEqual([])
})

test('توکن اشتباه، گواهی اشتباه، مرورگر و پیام خراب رد می‌شوند', async () => {
  await join('sec')
  const thief = new Peer('sec').connect()
  await until(() => thief.client.status.state === 'denied')
  expect(thief.client.status).toEqual({ state: 'denied', reason: 'auth' })

  const other = await makeCert()
  const wary = new Peer('wary').connect({ fingerprint: other.fingerprint })
  await until(() => wary.client.status.state === 'denied')
  expect(wary.client.status).toEqual({ state: 'denied', reason: 'fingerprint' })
  expect(doctor.state!.pending).toEqual([])

  const closed = (opts: object, first?: string) =>
    new Promise<void>((resolve) => {
      const ws = new WebSocket(`wss://127.0.0.1:${hub.port}`, { rejectUnauthorized: false, ...opts })
      ws.on('open', () => first && ws.send(first))
      ws.on('error', () => {})
      ws.on('close', () => resolve())
    })
  await closed({ origin: 'https://evil.example' })
  await closed({}, '{"t":"req"}')
})

test('حذف سیستم فوراً دسترسی‌اش را قطع می‌کند', async () => {
  const s = await join('sec')
  await doctor.client.call('device.remove', { deviceId: 'sec' })
  await until(() => s.client.status.state === 'denied')
  expect(data.devices.map((d) => d.id)).toEqual(['doctor'])
})

test('لغو پیام، دکمه‌ها و محدودیت تعداد درخواست', async () => {
  const s = await join('sec')
  expect(doctor.state!.buttons.length).toBe(3)
  await doctor.client.call('button.save', { ...content(), id: 'b1', title: 'چای', to: ['sec'] })
  await until(() => doctor.state!.buttons.length === 4)
  const { alertId } = (await doctor.client.call('alert.send', { to: ['sec'], content: content() })) as { alertId: string }
  await until(() => s.incoming.length === 1)
  await expect(s.client.call('alert.cancel', { alertId })).rejects.toThrow()
  await doctor.client.call('alert.cancel', { alertId })
  await until(() => s.incoming.length === 0)
  const many = await Promise.allSettled(
    Array.from({ length: 60 }, () => s.client.call('alert.seen', { alertId }))
  )
  expect(many.some((r) => r.status === 'rejected' && /زیاده/.test(String(r.reason)))).toBe(true)
})

test('پیام صوتی فقط به گیرنده می‌رسد و بعد از بسته شدن پاک می‌شود', async () => {
  const [a, b] = [await join('a'), await join('b')]
  const data = Buffer.alloc(200_000, 7).toString('base64')
  const { audioId } = (await doctor.client.call('voice.put', { mime: 'audio/webm', data })) as { audioId: string }
  const voice = { audioId, seconds: 5, autoplay: true }
  await expect(b.client.call('audio.get', { audioId })).rejects.toThrow('در دسترس')
  await doctor.client.call('alert.send', { to: ['a'], content: content({ voice }) })
  await until(() => a.incoming.length === 1)
  expect(a.incoming[0].voice).toEqual(voice)
  expect(await a.client.call('audio.get', { audioId })).toEqual({ mime: 'audio/webm', data })
  await expect(b.client.call('audio.get', { audioId })).rejects.toThrow('در دسترس')
  // یک صدا را نمی‌شود دوباره یا از طرف کس دیگری فرستاد
  await expect(doctor.client.call('alert.send', { to: ['b'], content: content({ voice }) })).rejects.toThrow('ضبط')
  await a.client.call('alert.seen', { alertId: a.incoming[0].id })
  await expect(a.client.call('audio.get', { audioId })).rejects.toThrow('در دسترس')
  await expect(doctor.client.call('voice.put', { mime: 'audio/webm', data: '<x>' })).rejects.toThrow()
})

test('صدای دلخواه را فقط مدیر اضافه و فقط صاحبش یا مدیر اصلی حذف می‌کند', async () => {
  const s = await join('sec')
  const m = await join('mgr', 'manager')
  const sound = { name: 'زنگ مطب', mime: 'audio/mpeg' as const, data: 'AAAA' }
  await expect(s.client.call('sound.add', sound)).rejects.toThrow('مدیر')
  await doctor.client.call('sound.add', sound)
  await until(() => m.state!.sounds.length === 1)
  const { id } = m.state!.sounds[0]
  expect(await s.client.call('audio.get', { audioId: id })).toEqual({ mime: 'audio/mpeg', data: 'AAAA' })
  await expect(m.client.call('sound.delete', { id })).rejects.toThrow('دیگه')
  await doctor.client.call('sound.delete', { id })
  await until(() => s.state!.sounds.length === 0)
  expect(disk.size).toBe(0)
})

test('چت: کارمند بدون اجازه‌ی شروع فقط جواب مدیر را می‌دهد', async () => {
  const s = await join('sec')
  const other = await join('other')
  const say = (p: Peer, to: string, text: string) => p.client.call('chat.send', { to, text })
  await expect(say(s, 'doctor', 'سلام')).rejects.toThrow('اجازه')
  await say(doctor, 'sec', 'پرونده آماده‌ست؟')
  await until(() => s.chats.length === 1)
  await until(() => s.state!.chats.doctor?.unread === 1)
  await say(s, 'doctor', 'بله')
  await until(() => doctor.chats.length === 2)
  await s.client.call('chat.seen', { with: 'doctor' })
  await until(() => s.state!.chats.doctor.unread === 0)
  await expect(say(s, 'other', 'سلام')).rejects.toThrow('اجازه')
  // نفر سوم نه پیام زنده می‌گیرد و نه از فهرست چیزی می‌بیند
  expect(other.chats).toEqual([])
  expect(await other.client.call('chat.list', { with: 'doctor' })).toEqual([])
  const list = (await s.client.call('chat.list', { with: 'doctor' })) as ChatMessage[]
  expect(list.map((m) => m.text)).toEqual(['پرونده آماده‌ست؟', 'بله'])
  await doctor.client.call('access.set', { deviceId: 'sec', access: { respond: 'none', initiate: false } })
  await expect(say(s, 'doctor', 'باز هم')).rejects.toThrow('اجازه')
})

test('تاریخچه: هر کس فقط پیام‌های خودش، بدون متن محرمانه', async () => {
  const [a, b, c] = [await join('a'), await join('b'), await join('c')]
  await doctor.client.call('alert.send', { to: ['a', 'b'], content: content({ text: 'معمولی' }) })
  await until(() => a.incoming.length === 1)
  await a.client.call('alert.respond', { alertId: a.incoming[0].id, action: 'اومدم' })
  await doctor.client.call('alert.send', { to: ['a'], content: content({ text: 'راز', kind: 'reply', private: true }) })
  await until(() => a.incoming.length === 1)
  expect(a.incoming[0].private).toBe(true)
  await a.client.call('alert.respond', { alertId: a.incoming[0].id, text: 'جواب راز' })
  const list = async (p: Peer) => (await p.client.call('history.list', {})) as HistoryItem[]
  const mine = await list(doctor)
  expect(mine).toHaveLength(2)
  expect(JSON.stringify(mine)).not.toContain('راز')
  const forB = await list(b)
  expect(forB).toHaveLength(1)
  expect(forB[0].recipients.map((r) => r.deviceId)).toEqual(['b'])
  expect(await list(c)).toEqual([])
  await expect(a.client.call('history.clear', {})).rejects.toThrow('مدیر اصلی')
  await doctor.client.call('history.clear', {})
  expect(await list(doctor)).toEqual([])
})

test('پیام‌های قدیمی‌تر از مهلت نگه‌داری پاک می‌شوند', () => {
  const st = new Store(':memory:')
  st.addChat('x', 'y', 'سلام')
  st.purge(Date.now() - 86_400_000)
  expect(st.chat('x', 'y')).toHaveLength(1)
  st.purge(Date.now() + 1)
  expect(st.chat('x', 'y')).toHaveLength(0)
  st.close()
})

test('مزاحم نشو: پیام عادی منتظر می‌ماند و فوری رد می‌شود', async () => {
  const s = await join('sec')
  await doctor.client.call('access.set', { deviceId: 'sec', access: { respond: 'reply', initiate: true } })
  await expect(s.client.call('self.dnd', { on: true })).rejects.toThrow('مدیر')
  await doctor.client.call('self.dnd', { on: true })
  await until(() => s.state!.devices.find((d) => d.id === 'doctor')!.dnd)
  await s.client.call('alert.send', { to: ['doctor'], content: content({ text: 'عادی' }) })
  await s.client.call('alert.send', { to: ['doctor'], content: content({ text: 'فوری', urgent: true }) })
  await until(() => doctor.incoming.length === 1)
  expect(doctor.incoming[0].text).toBe('فوری')
  await doctor.client.call('self.dnd', { on: false })
  await until(() => doctor.incoming.length === 2)
})

test('آپدیت فقط به سیستم تأییدشده و فقط از سیستم مرکزی واقعی می‌رسد', async () => {
  const dir = mkdtempSync(joinPath(tmpdir(), 'neda-test-'))
  try {
    const s = await join('sec')
    const setup = joinPath(dir, 'setup.exe')
    const bytes = randomBytes(3_000_000)
    writeFileSync(setup, bytes)
    const dest = joinPath(dir, 'got', 'new.exe')
    const get = (o = {}) =>
      downloadUpdate({ host: '127.0.0.1', port: hub.port, fingerprint: cert.fingerprint, deviceId: 'sec', token: s.token, dest, ...o })
    await expect(get()).rejects.toThrow('نداد')
    hub.setInstaller((await readInstaller(setup))!)
    await until(() => s.state!.hub.installer)
    expect(s.state!.hub.version).toBe('1.2.0')
    await expect(get({ token: 'x'.repeat(64) })).rejects.toThrow('نداد')
    await expect(get({ fingerprint: 'AA:BB' })).rejects.toThrow('قبلی نیست')
    expect(existsSync(dest)).toBe(false)
    let last = 0
    await get({ onProgress: (n: number) => (last = n) })
    expect(last).toBe(100)
    expect(readFileSync(dest).equals(bytes)).toBe(true)
    // فایلی که بعد از محاسبه‌ی اثر انگشت عوض شده پذیرفته نمی‌شود
    writeFileSync(setup, randomBytes(3_000_000))
    rmSync(dest)
    await expect(get()).rejects.toThrow('ناقص')
    expect(existsSync(dest)).toBe(false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('مقایسه‌ی نسخه‌ها', () => {
  expect(isNewer('0.10.0', '0.9.9')).toBe(true)
  expect(isNewer('1.0.0', '1.0.0')).toBe(false)
  expect(isNewer('0.4.0', '0.4.1')).toBe(false)
})

test('پیدا کردن خودکار سیستم مرکزی', async () => {
  const r = startResponder(() => ({ hubId: 'h1', name: 'مطب', port: 1234 }), 47899)
  await new Promise<void>((ok) => r.once('listening', ok))
  const found = await findHubs(400, 47899)
  r.close()
  expect(found).toHaveLength(1)
  expect(found[0]).toMatchObject({ hubId: 'h1', name: 'مطب', port: 1234 })
})
