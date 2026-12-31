// سیستم مرکزی: تنها جایی که دسترسی‌ها بررسی و پیام‌ها پخش می‌شوند.
// عمداً به Electron وابسته نیست تا بشود جداگانه تستش کرد.
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { createReadStream } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createServer, type Server } from 'node:https'
import type { AddressInfo } from 'node:net'
import { WebSocketServer, type WebSocket } from 'ws'
import {
  DEFAULT_ACCESS,
  DEFAULT_ACTIONS,
  PROTOCOL_VERSION,
  helloSchema,
  isBoss,
  methods,
  requestSchema,
  type Access,
  type AlertButton,
  type AlertContent,
  type AlertKind,
  type AudioFile,
  type AudioType,
  type DeviceView,
  type HubVersion,
  type IncomingAlert,
  type Level,
  type Method,
  type Params,
  type RecipientStatus,
  type RetentionDays,
  type ServerMessage,
  type Snapshot
} from '../shared/protocol'
import { pairingCode } from './pairing'
import { starterButtons } from './starter'
import type { Store } from './store'
import type { Installer } from './update'

export interface HubDevice {
  id: string
  tokenHash: string
  name: string
  title: string
  level: Level
}
export interface HubData {
  hubId: string
  name: string
  staffToStaff: boolean
  devices: HubDevice[]
  /** managerId -> staffId -> access */
  access: Record<string, Record<string, Access>>
  buttons: Record<string, AlertButton[]>
  sounds?: StoredSound[]
  retentionDays?: RetentionDays
  /** managerId -> staffIds */
  teams?: Record<string, string[]>
}
export interface StoredSound {
  id: string
  name: string
  mime: AudioType
  by: string
}
/** جای نگه‌داری فایل صداهای دلخواه */
export interface SoundFiles {
  read(id: string): string
  write(id: string, base64: string): void
  remove(id: string): void
}
export interface HubOptions {
  data: HubData
  cert: string
  key: string
  fingerprint: string
  port: number
  /** خالی یعنی همه‌ی کارت‌های شبکه */
  host?: string
  save: (data: HubData) => void
  files: SoundFiles
  store: Store
  version: string
  /** مهلت برگشتن سیستمی که وسط یک پیام قطع شده */
  graceMs?: number
}

interface Recipient {
  deviceId: string
  name: string
  status: RecipientStatus
  answer?: string
  late: boolean
  at: number
}
interface LiveAlert {
  id: string
  at: number
  from: string
  content: AlertContent
  recipients: Recipient[]
  timer?: NodeJS.Timeout
}
interface Voice extends AudioFile {
  by: string
  /** پیامی که این صدا را با خود دارد */
  alertId?: string
}
interface Pending {
  ws: WebSocket
  device: HubDevice
  code: string
}

/** خطایی که متنش به کاربر نشان داده می‌شود */
class UserError extends Error {}

const MAX_ALERTS = 200
const MAX_PENDING = 20
const MAX_SOUNDS = 30
const MAX_DOWNLOADS = 3
/** صداهای ضبط‌شده‌ای که هر سیستم فرستاده ولی هنوز به پیامی وصل نکرده */
const MAX_LOOSE_VOICES = 3
const RATE = { count: 40, windowMs: 10_000 }

export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex')
const sameHash = (a: string, b: string): boolean =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const isOpen = (r: Recipient): boolean => r.status === 'sent' || r.status === 'delivered'

export class Hub {
  private readonly opts: HubOptions
  private readonly data: HubData
  private server?: Server
  private wss?: WebSocketServer
  private readonly online = new Map<string, WebSocket>()
  private readonly pending = new Map<string, Pending>()
  private readonly grace = new Map<string, NodeJS.Timeout>()
  private alerts: LiveAlert[] = []
  private readonly voices = new Map<string, Voice>()
  private readonly dnd = new Set<string>()
  private stopping = false
  private downloads = 0
  private installer?: Installer
  private purgeTimer?: NodeJS.Timeout

  constructor(opts: HubOptions) {
    this.opts = opts
    this.data = opts.data
    for (const d of this.data.devices) this.seedButtons(d)
    // نسخه‌های قبل از 1.1 تیم نداشتند و هر کارمند برای همه‌ی مدیرها بود؛ همان می‌ماند
    if (!this.data.teams) {
      const staff = this.data.devices.filter((d) => !isBoss(d.level)).map((d) => d.id)
      this.data.teams = Object.fromEntries(
        this.data.devices.filter((d) => isBoss(d.level)).map((d) => [d.id, [...staff]])
      )
    }
  }

  get port(): number {
    return (this.server?.address() as AddressInfo).port
  }
  get info(): { hubId: string; name: string } {
    return { hubId: this.data.hubId, name: this.data.name }
  }

  async start(): Promise<void> {
    this.purge()
    this.purgeTimer = setInterval(() => this.purge(), 3_600_000)
    this.server = createServer({
      cert: this.opts.cert,
      key: this.opts.key,
      minVersion: 'TLSv1.3'
    }, (req, res) => this.serveUpdate(req, res))
    this.wss = new WebSocketServer({ server: this.server, maxPayload: 1.5 * 1024 * 1024 })
    this.wss.on('connection', (ws, req) => {
      // مرورگرها همیشه Origin می‌فرستند؛ برنامه‌ی خودمان نه.
      if (req.headers.origin) return ws.terminate()
      this.accept(ws)
    })
    const server = this.server
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      this.wss!.once('error', reject)
      server.listen({ port: this.opts.port, host: this.opts.host }, () => {
        server.off('error', reject)
        resolve()
      })
    })
    const beat = setInterval(() => {
      for (const ws of this.wss!.clients) {
        const c = ws as WebSocket & { alive?: boolean }
        if (c.alive === false) ws.terminate()
        else {
          c.alive = false
          ws.ping()
        }
      }
    }, 5000)
    this.wss.on('close', () => clearInterval(beat))
  }

  async stop(): Promise<void> {
    this.stopping = true
    clearInterval(this.purgeTimer)
    for (const a of this.alerts) clearTimeout(a.timer)
    for (const t of this.grace.values()) clearTimeout(t)
    this.grace.clear()
    for (const ws of this.wss?.clients ?? []) ws.terminate()
    await new Promise<void>((r) => (this.wss ? this.wss.close(() => r()) : r()))
    this.server?.closeAllConnections()
    await new Promise<void>((r) => (this.server ? this.server.close(() => r()) : r()))
  }

  /** فایل نصب همین نسخه؛ از این به بعد سیستم‌های قدیمی‌تر می‌توانند بگیرندش */
  setInstaller(installer: Installer): void {
    this.installer = installer
    this.broadcast()
  }

  private hubVersion(): HubVersion {
    return { version: this.opts.version, installer: !!this.installer }
  }

  private serveUpdate(req: IncomingMessage, res: ServerResponse): void {
    const refuse = (code: number): void => void res.writeHead(code, { connection: 'close' }).end()
    const { 'x-neda-device': id, 'x-neda-token': token } = req.headers
    const known = this.data.devices.find((d) => d.id === id)
    if (req.method !== 'GET' || req.url !== '/update' || !this.installer) return refuse(404)
    if (!known || typeof token !== 'string' || !sameHash(known.tokenHash, hashToken(token))) return refuse(403)
    if (this.downloads >= MAX_DOWNLOADS) return refuse(503)
    this.downloads++
    res.once('close', () => this.downloads--)
    res.writeHead(200, {
      'content-type': 'application/octet-stream',
      'content-length': this.installer.size,
      'x-neda-sha256': this.installer.sha256,
      connection: 'close'
    })
    const file = createReadStream(this.installer.path)
    file.on('error', () => res.destroy())
    res.once('close', () => file.destroy())
    file.pipe(res)
  }

  // ---------- اتصال ----------

  private accept(ws: WebSocket): void {
    const c = ws as WebSocket & { alive?: boolean }
    c.alive = true
    ws.on('pong', () => (c.alive = true))
    ws.on('error', () => ws.terminate())
    const helloTimer = setTimeout(() => ws.terminate(), 5000)
    ws.once('close', () => clearTimeout(helloTimer))
    ws.once('message', (raw) => {
      clearTimeout(helloTimer)
      const hello = helloSchema.safeParse(parseJson(raw.toString()))
      if (!hello.success) return ws.terminate()
      const { v, deviceId, token, name, title } = hello.data
      if (v !== PROTOCOL_VERSION) return this.deny(ws, 'version')
      const tokenHash = hashToken(token)
      const known = this.data.devices.find((d) => d.id === deviceId)
      if (known) {
        if (!sameHash(known.tokenHash, tokenHash)) return this.deny(ws, 'auth')
        return this.attach(ws, known)
      }
      this.queue(ws, { id: deviceId, tokenHash, name, title, level: 'staff' }, token)
    })
  }

  private queue(ws: WebSocket, device: HubDevice, token: string): void {
    const old = this.pending.get(device.id)
    if (old && !sameHash(old.device.tokenHash, device.tokenHash)) return this.deny(ws, 'auth')
    if (!old && this.pending.size >= MAX_PENDING) return this.deny(ws, 'busy')
    old?.ws.terminate()
    const code = pairingCode(this.opts.fingerprint, device.id, token)
    this.pending.set(device.id, { ws, device, code })
    send(ws, { t: 'pending', code })
    ws.once('close', () => {
      if (this.pending.get(device.id)?.ws === ws) {
        this.pending.delete(device.id)
        this.broadcast()
      }
    })
    this.broadcast()
  }

  private attach(ws: WebSocket, device: HubDevice): void {
    const old = this.online.get(device.id)
    this.online.set(device.id, ws)
    old?.terminate()
    clearTimeout(this.grace.get(device.id))
    this.grace.delete(device.id)

    let windowStart = Date.now()
    let count = 0
    ws.on('message', (raw) => {
      const req = requestSchema.safeParse(parseJson(raw.toString()))
      if (!req.success) return ws.terminate()
      const { id, method, params } = req.data
      if (Date.now() - windowStart > RATE.windowMs) {
        windowStart = Date.now()
        count = 0
      }
      if (++count > RATE.count) {
        return send(ws, { t: 'res', id, ok: false, error: 'تعداد درخواست‌ها زیاده؛ چند ثانیه صبر کن.' })
      }
      try {
        // نقش هر بار از نو خوانده می‌شود تا تغییر دسترسی فوراً اثر کند.
        const me = this.data.devices.find((d) => d.id === device.id)
        if (!me) return this.deny(ws, 'removed')
        const data = this.handle(me, method, params)
        send(ws, { t: 'res', id, ok: true, data })
      } catch (e) {
        const error = e instanceof UserError ? e.message : 'خطای داخلی سیستم مرکزی'
        if (!(e instanceof UserError)) console.error('[hub]', method, e)
        send(ws, { t: 'res', id, ok: false, error })
      }
    })
    ws.once('close', () => {
      // موقع خاموش شدن، تایمر تازه‌ای نباید بعد از بسته شدن فایل داده کار کند
      if (this.stopping || this.online.get(device.id) !== ws) return
      this.online.delete(device.id)
      this.grace.set(
        device.id,
        setTimeout(() => this.markGone(device.id), this.opts.graceMs ?? 15_000)
      )
      this.broadcast()
    })
    this.broadcast()
    this.pushIncoming(device.id)
  }

  private deny(ws: WebSocket, reason: 'removed' | 'version' | 'auth' | 'busy'): void {
    send(ws, { t: 'denied', reason, hub: this.hubVersion() })
    ws.close()
  }

  private markGone(deviceId: string): void {
    this.grace.delete(deviceId)
    for (const a of this.alerts) {
      const r = a.recipients.find((x) => x.deviceId === deviceId)
      if (!r || !isOpen(r)) continue
      setStatus(r, 'missed')
      this.settle(a)
      this.record(a)
    }
    this.broadcast()
  }

  // ---------- دسترسی‌ها ----------

  private accessOf(managerId: string, staffId: string): Access {
    return this.data.access[managerId]?.[staffId] ?? DEFAULT_ACCESS
  }

  private inTeam(bossId: string, staffId: string): boolean {
    return !!this.data.teams![bossId]?.includes(staffId)
  }

  private joinTeam(bossId: string, staffId: string): void {
    if (!this.inTeam(bossId, staffId)) (this.data.teams![bossId] ??= []).push(staffId)
  }

  /** تیم مدیری که رفته را می‌بندد؛ کارمندی که دیگر تیمی ندارد به تیم جانشین می‌رود */
  private dissolveTeam(bossId: string, heirId: string): void {
    const teams = this.data.teams!
    const members = teams[bossId] ?? []
    delete teams[bossId]
    for (const id of members) {
      if (!Object.values(teams).some((t) => t.includes(id))) this.joinTeam(heirId, id)
    }
  }

  private canSend(from: HubDevice, to: HubDevice): boolean {
    if (from.id === to.id) return false
    if (isBoss(from.level)) return isBoss(to.level) || this.inTeam(from.id, to.id)
    if (isBoss(to.level)) return this.inTeam(to.id, from.id) && this.accessOf(to.id, from.id).initiate
    return this.data.staffToStaff
  }

  /** کارمندی که اجازه‌ی شروع ندارد، فقط می‌تواند جواب چت مدیر را بدهد */
  private canChat(from: HubDevice, to: HubDevice): boolean {
    if (this.canSend(from, to)) return true
    return (
      !isBoss(from.level) &&
      isBoss(to.level) &&
      this.inTeam(to.id, from.id) &&
      this.accessOf(to.id, from.id).respond === 'reply' &&
      this.opts.store.hasChatFrom(to.id, from.id)
    )
  }

  /** نوع پیام بعد از اعمال اجازه‌ای که فرستنده به این گیرنده داده */
  private effectiveKind(a: LiveAlert, deviceId: string): AlertKind {
    const from = this.data.devices.find((d) => d.id === a.from)
    const to = this.data.devices.find((d) => d.id === deviceId)
    if (!from || !to) return 'read'
    if (!isBoss(from.level) || isBoss(to.level)) return a.content.kind
    const { respond } = this.accessOf(from.id, to.id)
    if (respond === 'none') return 'read'
    if (respond === 'ack' && a.content.kind === 'reply') return 'action'
    return a.content.kind
  }

  private actionsFor(a: LiveAlert, kind: AlertKind): string[] {
    if (kind === 'read') return []
    if (kind === 'action' && a.content.actions.length === 0) return DEFAULT_ACTIONS
    return a.content.actions
  }

  // ---------- درخواست‌ها ----------

  private handle(me: HubDevice, method: string, raw: unknown): unknown {
    if (!Object.hasOwn(methods, method)) throw new UserError('این درخواست شناخته‌شده نیست.')
    const parsed = methods[method as Method].safeParse(raw)
    if (!parsed.success) throw new UserError('اطلاعات واردشده درست نیست.')
    const p = parsed.data as never
    switch (method as Method) {
      case 'alert.send':
        return this.sendAlert(me, p)
      case 'alert.delivered':
        return this.markDelivered(me, p)
      case 'alert.seen':
        return this.markSeen(me, p)
      case 'alert.respond':
        return this.respond(me, p)
      case 'alert.cancel':
        return this.cancel(me, p)
      case 'voice.put':
        return this.putVoice(me, p)
      case 'audio.get':
        return this.getAudio(me, p)
      case 'sound.add':
        return this.addSound(me, p)
      case 'sound.delete':
        return this.deleteSound(me, p)
      case 'button.save':
        return this.saveButton(me, p)
      case 'button.delete':
        return this.deleteButton(me, p)
      case 'team.set':
        return this.setTeam(me, p)
      case 'access.set':
        return this.setAccess(me, p)
      case 'device.approve':
        return this.approve(me, p)
      case 'device.remove':
        return this.removeDevice(me, p)
      case 'device.update':
        return this.updateDevice(me, p)
      case 'workspace.update':
        return this.updateWorkspace(me, p)
      case 'chat.send':
        return this.sendChat(me, p)
      case 'chat.list': {
        const q: Params<'chat.list'> = p
        return this.opts.store.chat(me.id, q.with, q.before)
      }
      case 'chat.seen': {
        const q: Params<'chat.seen'> = p
        this.opts.store.markSeen(me.id, q.with)
        return this.pushState(me.id)
      }
      case 'history.list': {
        const q: Params<'history.list'> = p
        return this.opts.store.history(me.id, q.before)
      }
      case 'history.clear':
        this.requireOwner(me)
        this.opts.store.purge(Number.MAX_SAFE_INTEGER)
        return this.broadcast()
      case 'self.dnd': {
        const q: Params<'self.dnd'> = p
        if (q.on && !isBoss(me.level)) throw new UserError('«مزاحم نشو» فقط برای مدیرهاست.')
        if (q.on) this.dnd.add(me.id)
        else this.dnd.delete(me.id)
        this.broadcast()
        return this.pushIncoming(me.id)
      }
    }
  }

  private sendChat(me: HubDevice, p: Params<'chat.send'>): void {
    const to = this.device(p.to)
    if (!this.canChat(me, to)) throw new UserError(`اجازه‌ی چت با «${to.name}» رو نداری.`)
    const message = this.opts.store.addChat(me.id, to.id, p.text)
    for (const id of [me.id, to.id]) {
      const ws = this.online.get(id)
      if (ws) send(ws, { t: 'chat', message })
      this.pushState(id)
    }
  }

  private retention(): RetentionDays {
    return this.data.retentionDays ?? 30
  }
  private purge(): void {
    this.opts.store.purge(Date.now() - this.retention() * 86_400_000)
  }

  private record(a: LiveAlert): void {
    const secret = a.content.private
    this.opts.store.saveAlert(
      {
        id: a.id,
        at: a.at,
        fromName: this.data.devices.find((d) => d.id === a.from)?.name ?? '',
        text: secret ? 'پیام محرمانه' : a.content.text,
        color: a.content.color,
        mine: false,
        recipients: a.recipients.map(({ deviceId, name, status, answer }) => ({
          deviceId,
          name,
          status,
          answer: secret ? undefined : answer
        }))
      },
      a.from,
      a.recipients.map((r) => r.deviceId)
    )
  }

  private sendAlert(me: HubDevice, p: Params<'alert.send'>): { alertId: string } {
    const targets = p.to.length
      ? [...new Set(p.to)].map((id) => {
          const d = this.data.devices.find((x) => x.id === id)
          if (!d) throw new UserError('یکی از گیرنده‌ها دیگه وجود نداره.')
          if (!this.canSend(me, d)) throw new UserError(`اجازه‌ی پیام دادن به «${d.name}» رو نداری.`)
          return d
        })
      : this.data.devices.filter((d) => this.canSend(me, d) && !(isBoss(me.level) && isBoss(d.level)))
    if (!targets.length) throw new UserError('گیرنده‌ای برای این پیام وجود نداره.')
    const voice = p.content.voice && this.voices.get(p.content.voice.audioId)
    if (p.content.voice && (!voice || voice.by !== me.id || voice.alertId)) {
      throw new UserError('صدای ضبط‌شده پیدا نشد؛ دوباره ضبط کن.')
    }

    const now = Date.now()
    const alert: LiveAlert = {
      id: randomUUID(),
      at: now,
      from: me.id,
      content: p.content,
      recipients: targets.map((d) => ({
        deviceId: d.id,
        name: d.name,
        // به گیرنده‌ی آفلاین بعداً با تأخیر چیزی پخش نمی‌شود.
        status: this.online.has(d.id) ? 'sent' : 'missed',
        late: false,
        at: now
      }))
    }
    if (p.content.timeoutSec > 0 && alert.recipients.some(isOpen)) {
      alert.timer = setTimeout(() => {
        for (const r of alert.recipients) if (isOpen(r)) r.late = true
        this.pushState(alert.from)
      }, p.content.timeoutSec * 1000)
    }
    if (voice) voice.alertId = alert.id
    this.alerts.unshift(alert)
    this.settle(alert)
    this.record(alert)
    this.trim()
    for (const r of alert.recipients) if (isOpen(r)) this.pushIncoming(r.deviceId)
    this.pushState(me.id)
    return { alertId: alert.id }
  }

  private trim(): void {
    if (this.alerts.length <= MAX_ALERTS) return
    const dropped = this.alerts.splice(MAX_ALERTS)
    for (const a of dropped) {
      clearTimeout(a.timer)
      this.dropVoice(a)
      for (const r of a.recipients) if (isOpen(r)) this.pushIncoming(r.deviceId)
    }
  }

  private mine(me: HubDevice, alertId: string): { a: LiveAlert; r: Recipient } {
    const a = this.alerts.find((x) => x.id === alertId)
    const r = a?.recipients.find((x) => x.deviceId === me.id)
    if (!a || !r) throw new UserError('این پیام دیگه در دسترس نیست.')
    return { a, r }
  }

  private markDelivered(me: HubDevice, p: Params<'alert.delivered'>): void {
    const { a, r } = this.mine(me, p.alertId)
    if (r.status !== 'sent') return
    setStatus(r, 'delivered')
    this.pushState(a.from)
  }

  private markSeen(me: HubDevice, p: Params<'alert.seen'>): void {
    const { a, r } = this.mine(me, p.alertId)
    if (!isOpen(r)) return
    setStatus(r, 'seen')
    this.finish(a, me.id)
  }

  private respond(me: HubDevice, p: Params<'alert.respond'>): void {
    const { a, r } = this.mine(me, p.alertId)
    if (!isOpen(r)) throw new UserError('این پیام قبلاً بسته شده.')
    const kind = this.effectiveKind(a, me.id)
    if (kind === 'read') throw new UserError('این پیام فقط خواندنیه.')
    if ((p.action === undefined) === (p.text === undefined)) throw new UserError('جواب درست نیست.')
    if (p.text !== undefined && kind !== 'reply') throw new UserError('اجازه‌ی پاسخ متنی نداری.')
    if (p.action !== undefined && !this.actionsFor(a, kind).includes(p.action)) {
      throw new UserError('این گزینه برای پیام تعریف نشده.')
    }
    setStatus(r, 'answered')
    r.answer = p.action ?? p.text
    // فقط گزینه‌ی اول یعنی «قبول کردم»؛ بقیه‌ی جواب‌ها هشدار دیگران را قطع نمی‌کنند.
    const accepted = p.action !== undefined && p.action === this.actionsFor(a, kind)[0]
    if (a.content.stopOnFirst && accepted) {
      for (const o of a.recipients) {
        if (!isOpen(o)) continue
        setStatus(o, 'stopped')
        this.pushIncoming(o.deviceId)
      }
    }
    this.finish(a, me.id)
  }

  private cancel(me: HubDevice, p: Params<'alert.cancel'>): void {
    const a = this.alerts.find((x) => x.id === p.alertId && x.from === me.id)
    if (!a) throw new UserError('این پیام دیگه در دسترس نیست.')
    for (const r of a.recipients) {
      if (!isOpen(r)) continue
      setStatus(r, 'stopped')
      this.pushIncoming(r.deviceId)
    }
    this.finish(a, me.id)
  }

  private finish(a: LiveAlert, deviceId: string): void {
    this.settle(a)
    this.record(a)
    this.pushIncoming(deviceId)
    this.pushState(a.from)
  }

  private settle(a: LiveAlert): void {
    if (a.recipients.some(isOpen)) return
    clearTimeout(a.timer)
    this.dropVoice(a)
  }

  private dropVoice(a: LiveAlert): void {
    if (a.content.voice) this.voices.delete(a.content.voice.audioId)
  }

  private putVoice(me: HubDevice, p: AudioFile): { audioId: string } {
    const loose = [...this.voices].filter(([, v]) => v.by === me.id && !v.alertId)
    if (loose.length >= MAX_LOOSE_VOICES) this.voices.delete(loose[0][0])
    const audioId = randomUUID()
    this.voices.set(audioId, { ...p, by: me.id })
    return { audioId }
  }

  private getAudio(me: HubDevice, p: { audioId: string }): AudioFile {
    const sound = this.data.sounds?.find((x) => x.id === p.audioId)
    if (sound) return { mime: sound.mime, data: this.opts.files.read(sound.id) }
    const voice = this.voices.get(p.audioId)
    const alert = voice && this.alerts.find((a) => a.id === voice.alertId)
    if (!voice || !alert?.recipients.some((r) => r.deviceId === me.id && isOpen(r))) {
      throw new UserError('این صدا دیگه در دسترس نیست.')
    }
    return { mime: voice.mime, data: voice.data }
  }

  private addSound(me: HubDevice, p: Params<'sound.add'>): void {
    if (!isBoss(me.level)) throw new UserError('فقط مدیر می‌تونه صدا اضافه کنه.')
    const sounds = (this.data.sounds ??= [])
    if (sounds.length >= MAX_SOUNDS) throw new UserError('حداکثر ۳۰ صدای دلخواه می‌شه داشت.')
    const id = randomUUID()
    this.opts.files.write(id, p.data)
    sounds.push({ id, name: p.name, mime: p.mime, by: me.id })
    this.persist()
    this.broadcast()
  }

  private deleteSound(me: HubDevice, p: { id: string }): void {
    const s = this.data.sounds?.find((x) => x.id === p.id)
    if (!s) return
    if (s.by !== me.id && me.level !== 'owner') throw new UserError('این صدا مال مدیر دیگه‌ایه.')
    this.data.sounds = this.data.sounds!.filter((x) => x.id !== p.id)
    this.persist()
    this.opts.files.remove(p.id)
    this.broadcast()
  }

  private saveButton(me: HubDevice, p: AlertButton): void {
    const list = (this.data.buttons[me.id] ??= [])
    const i = list.findIndex((b) => b.id === p.id)
    if (i >= 0) list[i] = p
    else if (list.length >= 40) throw new UserError('حداکثر ۴۰ دکمه می‌تونی بسازی.')
    else list.push(p)
    this.persist()
    this.pushState(me.id)
  }

  private deleteButton(me: HubDevice, p: { id: string }): void {
    this.data.buttons[me.id] = (this.data.buttons[me.id] ?? []).filter((b) => b.id !== p.id)
    this.persist()
    this.pushState(me.id)
  }

  private setTeam(me: HubDevice, p: Params<'team.set'>): void {
    if (p.bossId !== me.id) this.requireOwner(me)
    if (!isBoss(this.device(p.bossId).level) || isBoss(this.device(p.staffId).level)) {
      throw new UserError('فقط کارمند می‌تونه عضو تیم یک مدیر بشه.')
    }
    if (p.on) this.joinTeam(p.bossId, p.staffId)
    else this.data.teams![p.bossId] = (this.data.teams![p.bossId] ?? []).filter((x) => x !== p.staffId)
    this.persist()
    this.broadcast()
  }

  private setAccess(me: HubDevice, p: Params<'access.set'>): void {
    if (!isBoss(me.level)) throw new UserError('فقط مدیر می‌تونه دسترسی تعیین کنه.')
    this.device(p.deviceId)
    ;(this.data.access[me.id] ??= {})[p.deviceId] = p.access
    this.persist()
    this.pushIncoming(p.deviceId)
    this.broadcast()
  }

  private approve(me: HubDevice, p: Params<'device.approve'>): void {
    // هر مدیر می‌تواند کارمند وصل کند؛ دادن سطح مدیریت فقط با مدیر اصلی است
    if (p.level !== 'staff') this.requireOwner(me)
    else if (!isBoss(me.level)) throw new UserError('فقط مدیر می‌تونه سیستم جدید رو قبول کنه.')
    const item = this.pending.get(p.deviceId)
    if (!item) throw new UserError('این سیستم دیگه منتظر تأیید نیست.')
    this.pending.delete(p.deviceId)
    const device = { ...item.device, level: p.level }
    this.data.devices.push(device)
    // هر کس قبولش کند، کارمند عضو تیم خودش می‌شود
    if (!isBoss(p.level)) this.joinTeam(me.id, device.id)
    this.seedButtons(device)
    this.persist()
    this.attach(item.ws, device)
  }

  private removeDevice(me: HubDevice, p: { deviceId: string }): void {
    const waiting = this.pending.get(p.deviceId)
    if (!waiting || !isBoss(me.level)) this.requireOwner(me)
    if (waiting) {
      this.pending.delete(p.deviceId)
      this.deny(waiting.ws, 'removed')
      return this.broadcast()
    }
    const d = this.device(p.deviceId)
    if (d.level === 'owner') this.requireOtherOwner(d.id)
    this.data.devices = this.data.devices.filter((x) => x.id !== d.id)
    for (const [boss, team] of Object.entries(this.data.teams!)) {
      this.data.teams![boss] = team.filter((x) => x !== d.id)
    }
    if (isBoss(d.level)) this.dissolveTeam(d.id, this.heir(me, d))
    delete this.data.buttons[d.id]
    delete this.data.access[d.id]
    for (const m of Object.values(this.data.access)) delete m[d.id]
    this.persist()
    this.dnd.delete(d.id)
    const ws = this.online.get(d.id)
    this.online.delete(d.id)
    if (ws) this.deny(ws, 'removed')
    this.markGone(d.id)
  }

  private updateDevice(me: HubDevice, p: Params<'device.update'>): void {
    this.requireOwner(me)
    const d = this.device(p.deviceId)
    if (d.level === 'owner' && p.level !== 'owner') this.requireOtherOwner(d.id)
    const was = d.level
    d.name = p.name
    d.title = p.title
    d.level = p.level
    this.seedButtons(d)
    if (isBoss(was) && !isBoss(d.level)) {
      const heir = this.heir(me, d)
      this.dissolveTeam(d.id, heir)
      this.joinTeam(heir, d.id)
    }
    if (!isBoss(was) && isBoss(d.level)) {
      for (const [boss, team] of Object.entries(this.data.teams!)) {
        this.data.teams![boss] = team.filter((x) => x !== d.id)
      }
    }
    if (!isBoss(d.level)) this.dnd.delete(d.id)
    this.persist()
    this.broadcast()
    this.pushIncoming(d.id)
  }

  private updateWorkspace(me: HubDevice, p: Params<'workspace.update'>): void {
    this.requireOwner(me)
    this.data.name = p.name
    this.data.staffToStaff = p.staffToStaff
    this.data.retentionDays = p.retentionDays
    this.purge()
    this.persist()
    this.broadcast()
  }

  private seedButtons(d: HubDevice): void {
    if (isBoss(d.level)) this.data.buttons[d.id] ??= starterButtons()
  }

  private device(id: string): HubDevice {
    const d = this.data.devices.find((x) => x.id === id)
    if (!d) throw new UserError('این سیستم دیگه وجود نداره.')
    return d
  }
  /** کسی که تیم مدیر رفته به او می‌رسد: انجام‌دهنده‌ی کار، یا اگر خودش رفته، مدیر اصلی دیگر */
  private heir(me: HubDevice, gone: HubDevice): string {
    if (me.id !== gone.id) return me.id
    return this.data.devices.find((x) => x.id !== gone.id && x.level === 'owner')!.id
  }
  private requireOwner(me: HubDevice): void {
    if (me.level !== 'owner') throw new UserError('فقط مدیر اصلی این اجازه رو داره.')
  }
  private requireOtherOwner(id: string): void {
    if (!this.data.devices.some((d) => d.id !== id && d.level === 'owner')) {
      throw new UserError('حداقل یک مدیر اصلی باید بمونه.')
    }
  }
  private persist(): void {
    this.opts.save(this.data)
  }

  // ---------- پخش وضعیت ----------

  private view(d: HubDevice, me: HubDevice): DeviceView {
    return {
      id: d.id,
      name: d.name,
      title: d.title,
      level: d.level,
      online: this.online.has(d.id),
      canSend: this.canSend(me, d),
      canChat: d.id !== me.id && this.canChat(me, d),
      bosses: isBoss(d.level) ? [] : Object.keys(this.data.teams!).filter((b) => this.inTeam(b, d.id)),
      dnd: this.dnd.has(d.id)
    }
  }

  private snapshot(me: HubDevice): Snapshot {
    return {
      workspace: { hubId: this.data.hubId, name: this.data.name, staffToStaff: this.data.staffToStaff, retentionDays: this.retention() },
      self: this.view(me, me),
      devices: this.data.devices.filter((d) => d.id !== me.id).map((d) => this.view(d, me)),
      pending:
        isBoss(me.level)
          ? [...this.pending.values()].map(({ device, code }) => ({
              id: device.id,
              name: device.name,
              title: device.title,
              code
            }))
          : [],
      buttons: this.data.buttons[me.id] ?? [],
      access: isBoss(me.level) ? (this.data.access[me.id] ?? {}) : {},
      sent: this.alerts
        .filter((a) => a.from === me.id)
        .slice(0, 30)
        .map(({ id, at, content, recipients }) => ({ id, at, content, recipients })),
      sounds: (this.data.sounds ?? []).map((x) => ({ id: x.id, name: x.name, mine: x.by === me.id })),
      chats: this.opts.store.chatSummary(me.id),
      hub: this.hubVersion()
    }
  }

  private pushState(deviceId: string): void {
    const ws = this.online.get(deviceId)
    const me = this.data.devices.find((d) => d.id === deviceId)
    if (ws && me) send(ws, { t: 'state', state: this.snapshot(me) })
  }

  private broadcast(): void {
    for (const id of this.online.keys()) this.pushState(id)
  }

  private pushIncoming(deviceId: string): void {
    const ws = this.online.get(deviceId)
    if (!ws) return
    const open: IncomingAlert[] = []
    // از قدیمی به جدید، تا پیام‌های یک میلی‌ثانیه هم به ترتیب رسیدن بمانند
    for (const a of this.alerts.toReversed()) {
      if (!a.recipients.some((r) => r.deviceId === deviceId && isOpen(r))) continue
      if (this.dnd.has(deviceId) && !a.content.urgent) continue
      const from = this.data.devices.find((d) => d.id === a.from)
      const kind = this.effectiveKind(a, deviceId)
      const { text, color, sound, urgent, repeatSec, voice } = a.content
      open.push({
        id: a.id,
        at: a.at,
        fromName: from?.name ?? '',
        fromTitle: from?.title ?? '',
        text,
        color,
        sound,
        kind,
        actions: this.actionsFor(a, kind),
        urgent,
        private: a.content.private,
        repeatSec,
        voice
      })
    }
    // فوری‌ها جلوتر، بقیه به ترتیب رسیدن
    open.sort((x, y) => Number(y.urgent) - Number(x.urgent) || x.at - y.at)
    send(ws, { t: 'incoming', alerts: open })
  }
}

function setStatus(r: Recipient, status: RecipientStatus): void {
  r.status = status
  r.late = false
  r.at = Date.now()
}
function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg))
}
function parseJson(s: string): unknown {
  try {
    return JSON.parse(s)
  } catch {
    return undefined
  }
}
