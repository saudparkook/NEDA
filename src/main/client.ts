// اتصال این سیستم به سیستم مرکزی، با وصل شدن دوباره‌ی خودکار.
import { EventEmitter } from 'node:events'
import type { TLSSocket } from 'node:tls'
import WebSocket from 'ws'
import {
  PROTOCOL_VERSION,
  type ChatMessage,
  type HubVersion,
  type IncomingAlert,
  type Method,
  type Params,
  type ServerMessage,
  type Snapshot
} from '../shared/protocol'
import { pairingCode } from './pairing'

export interface Identity {
  deviceId: string
  token: string
  name: string
  title: string
}
export interface HubAddress {
  host: string
  port: number
  /** اثر انگشت گواهی؛ بعد از اولین اتصال ثابت می‌ماند */
  fingerprint?: string
}
export type Status =
  | { state: 'connecting' }
  | { state: 'pending'; code: string }
  | { state: 'online' }
  | { state: 'denied'; reason: 'removed' | 'version' | 'auth' | 'busy' | 'fingerprint' }

interface Events {
  status: [Status]
  state: [Snapshot]
  incoming: [IncomingAlert[]]
  chat: [ChatMessage]
  hub: [HubVersion]
  pinned: [string]
}

export class HubClient extends EventEmitter<Events> {
  private ws?: WebSocket
  private stopped = true
  private retry?: NodeJS.Timeout
  private failures = 0
  private nextId = 1
  private readonly waiting = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
  >()
  status: Status = { state: 'connecting' }

  constructor(
    private readonly me: Identity,
    private address: HubAddress,
    /** وقتی وصل نمی‌شویم، شاید IP سیستم مرکزی عوض شده باشد */
    private readonly relocate?: () => Promise<{ host: string; port: number } | undefined>
  ) {
    super()
  }

  get target(): Readonly<HubAddress> {
    return this.address
  }

  start(): void {
    this.stopped = false
    this.connect()
  }

  /** درخواست دوباره با همان هویت */
  restart(): void {
    this.stop()
    this.failures = 0
    this.setStatus({ state: 'connecting' })
    this.start()
  }

  stop(): void {
    this.stopped = true
    clearTimeout(this.retry)
    this.ws?.terminate()
    this.failAll()
  }

  call<M extends Method>(method: M, params: Params<M>): Promise<unknown> {
    const ws = this.ws
    if (!ws || ws.readyState !== WebSocket.OPEN || this.status.state !== 'online') {
      return Promise.reject(new Error('ارتباط با سیستم مرکزی قطعه.'))
    }
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id)
        reject(new Error('سیستم مرکزی جواب نداد.'))
        // صدا حجیم‌تر است
      }, /^(voice|audio|sound)\./.test(method) ? 30_000 : 8000)
      this.waiting.set(id, { resolve, reject, timer })
      ws.send(JSON.stringify({ t: 'req', id, method, params }))
    })
  }

  private setStatus(s: Status): void {
    this.status = s
    this.emit('status', s)
  }

  private connect(): void {
    const { host, port } = this.address
    const ws = new WebSocket(`wss://${host.includes(':') ? `[${host}]` : host}:${port}`, {
      // گواهی خودامضاست؛ به‌جایش اثر انگشت آن را پایین‌تر بررسی می‌کنیم.
      rejectUnauthorized: false,
      minVersion: 'TLSv1.3',
      handshakeTimeout: 4000,
      maxPayload: 4 * 1024 * 1024
    })
    this.ws = ws
    let fingerprint = ''
    let fatal = false
    let mismatch = false
    let beat: NodeJS.Timeout | undefined
    const alive = (): void => {
      clearTimeout(beat)
      beat = setTimeout(() => ws.terminate(), 13_000)
    }

    ws.on('upgrade', (res) => {
      fingerprint = (res.socket as TLSSocket).getPeerCertificate().fingerprint256 ?? ''
    })
    ws.on('open', () => {
      // قبل از فرستادن هر رمزی باید مطمئن شویم همان سیستم مرکزی قبلی است.
      if (!fingerprint || (this.address.fingerprint && this.address.fingerprint !== fingerprint)) {
        mismatch = true
        this.setStatus({ state: 'denied', reason: 'fingerprint' })
        return ws.terminate()
      }
      alive()
      ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, ...this.me }))
    })
    ws.on('ping', alive)
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as ServerMessage
      switch (msg.t) {
        case 'pending':
          this.failures = 0
          // کد را خودمان حساب می‌کنیم، نه آنی که از شبکه آمده.
          return this.setStatus({
            state: 'pending',
            code: pairingCode(fingerprint, this.me.deviceId, this.me.token)
          })
        case 'denied':
          // با اختلاف نسخه آرام تلاش می‌کنیم؛ شاید سیستم مرکزی به‌زودی آپدیت شود
          mismatch = msg.reason === 'version'
          fatal = msg.reason !== 'busy' && !mismatch
          // سیستمی که هنوز تأیید نشده اثر انگشت ثابتی ندارد و آپدیت هم نمی‌گیرد
          if (this.address.fingerprint) this.emit('hub', msg.hub)
          return this.setStatus({ state: 'denied', reason: msg.reason })
        case 'state':
          this.failures = 0
          if (!this.address.fingerprint) {
            this.address.fingerprint = fingerprint
            this.emit('pinned', fingerprint)
          }
          if (this.status.state !== 'online') this.setStatus({ state: 'online' })
          this.emit('hub', msg.state.hub)
          return void this.emit('state', msg.state)
        case 'incoming':
          return void this.emit('incoming', msg.alerts)
        case 'chat':
          return void this.emit('chat', msg.message)
        case 'res': {
          const w = this.waiting.get(msg.id)
          if (!w) return
          this.waiting.delete(msg.id)
          clearTimeout(w.timer)
          if (msg.ok) w.resolve(msg.data)
          else w.reject(new Error(msg.error))
        }
      }
    })
    ws.on('error', () => {}) // بعدش همیشه close می‌آید
    ws.on('close', () => {
      clearTimeout(beat)
      if (this.ws !== ws) return
      this.failAll()
      if (this.stopped || fatal) return
      if (!mismatch) this.setStatus({ state: 'connecting' })
      const delay = Math.min(1000 * 2 ** this.failures++, 10_000)
      this.retry = setTimeout(() => void this.reconnect(), delay)
    })
  }

  private async reconnect(): Promise<void> {
    if (this.failures >= 2 && this.relocate) {
      const found = await this.relocate().catch(() => undefined)
      if (found) this.address = { ...this.address, ...found }
    }
    if (!this.stopped) this.connect()
  }

  private failAll(): void {
    for (const w of this.waiting.values()) {
      clearTimeout(w.timer)
      w.reject(new Error('ارتباط با سیستم مرکزی قطع شد.'))
    }
    this.waiting.clear()
  }
}
