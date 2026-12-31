// قرارداد بین پنجره‌ها و بخش اصلی برنامه.
import type { ChatMessage, FoundHub, IncomingAlert, Method, Params, PendingView, Snapshot } from './protocol'

export type ConnState =
  | { state: 'connecting' }
  | { state: 'pending'; code: string }
  | { state: 'online' }
  | { state: 'denied'; reason: string }

export interface UpdateState {
  version: string
  state: 'available' | 'downloading' | 'installing' | 'failed'
  percent?: number
  error?: string
}
export interface AppState {
  update?: UpdateState
  configured: boolean
  isHub: boolean
  /** خطای بالا آمدن سیستم مرکزی */
  hubError?: string
  conn: ConnState
  snapshot?: Snapshot
  addresses: string[]
  /** پورت ارتباط سیستم مرکزی */
  port: number
  /** نام کاربر ویندوز، برای پر شدن خودکار فرم */
  userName: string
  autoStart: boolean
  /** خالی یعنی خاموش */
  hotkey: string
  hotkeyError: boolean
  bar: boolean
  version: string
}
export interface Notice {
  id: string
  who: string
  about: string
  text: string
  tone: 'ok' | 'info' | 'warn'
  /** اگر خبر یک چت است، با کلیک همان گفتگو باز می‌شود */
  chatWith?: string
}
export interface PopupState {
  incoming: IncomingAlert[]
  notices: Notice[]
  /** سیستم‌هایی که می‌خواهند وصل شوند */
  requests: PendingView[]
}
export type Result<T = unknown> = { ok: true; data: T } | { ok: false; error: string }

export interface NedaBridge {
  getApp(): Promise<AppState>
  onApp(cb: (s: AppState) => void): () => void
  getPopup(): Promise<PopupState>
  onPopup(cb: (s: PopupState) => void): () => void
  call<M extends Method>(method: M, params: Params<M>): Promise<Result>
  findHubs(): Promise<FoundHub[]>
  setupHub(p: { workspace: string; name: string; title: string }): Promise<Result>
  joinHub(p: { host: string; port: number; name: string; title: string }): Promise<Result>
  leave(): Promise<Result<boolean>>
  /** بعد از رد یا حذف شدن، با همان نام دوباره درخواست می‌دهد */
  askAgain(): void
  hideRequest(id: string): void
  /** فقط روی سیستم مرکزی */
  setPort(port: number): Promise<Result>
  setAutoStart(on: boolean): Promise<void>
  popupHeight(px: number): void
  dismissNotice(id: string): void
  openMain(): void
  installUpdate(): void
  openChat(deviceId: string): void
  /** کدام گفتگو الان باز است؛ برای همان یکی اعلان لازم نیست */
  chatVisible(deviceId: string): void
  onOpenChat(cb: (deviceId: string) => void): () => void
  onChat(cb: (m: ChatMessage) => void): () => void
  openQuick(): void
  hideQuick(): void
  windowHeight(px: number): void
  setPrefs(p: { hotkey?: string; bar?: boolean }): Promise<Result>
}
