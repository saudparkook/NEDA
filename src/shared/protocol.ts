// شکل همه‌ی پیام‌هایی که بین سیستم مرکزی و بقیه رد و بدل می‌شود.
import { z } from 'zod'

export const PROTOCOL_VERSION = 1
export const DEFAULT_PORT = 47810
export const DISCOVERY_PORT = 47811

export const LEVELS = ['owner', 'manager', 'staff'] as const
export const COLORS = ['red', 'orange', 'green', 'blue', 'purple'] as const
export const SOUNDS = ['chime', 'bell', 'alarm', 'soft', 'none'] as const
/** read: فقط خواندنی، action: اکشن سریع، reply: پاسخ متنی */
export const KINDS = ['read', 'action', 'reply'] as const
/** none: فقط ناظر، ack: اکشن سریع، reply: پاسخ متنی */
export const RESPOND_LEVELS = ['none', 'ack', 'reply'] as const

export type Level = (typeof LEVELS)[number]
export type AlertColor = (typeof COLORS)[number]
export type SoundName = (typeof SOUNDS)[number]
export type AlertKind = (typeof KINDS)[number]
export type RespondLevel = (typeof RESPOND_LEVELS)[number]

export const DEFAULT_ACTIONS = ['اومدم', '۲ دقیقه دیگه', 'الان نمی‌تونم']

const id = z.string().min(1).max(64)
const label = z.string().trim().min(1).max(40)

export const alertContentSchema = z.object({
  text: z.string().trim().min(1).max(500),
  color: z.enum(COLORS),
  sound: z.enum(SOUNDS),
  kind: z.enum(KINDS),
  actions: z.array(label).max(4),
  urgent: z.boolean(),
  /** با قبول کردن یک نفر، هشدار بقیه قطع شود */
  stopOnFirst: z.boolean(),
  /** فاصله‌ی تکرار صدا؛ صفر یعنی بدون تکرار */
  repeatSec: z.number().int().min(0).max(300),
  /** بعد از این مدت بی‌جوابی، فرستنده خبردار می‌شود؛ صفر یعنی خاموش */
  timeoutSec: z.number().int().min(0).max(3600)
})
export type AlertContent = z.infer<typeof alertContentSchema>

const recipients = z.array(id).max(100)

export const buttonSchema = alertContentSchema.extend({
  id,
  title: label,
  /** خالی یعنی همه‌ی کسانی که فرستنده اجازه‌ی پیام دادن به آن‌ها را دارد */
  to: recipients
})
export type AlertButton = z.infer<typeof buttonSchema>

export const accessSchema = z.object({
  respond: z.enum(RESPOND_LEVELS),
  /** خودش بتواند شروع‌کننده‌ی پیام باشد */
  initiate: z.boolean()
})
export type Access = z.infer<typeof accessSchema>
export const DEFAULT_ACCESS: Access = { respond: 'reply', initiate: false }

export const helloSchema = z.object({
  t: z.literal('hello'),
  v: z.number().int(),
  deviceId: id,
  token: z.string().min(32).max(128),
  name: label,
  title: label
})

/** درخواست‌های مجاز و شکل ورودی هر کدام */
export const methods = {
  'alert.send': z.object({ to: recipients, content: alertContentSchema }),
  'alert.delivered': z.object({ alertId: id }),
  'alert.seen': z.object({ alertId: id }),
  'alert.respond': z.object({
    alertId: id,
    action: label.optional(),
    text: z.string().trim().min(1).max(500).optional()
  }),
  'alert.cancel': z.object({ alertId: id }),
  'button.save': buttonSchema,
  'button.delete': z.object({ id }),
  'access.set': z.object({ deviceId: id, access: accessSchema }),
  'device.approve': z.object({ deviceId: id, level: z.enum(LEVELS) }),
  'device.remove': z.object({ deviceId: id }),
  'device.update': z.object({ deviceId: id, name: label, title: label, level: z.enum(LEVELS) }),
  'workspace.update': z.object({ name: label, staffToStaff: z.boolean() })
} as const
export type Method = keyof typeof methods
export type Params<M extends Method> = z.infer<(typeof methods)[M]>

export const requestSchema = z.object({
  t: z.literal('req'),
  id: z.number().int(),
  method: z.string().max(40),
  params: z.unknown()
})

export interface DeviceView {
  id: string
  name: string
  title: string
  level: Level
  online: boolean
  /** آیا من اجازه دارم به این سیستم پیام بدهم */
  canSend: boolean
}
export interface PendingView {
  id: string
  name: string
  title: string
  code: string
}
export type RecipientStatus = 'sent' | 'delivered' | 'seen' | 'answered' | 'missed' | 'stopped'
export interface RecipientView {
  deviceId: string
  name: string
  status: RecipientStatus
  answer?: string
  /** مهلت گذشته و هنوز جوابی نداده */
  late: boolean
  at: number
}
export interface SentAlert {
  id: string
  at: number
  content: AlertContent
  recipients: RecipientView[]
}
export interface IncomingAlert {
  id: string
  at: number
  fromName: string
  fromTitle: string
  text: string
  color: AlertColor
  sound: SoundName
  kind: AlertKind
  actions: string[]
  urgent: boolean
  repeatSec: number
}
export interface Snapshot {
  workspace: { hubId: string; name: string; staffToStaff: boolean }
  self: DeviceView
  devices: DeviceView[]
  pending: PendingView[]
  buttons: AlertButton[]
  /** اجازه‌هایی که من به هر کارمند داده‌ام */
  access: Record<string, Access>
  sent: SentAlert[]
}

export type ServerMessage =
  | { t: 'pending'; code: string }
  | { t: 'denied'; reason: 'removed' | 'version' | 'auth' | 'busy' }
  | { t: 'state'; state: Snapshot }
  | { t: 'incoming'; alerts: IncomingAlert[] }
  | { t: 'res'; id: number; ok: true; data?: unknown }
  | { t: 'res'; id: number; ok: false; error: string }

export interface FoundHub {
  hubId: string
  name: string
  host: string
  port: number
}

export const isBoss = (level: Level): boolean => level !== 'staff'
