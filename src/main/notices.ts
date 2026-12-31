// از مقایسه‌ی دو وضعیت پشت سر هم می‌فهمیم چه خبری را باید به فرستنده نشان داد.
import type { Notice } from '../shared/bridge'
import type { Snapshot } from '../shared/protocol'

export function diffNotices(prev: Snapshot | undefined, next: Snapshot): Notice[] {
  if (!prev) return []
  const out: Notice[] = []
  for (const a of next.sent) {
    const before = prev.sent.find((x) => x.id === a.id)
    for (const r of a.recipients) {
      const old = before?.recipients.find((x) => x.deviceId === r.deviceId)
      const base = { who: r.name, about: a.content.private ? 'پیام محرمانه' : a.content.text }
      const id = `${a.id}:${r.deviceId}:${r.status}:${r.late}`
      if (r.status !== old?.status) {
        if (r.status === 'answered') out.push({ ...base, id, text: a.content.private ? 'جواب داد' : (r.answer ?? ''), tone: 'ok' })
        if (r.status === 'seen') out.push({ ...base, id, text: 'دید', tone: 'info' })
        if (r.status === 'missed') out.push({ ...base, id, text: 'آفلاینه؛ پیام نرسید', tone: 'warn' })
      }
      if (r.late && !old?.late) out.push({ ...base, id, text: 'هنوز جواب نداده', tone: 'warn' })
    }
  }
  return out
}
