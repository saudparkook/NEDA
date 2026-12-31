// گرفتن فایل نصب نسخه‌ی جدید از سیستم مرکزی.
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { request } from 'node:https'
import { dirname } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { connect, type TLSSocket } from 'node:tls'

const MAX_SIZE = 500 * 1024 * 1024

export interface Installer {
  path: string
  size: number
  sha256: string
}

export async function readInstaller(path: string): Promise<Installer | undefined> {
  if (!existsSync(path)) return undefined
  const hash = createHash('sha256')
  for await (const part of createReadStream(path)) hash.update(part as Buffer)
  return { path, size: statSync(path).size, sha256: hash.digest('hex') }
}

/** آیا a از b جدیدتر است */
export function isNewer(a: string, b: string): boolean {
  const parts = (v: string): number[] => v.split('.').map((n) => parseInt(n, 10) || 0)
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}

/** اول هویت سیستم مرکزی بررسی می‌شود، بعد درخواست (که رمز این سیستم را دارد) فرستاده می‌شود. */
function connectPinned(host: string, port: number, fingerprint: string): Promise<TLSSocket> {
  return new Promise((resolve, reject) => {
    const s = connect({ host, port, rejectUnauthorized: false, minVersion: 'TLSv1.3' })
    s.setTimeout(20_000, () => s.destroy(new Error('سیستم مرکزی جواب نداد.')))
    s.once('error', reject)
    s.once('secureConnect', () => {
      if (s.getPeerCertificate().fingerprint256 === fingerprint) return resolve(s)
      s.destroy()
      reject(new Error('این سیستم مرکزی همون قبلی نیست.'))
    })
  })
}

export async function downloadUpdate(p: {
  host: string
  port: number
  fingerprint: string
  deviceId: string
  token: string
  dest: string
  onProgress?: (percent: number) => void
}): Promise<void> {
  const socket = await connectPinned(p.host, p.port, p.fingerprint)
  const part = `${p.dest}.part`
  try {
    const res = await new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
      request({
        host: p.host,
        path: '/update',
        headers: { 'x-neda-device': p.deviceId, 'x-neda-token': p.token },
        createConnection: () => socket
      })
        .once('response', resolve)
        .once('error', reject)
        .end()
    })
    if (res.statusCode === 503) throw new Error('سیستم‌های دیگه دارن آپدیت می‌گیرن. چند دقیقه‌ی دیگه امتحان کن.')
    if (res.statusCode !== 200) throw new Error('سیستم مرکزی فایل آپدیت رو نداد.')
    const size = Number(res.headers['content-length'])
    if (!(size > 0 && size <= MAX_SIZE)) throw new Error('فایل آپدیت درست نیست.')
    mkdirSync(dirname(p.dest), { recursive: true })
    const hash = createHash('sha256')
    let got = 0
    let shown = -1
    const watch = new Transform({
      transform(chunk: Buffer, _, done) {
        got += chunk.length
        hash.update(chunk)
        const percent = Math.floor((got / size) * 100)
        if (percent !== shown) p.onProgress?.((shown = percent))
        done(null, chunk)
      }
    })
    await pipeline(res, watch, createWriteStream(part))
    if (got !== size || hash.digest('hex') !== res.headers['x-neda-sha256']) {
      throw new Error('فایل آپدیت ناقص رسید. دوباره امتحان کن.')
    }
    renameSync(part, p.dest)
  } finally {
    socket.destroy()
    rmSync(part, { force: true })
  }
}
