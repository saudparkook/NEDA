// شکل همه‌ی پیام‌هایی که بین سیستم مرکزی و بقیه رد و بدل می‌شود.
import { z } from 'zod'

export const PROTOCOL_VERSION = 4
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
/** صدای آماده یا صدای دلخواهی که در سیستم مرکزی ذخیره شده */
export type SoundRef = SoundName | `custom:${string}`
export type AlertKind = (typeof KINDS)[number]
export type RespondLevel = (typeof RESPOND_LEVELS)[number]

export const DEFAULT_ACTIONS = ['اومدم', '۲ دقیقه دیگه', 'الان نمی‌تونم']

const id = z.string().min(1).max(64)
const label = z.string().trim().min(1).max(40)

export const MAX_VOICE_SEC = 60
export const MAX_AUDIO_BYTES = 1024 * 1024
export const AUDIO_TYPES = ['audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/wav', 'audio/mp4'] as const
export type AudioType = (typeof AUDIO_TYPES)[number]
const audio = {
  mime: z.enum(AUDIO_TYPES),
  /** base64 */
  data: z.string().min(4).max(Math.ceil(MAX_AUDIO_BYTES / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/)
}
export interface AudioFile {
  mime: AudioType
  data: string
}
const soundRef = z.union([
  z.enum(SOUNDS),
  z.string().regex(/^custom:[\w-]{1,64}$/) as unknown as z.ZodType<`custom:${string}`>
])

export const alertContentSchema = z.object({
  text: z.string().trim().min(1).max(500),
  color: z.enum(COLORS),
  sound: soundRef,
  kind: z.enum(KINDS),
  actions: z.array(label).max(4),
  urgent: z.boolean(),
  /** متن تا وقتی گیرنده کلیک نکند دیده نمی‌شود و در تاریخچه هم نمی‌ماند */
  private: z.boolean().default(false),
  /** با قبول کردن یک نفر، هشدار بقیه قطع شود */
  stopOnFirst: z.boolean(),
  /** فاصله‌ی تکرار صدا؛ صفر یعنی بدون تکرار */
  repeatSec: z.number().int().min(0).max(300),
  /** بعد از این مدت بی‌جوابی، فرستنده خبردار می‌شود؛ صفر یعنی خاموش */
  timeoutSec: z.number().int().min(0).max(3600),
  voice: z
    .object({ audioId: id, seconds: z.number().int().min(1).max(MAX_VOICE_SEC), autoplay: z.boolean() })
    .optional()
})
export type AlertContent = z.infer<typeof alertContentSchema>

const recipients = z.array(id).max(100)

export const buttonSchema = alertContentSchema.omit({ voice: true }).extend({
  id,
  title: label,
  /** خالی یعنی همه: برای مدیر تیم خودش، برای کارمند هر کس که اجازه‌ی پیام دادن به او را دارد */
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
  /** صدای ضبط‌شده؛ فقط در حافظه می‌ماند تا پیامش بسته شود */
  'voice.put': z.object(audio),
  'audio.get': z.object({ audioId: id }),
  'sound.add': z.object({ name: label, ...audio }),
  'sound.delete': z.object({ id }),
  'button.save': buttonSchema,
  'button.delete': z.object({ id }),
  /** عضویت یک کارمند در تیم یک مدیر/پزشک */
  'team.set': z.object({ bossId: id, staffId: id, on: z.boolean() }),
  'access.set': z.object({ deviceId: id, access: accessSchema }),
  'device.approve': z.object({ deviceId: id, level: z.enum(LEVELS) }),
  'device.remove': z.object({ deviceId: id }),
  'device.update': z.object({ deviceId: id, name: label, title: label, level: z.enum(LEVELS) }),
  'workspace.update': z.object({
    name: label,
    staffToStaff: z.boolean(),
    retentionDays: z.union([z.literal(1), z.literal(7), z.literal(30), z.literal(90)])
  }),
  'chat.send': z.object({ to: id, text: z.string().trim().min(1).max(1000) }),
  'chat.list': z.object({ with: id, before: z.number().int().optional() }),
  'chat.seen': z.object({ with: id }),
  'history.list': z.object({ before: z.number().int().optional() }),
  /** چت و تاریخچه‌ی همه را پاک می‌کند */
  'history.clear': z.object({}),
  'self.dnd': z.object({ on: z.boolean() })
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
  canChat: boolean
  /** کارمند عضو تیم کدام مدیرهاست */
  bosses: string[]
  /** مزاحم نشو: پیام‌های غیرفوری منتظر می‌مانند */
  dnd: boolean
}
export interface ChatMessage {
  id: number
  from: string
  to: string
  text: string
  at: number
}
export interface ChatSummary {
  lastId: number
  unread: number
}
export interface HistoryItem {
  id: string
  at: number
  fromName: string
  text: string
  color: AlertColor
  mine: boolean
  recipients: Pick<RecipientView, 'deviceId' | 'name' | 'status' | 'answer'>[]
}
export type RetentionDays = Params<'workspace.update'>['retentionDays']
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
  sound: SoundRef
  kind: AlertKind
  actions: string[]
  urgent: boolean
  private: boolean
  repeatSec: number
  voice?: AlertContent['voice']
}
export interface SoundView {
  id: string
  name: string
  mine: boolean
}
export interface Snapshot {
  workspace: { hubId: string; name: string; staffToStaff: boolean; retentionDays: RetentionDays }
  self: DeviceView
  devices: DeviceView[]
  pending: PendingView[]
  buttons: AlertButton[]
  /** اجازه‌هایی که من به هر کارمند داده‌ام */
  access: Record<string, Access>
  sent: SentAlert[]
  sounds: SoundView[]
  chats: Record<string, ChatSummary>
  hub: HubVersion
}
export interface HubVersion {
  version: string
  /** فایل نصب همین نسخه برای بقیه آماده است */
  installer: boolean
}

export type ServerMessage =
  | { t: 'pending'; code: string }
  | { t: 'denied'; reason: 'removed' | 'version' | 'auth' | 'busy'; hub: HubVersion }
  | { t: 'state'; state: Snapshot }
  | { t: 'incoming'; alerts: IncomingAlert[] }
  | { t: 'chat'; message: ChatMessage }
  | { t: 'res'; id: number; ok: true; data?: unknown }
  | { t: 'res'; id: number; ok: false; error: string }

export interface FoundHub {
  hubId: string
  name: string
  host: string
  port: number
}

export const isBoss = (level: Level): boolean => level !== 'staff'
