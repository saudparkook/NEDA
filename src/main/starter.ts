import { randomUUID } from 'node:crypto'
import { DEFAULT_ACTIONS, type AlertButton } from '../shared/protocol'

/** دکمه‌های نمونه برای هر مدیر جدید؛ همه قابل ویرایش و حذف‌اند. */
export function starterButtons(): AlertButton[] {
  const base = { to: [], sound: 'chime', urgent: false, private: false, stopOnFirst: true, repeatSec: 15, timeoutSec: 60 } as const
  return [
    { ...base, to: [], id: randomUUID(), title: 'بیا داخل', text: 'لطفاً بیا داخل', color: 'blue', kind: 'action', actions: [...DEFAULT_ACTIONS] },
    { ...base, to: [], id: randomUUID(), title: 'نفر بعدی', text: 'نفر بعدی رو بفرست داخل', color: 'green', kind: 'action', actions: ['چشم', 'کسی نیست'] },
    { ...base, to: [], id: randomUUID(), title: 'کمک فوری', text: 'فوری بیا، کمک لازم دارم!', color: 'red', sound: 'alarm', urgent: true, repeatSec: 5, timeoutSec: 20, kind: 'action', actions: ['اومدم'] }
  ]
}
