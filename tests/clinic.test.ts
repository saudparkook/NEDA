// شبیه‌سازی یک مطب: دو پزشک و شش کارمند، هر کدام پشت «کابل» جدا با تأخیر و قطعی.
import { X509Certificate, randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { connect, createServer, type Server, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generate } from 'selfsigned'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { HubClient } from '../src/main/client'
import { findHubs, startResponder } from '../src/main/discovery'
import { Hub, hashToken, type HubData } from '../src/main/hub'
import { Store } from '../src/main/store'
import type { AlertContent, HistoryItem, IncomingAlert, Snapshot } from '../src/shared/protocol'

const UDP = 47898
const until = async (ok: () => boolean, what: string, ms = 8000): Promise<void> => {
  const end = Date.now() + ms
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timeout: ${what}`)
    await new Promise((r) => setTimeout(r, 5))
  }
}

/** کابل شبکه: داده را با تأخیر رد می‌کند و می‌شود آن را کشید (بدون خبر دادن به دو طرف) */
class Cable {
  private server!: Server
  private readonly sockets = new Set<Socket>()
  private pulled = false
  port = 0
  constructor(private readonly target: () => number, private readonly delay: number) {}
  async start(): Promise<this> {
    this.server = createServer((a) => {
      if (this.pulled) return void a.destroy()
      const b = connect(this.target(), '127.0.0.1')
      for (const [x, y] of [[a, b], [b, a]]) {
        this.sockets.add(x)
        x.on('data', (d) => setTimeout(() => this.pulled || y.destroyed || y.write(d), this.delay))
        x.on('error', () => {})
        x.on('close', () => {
          this.sockets.delete(x)
          if (!this.pulled) y.destroy()
        })
      }
    })
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r))
    this.port = (this.server.address() as { port: number }).port
    return this
  }
  pull(): void {
    this.pulled = true
  }
  plug(): void {
    for (const s of this.sockets) s.destroy()
    this.pulled = false
  }
  stop(): void {
    for (const s of this.sockets) s.destroy()
    this.server.close()
  }
}

const dir = mkdtempSync(join(tmpdir(), 'neda-clinic-'))
const token = (): string => randomBytes(32).toString('hex')
let cert: { cert: string; key: string; fingerprint: string }
let data: HubData
let hub: Hub
let store: Store
let responder: ReturnType<typeof startResponder>

async function powerOn(): Promise<void> {
  store = new Store(join(dir, 'neda.db'))
  hub = new Hub({
    data: structuredClone(data), ...cert, port: 0, host: '127.0.0.1', version: '1.0.0', store, graceMs: 1000,
    save: (d) => (data = structuredClone(d)),
    files: { read: () => '', write: () => {}, remove: () => {} }
  })
  await hub.start()
  const h = hub
  responder = startResponder(() => ({ ...h.info, port: h.port }), UDP, '127.0.0.1')
}
async function powerOff(): Promise<void> {
  responder.close()
  await hub.stop()
  store.close()
}

class Pc {
  state?: Snapshot
  incoming: IncomingAlert[] = []
  seen = new Set<string>()
  onAlert?: (a: IncomingAlert) => void
  cable!: Cable
  client!: HubClient
  constructor(readonly id: string, readonly token: string, readonly delay: number) {}
  async on(): Promise<void> {
    this.cable = await new Cable(() => hub.port, this.delay).start()
    this.client = new HubClient(
      { deviceId: this.id, token: this.token, name: this.id, title: 'x' },
      { host: '127.0.0.1', port: this.cable.port, fingerprint: cert.fingerprint }
    )
    this.client.on('state', (s) => (this.state = s))
    this.client.on('incoming', (list) => {
      this.incoming = list
      for (const a of list) {
        if (this.seen.has(a.id)) continue
        this.seen.add(a.id)
        this.onAlert?.(a)
      }
    })
    this.client.start()
  }
  get online(): boolean {
    return this.client.status.state === 'online'
  }
}
const content = (o: Partial<AlertContent> = {}): AlertContent => ({
  text: 'بیا داخل', color: 'blue', sound: 'chime', kind: 'action', actions: ['اومدم', 'صبر کن'],
  urgent: false, private: false, stopOnFirst: false, repeatSec: 0, timeoutSec: 0, ...o
})

const doctors = [new Pc('dr1', token(), 8), new Pc('dr2', token(), 15)]
const staff = [2, 5, 10, 20, 40, 60].map((d, i) => new Pc(`staff${i + 1}`, token(), d))
const all = [...doctors, ...staff]

beforeAll(async () => {
  const p = await generate([{ name: 'commonName', value: 'Neda' }], { keyType: 'ec', curve: 'P-256' })
  cert = { cert: p.cert, key: p.private, fingerprint: new X509Certificate(p.cert).fingerprint256 }
  data = {
    hubId: 'clinic', name: 'مطب', staffToStaff: false, access: {}, buttons: {},
    devices: all.map((d, i) => ({
      id: d.id, name: d.id, title: 'x', tokenHash: hashToken(d.token), level: i === 0 ? 'owner' : i === 1 ? 'manager' : 'staff'
    }))
  }
  await powerOn()
  await Promise.all(all.map((d) => d.on()))
  await until(() => all.every((d) => d.online), 'all eight online')
})
afterAll(async () => {
  for (const d of all) {
    d.client.stop()
    d.cable.stop()
  }
  await powerOff()
  rmSync(dir, { recursive: true, force: true })
})

test('ساعت شلوغی: دو پزشک هم‌زمان، بدون گم شدن یا قاطی شدن پیام', async () => {
  const sentAt = new Map<string, number>()
  const delays: number[] = []
  const wrong: string[] = []
  for (const s of staff) {
    s.onAlert = (a) => {
      delays.push(Date.now() - sentAt.get(a.text)!)
      if (!a.text.includes(`→${s.id};`)) wrong.push(`${s.id}: ${a.text}`)
      void s.client.call('alert.respond', { alertId: a.id, action: 'اومدم' })
    }
  }
  const rounds = 15
  await Promise.all(
    doctors.map(async (d) => {
      for (let i = 0; i < rounds; i++) {
        const to = [staff[i % 6], staff[(i + 1) % 6]]
        const text = `${d.id}-${i} ${to.map((s) => `→${s.id};`).join('')}`
        sentAt.set(text, Date.now())
        await d.client.call('alert.send', { to: to.map((s) => s.id), content: content({ text }) })
        await new Promise((r) => setTimeout(r, 60))
      }
    })
  )
  const answered = (d: Pc): boolean =>
    d.state!.sent.length === rounds && d.state!.sent.every((a) => a.recipients.every((r) => r.status === 'answered'))
  await until(() => doctors.every(answered), 'every alert answered')
  for (const s of staff) s.onAlert = undefined
  expect(wrong).toEqual([])
  expect(delays).toHaveLength(rounds * 2 * 2)
  delays.sort((a, b) => a - b)
  console.log(`alerts: ${delays.length}, median ${delays[delays.length >> 1]}ms, slowest ${delays.at(-1)}ms`)
  expect(delays.at(-1)).toBeLessThan(1000)
})

test('کشیدن کابل: پزشک خبردار می‌شود و با وصل شدن کابل خودش برمی‌گردد', async () => {
  const [dr] = doctors
  const s = staff[2]
  s.cable.pull()
  await dr.client.call('alert.send', { to: [s.id], content: content({ text: 'وسط قطعی' }) })
  const began = Date.now()
  await until(() => dr.state!.sent[0].recipients[0].status === 'missed', 'doctor told about the cut', 20_000)
  console.log(`cable cut noticed after ${((Date.now() - began) / 1000).toFixed(1)}s`)
  await until(() => !s.online, 'client notices the cut', 20_000)
  s.cable.plug()
  const back = Date.now()
  await until(() => s.online, 'back online', 15_000)
  console.log(`back online after ${((Date.now() - back) / 1000).toFixed(1)}s`)
  // پیام دوران قطعی دیگر با تأخیر پخش نمی‌شود
  expect(s.incoming).toEqual([])
}, 60_000)

test('ری‌استارت سیستم مرکزی: همه خودکار برمی‌گردند و داده‌ها می‌مانند', async () => {
  await doctors[0].client.call('access.set', { deviceId: 'staff1', access: { respond: 'reply', initiate: true } })
  await doctors[0].client.call('chat.send', { to: 'staff1', text: 'قبل از قطع برق' })
  const before = (await doctors[0].client.call('history.list', {})) as HistoryItem[]
  await powerOff()
  await until(() => all.every((d) => !d.online), 'everyone sees the outage')
  await powerOn()
  const began = Date.now()
  await until(() => all.every((d) => d.online), 'everyone back', 25_000)
  console.log(`all eight back ${((Date.now() - began) / 1000).toFixed(1)}s after the hub returned`)
  expect(doctors[0].state!.pending).toEqual([])
  expect(doctors[0].state!.access.staff1.initiate).toBe(true)
  await until(() => staff[0].state?.chats.dr1?.unread === 1, 'chat kept')
  expect(await doctors[0].client.call('history.list', {})).toEqual(before)
}, 60_000)

test('عوض شدن آدرس سیستم مرکزی: کلاینت دوباره پیدایش می‌کند', async () => {
  const client = new HubClient(
    { deviceId: 'staff6', token: staff[5].token, name: 'x', title: 'x' },
    // آدرس قدیمی که دیگر کسی پشتش نیست
    { host: '127.0.0.1', port: 9, fingerprint: cert.fingerprint },
    async () => (await findHubs(300, UDP)).find((h) => h.hubId === 'clinic')
  )
  staff[5].client.stop()
  client.start()
  try {
    await until(() => client.status.state === 'online', 'found at the new address', 20_000)
  } finally {
    client.stop()
  }
}, 30_000)
