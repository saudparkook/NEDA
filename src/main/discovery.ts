// پیدا کردن سیستم مرکزی در شبکه‌ی داخلی با UDP broadcast.
import { createSocket, type Socket } from 'node:dgram'
import { networkInterfaces } from 'node:os'
import { z } from 'zod'
import { DISCOVERY_PORT, type FoundHub } from '../shared/protocol'

const QUESTION = 'NEDA?1'
const answerSchema = z.object({
  app: z.literal('neda'),
  hubId: z.string().min(1).max(64),
  name: z.string().max(40),
  port: z.number().int().min(1).max(65535)
})

export function startResponder(
  info: () => { hubId: string; name: string; port: number },
  port = DISCOVERY_PORT,
  host?: string
): Socket {
  const socket = createSocket({ type: 'udp4', reuseAddr: true })
  socket.on('message', (msg, from) => {
    if (msg.toString() !== QUESTION) return
    socket.send(JSON.stringify({ app: 'neda', ...info() }), from.port, from.address, () => {})
  })
  // اگر این پورت باز نشد، وارد کردن دستی IP هنوز کار می‌کند.
  socket.on('error', (e) => console.error('[discovery]', e.message))
  socket.bind(port, host)
  return socket
}

export function findHubs(waitMs = 1500, port = DISCOVERY_PORT): Promise<FoundHub[]> {
  return new Promise((resolve) => {
    const found = new Map<string, FoundHub>()
    const socket = createSocket('udp4')
    const done = (): void => {
      try {
        socket.close()
      } catch {
        // قبلاً بسته شده
      }
      resolve([...found.values()])
    }
    socket.on('error', done)
    socket.on('message', (msg, from) => {
      try {
        const a = answerSchema.parse(JSON.parse(msg.toString()))
        if (!found.has(a.hubId)) {
          found.set(a.hubId, { hubId: a.hubId, name: a.name, port: a.port, host: from.address })
        }
      } catch {
        // پاسخ نامربوط
      }
    })
    socket.bind(0, () => {
      socket.setBroadcast(true)
      for (const t of [...broadcastAddresses(), '127.0.0.1']) {
        socket.send(QUESTION, port, t, () => {})
      }
      setTimeout(done, waitMs)
    })
  })
}

function broadcastAddresses(): string[] {
  const out = new Set(['255.255.255.255'])
  for (const list of Object.values(networkInterfaces())) {
    for (const i of list ?? []) {
      if (i.family !== 'IPv4' || i.internal) continue
      const mask = i.netmask.split('.').map(Number)
      out.add(i.address.split('.').map((n, k) => (Number(n) | (~mask[k] & 255)) & 255).join('.'))
    }
  }
  return [...out]
}

export function localAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flatMap((l) => l ?? [])
    .filter((i) => i.family === 'IPv4' && !i.internal)
    .map((i) => i.address)
}
