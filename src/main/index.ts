import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, screen, session, shell, Tray } from 'electron'
import type { Socket } from 'node:dgram'
import { randomBytes, randomUUID, X509Certificate } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { generate } from 'selfsigned'
import { z } from 'zod'
import type { AppState, Notice, PopupState, Result, UpdateState } from '../shared/bridge'
import { DEFAULT_PORT, DISCOVERY_PORT, isBoss, methods, type IncomingAlert, type Method, type Snapshot } from '../shared/protocol'
import { HubClient } from './client'
import { loadConfig, saveConfig, type Config } from './config'
import { findHubs, localAddresses, startResponder } from './discovery'
import { Hub, hashToken, type HubData, type SoundFiles } from './hub'
import { diffNotices } from './notices'
import { Store } from './store'
import { downloadUpdate, isNewer, readInstaller } from './update'

// فقط برای توسعه: اجرای چند نسخه‌ی جدا (با پوشه و پورت جدا) روی یک سیستم
const profile = !app.isPackaged && process.env.NEDA_PROFILE
if (profile) app.setPath('userData', profile)
const hubPort = (!app.isPackaged && Number(process.env.NEDA_PORT)) || DEFAULT_PORT
const udpPort = (!app.isPackaged && Number(process.env.NEDA_UDP)) || DISCOVERY_PORT
const bindHost = (!app.isPackaged && process.env.NEDA_HOST) || undefined

/** جای افقی پاپ‌آپ، ۰ تا ۱؛ فقط در نسخه‌ی نمایشی که چند نفر روی یک صفحه‌اند */
const popupAt = app.isPackaged ? 0.5 : Number(process.env.NEDA_POPUP_AT ?? 0.5)
const version = (!app.isPackaged && process.env.NEDA_VERSION) || app.getVersion()
// installer.nsh فایل نصب را بعد از نصب اینجا کپی می‌کند
const installerFile =
  (!app.isPackaged && process.env.NEDA_INSTALLER) ||
  join(dirname(app.getPath('exe')), 'update', 'Neda-Setup.exe')

app.setAppUserModelId('ir.neda.app')
if (!app.requestSingleInstanceLock()) app.exit(0)

const POPUP_WIDTH = 600
const QUICK_WIDTH = 620
const DEFAULT_HOTKEY = 'Control+Alt+M'
const configFile = join(app.getPath('userData'), 'config.json')
let config: Config | undefined
let hub: Hub | undefined
let hubError: string | undefined
let store: Store | undefined
let responder: Socket | undefined
let client: HubClient | undefined
let snapshot: Snapshot | undefined
let incoming: IncomingAlert[] = []
let notices: Notice[] = []
const hiddenRequests = new Set<string>()
let mainWin: BrowserWindow | undefined
let popupWin: BrowserWindow | undefined
let quickWin: BrowserWindow | undefined
let barWin: BrowserWindow | undefined
let hotkeyError = false
let activeKey = ''
let visibleChat = ''
let update: UpdateState | undefined
let tray: Tray | undefined
let quitting = false

// ---------- پنجره‌ها ----------

const iconPath = join(__dirname, '../../resources/icon.png')
const webPreferences = {
  preload: join(__dirname, '../preload/index.js'),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false
}

function load(win: BrowserWindow, hash: string): void {
  const dev = !app.isPackaged && process.env.ELECTRON_RENDERER_URL
  if (dev) void win.loadURL(`${dev}#${hash}`)
  else void win.loadFile(join(__dirname, '../renderer/index.html'), { hash })
}

function createMain(show: boolean): void {
  mainWin = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 420,
    minHeight: 560,
    show: false,
    title: 'ندا',
    icon: iconPath,
    backgroundColor: '#F4F8F7',
    autoHideMenuBar: true,
    webPreferences
  })
  mainWin.on('page-title-updated', (e) => e.preventDefault())
  if (show) mainWin.once('ready-to-show', () => mainWin?.show())
  mainWin.on('close', (e) => {
    if (quitting) return
    e.preventDefault()
    mainWin?.hide()
    if (config && !config.trayHintShown) {
      config.trayHintShown = true
      persist()
      tray?.displayBalloon({
        title: 'ندا هنوز روشنه',
        content: 'پیام که بیاد خودکار نشون داده می‌شه. برای باز کردن، روی آیکون کنار ساعت بزن.'
      })
    }
  })
  load(mainWin, 'main')
}

function createPopup(): void {
  popupWin = new BrowserWindow({
    width: POPUP_WIDTH,
    height: 200,
    show: false,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: 'پیام ندا',
    icon: iconPath,
    webPreferences: {
      ...webPreferences,
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false
    }
  })
  popupWin.setAlwaysOnTop(true, 'screen-saver')
  popupWin.on('close', (e) => {
    if (!quitting) e.preventDefault()
  })
  load(popupWin, 'popup')
}

/** پنجره‌ی کوچک نوشتن یا گفتن پیام فوری، با کلید میانبر */
function openQuick(): void {
  if (!snapshot?.devices.some((d) => d.canSend)) return openMain()
  if (!quickWin) {
    const win = new BrowserWindow({
      width: QUICK_WIDTH,
      height: 420,
      show: false,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      alwaysOnTop: true,
      title: 'پیام فوری ندا',
      icon: iconPath,
      webPreferences
    })
    quickWin = win
    win.on('close', (e) => {
      if (quitting) return
      e.preventDefault()
      win.hide()
    })
    load(win, 'quick')
    win.once('ready-to-show', () => showQuick(win))
    return
  }
  showQuick(quickWin)
}
function showQuick(win: BrowserWindow): void {
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  const [, h] = win.getSize()
  win.setPosition(
    Math.round(area.x + (area.width - QUICK_WIDTH) / 2),
    Math.round(area.y + Math.max(0, (area.height - h) / 3))
  )
  win.show()
  win.focus()
}

/** نوار شناور؛ پیش‌فرض خاموش و فقط برای مدیر/پزشک */
function syncBar(): void {
  const want = !!config?.bar?.on && !!snapshot && isBoss(snapshot.self.level)
  if (!want) {
    barWin?.destroy()
    barWin = undefined
    return
  }
  if (barWin) return
  const area = screen.getPrimaryDisplay().workArea
  const width = 196
  const saved = config!.bar!
  const x = saved.x ?? area.x + area.width - width - 16
  const y = saved.y ?? area.y + 120
  // اگر مانیتور قبلی دیگر وصل نیست، نوار نباید بیرون صفحه بماند
  const on = screen.getDisplayMatching({ x, y, width, height: 60 }).workArea
  const win = new BrowserWindow({
    width,
    height: 300,
    x: Math.min(Math.max(x, on.x), on.x + on.width - width),
    y: Math.min(Math.max(y, on.y), on.y + on.height - 120),
    show: false,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    // کلیک روی نوار نباید کیبورد را از برنامه‌ی فعلی بگیرد
    focusable: false,
    title: 'نوار ندا',
    webPreferences
  })
  barWin = win
  win.setAlwaysOnTop(true, 'floating')
  win.once('ready-to-show', () => win.showInactive())
  win.on('moved', () => {
    if (!config) return
    const [bx, by] = win.getPosition()
    config.bar = { on: true, x: bx, y: by }
    persist()
  })
  load(win, 'bar')
}

/** کلید فقط وقتی گرفته می‌شود که این کاربر اجازه‌ی ارسال دارد */
function applyHotkey(): void {
  const allowed = !!config && !!snapshot?.devices.some((d) => d.canSend)
  const key = allowed ? (config?.hotkey ?? DEFAULT_HOTKEY) : ''
  if (key === activeKey) return
  globalShortcut.unregisterAll()
  hotkeyError = false
  activeKey = key
  if (!key) return
  try {
    hotkeyError = !globalShortcut.register(key, () => {
      if (quickWin?.isVisible() && quickWin.isFocused()) quickWin.hide()
      else openQuick()
    })
  } catch {
    hotkeyError = true
  }
}

function openMain(): void {
  if (!mainWin) return
  if (mainWin.isMinimized()) mainWin.restore()
  mainWin.show()
  mainWin.focus()
}

function placePopup(height: number): void {
  if (!popupWin) return
  const area = popupWin.isVisible()
    ? screen.getDisplayMatching(popupWin.getBounds()).workArea
    : screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  const h = Math.min(Math.max(80, Math.ceil(height)), area.height - 48)
  popupWin.setBounds({
    x: Math.round(area.x + (area.width - POPUP_WIDTH) * popupAt),
    y: area.y + 24,
    width: POPUP_WIDTH,
    height: h
  })
}

function popupState(): PopupState {
  const requests = (snapshot?.pending ?? []).filter((p) => !hiddenRequests.has(p.id)).slice(0, 3)
  return { incoming, notices, requests }
}
const popupEmpty = (): boolean => Object.values(popupState()).every((list) => !list.length)

function refreshPopup(): void {
  popupWin?.webContents.send('popup', popupState())
  if (popupEmpty()) popupWin?.hide()
}

function appState(): AppState {
  return {
    configured: !!config,
    isHub: !!config?.hub,
    hubError,
    conn: client?.status ?? { state: 'connecting' },
    snapshot,
    addresses: localAddresses(),
    port: config?.address.port ?? DEFAULT_PORT,
    userName: userInfo().username.slice(0, 40),
    autoStart: app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin,
    hotkey: config?.hotkey ?? DEFAULT_HOTKEY,
    hotkeyError,
    bar: !!config?.bar?.on,
    update,
    version
  }
}

function refreshApp(): void {
  syncBar()
  applyHotkey()
  const state = appState()
  for (const w of [mainWin, quickWin, barWin]) w?.webContents.send('app', state)
  const online = client?.status.state === 'online'
  tray?.setToolTip(!config ? 'ندا: راه‌اندازی نشده' : online ? 'ندا: وصل' : 'ندا: قطع')
}

function addNotices(list: Notice[]): void {
  // وقتی پنل جلوی چشم است، وضعیت زنده همان‌جا دیده می‌شود.
  const focused = !!mainWin?.isFocused()
  list = list.filter((n) => !focused || (n.chatWith && n.chatWith !== visibleChat))
  if (!list.length) return
  notices = [...notices, ...list].slice(-4)
  for (const n of list) {
    setTimeout(() => dropNotice(n.id), n.tone === 'info' && !n.chatWith ? 5000 : 12_000)
  }
  refreshPopup()
}
function dropNotice(id: string): void {
  if (!notices.some((n) => n.id === id)) return
  notices = notices.filter((n) => n.id !== id)
  refreshPopup()
}

// ---------- شروع و پایان ارتباط ----------

function persist(): void {
  if (config) saveConfig(configFile, config)
}

/** بعد از راه‌اندازی اولیه، ندا با ویندوز بالا میاد؛ از تنظیمات خاموش می‌شه */
function enableAutoStart(): void {
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] })
}

const dbFile = join(app.getPath('userData'), 'neda.db')
const soundDir = join(app.getPath('userData'), 'sounds')
const soundFiles: SoundFiles = {
  read: (id) => readFileSync(join(soundDir, id)).toString('base64'),
  write: (id, data) => {
    mkdirSync(soundDir, { recursive: true })
    writeFileSync(join(soundDir, id), Buffer.from(data, 'base64'))
  },
  remove: (id) => rmSync(join(soundDir, id), { force: true })
}

async function startNetwork(): Promise<void> {
  if (!config) return
  const c = config
  if (c.hub) {
    try {
      store = new Store(dbFile)
      hub = new Hub({
        ...c.hub,
        port: c.address.port,
        host: bindHost,
        files: soundFiles,
        store,
        version,
        save: (data) => {
          c.hub!.data = data
          persist()
        }
      })
      await hub.start()
      hubError = undefined
      const h = hub
      void readInstaller(installerFile).then((f) => f && h.setInstaller(f))
      responder = startResponder(() => ({ ...h.info, port: h.port }), udpPort, bindHost)
    } catch (e) {
      hub = undefined
      const code = (e as NodeJS.ErrnoException).code
      hubError =
        code === 'EADDRINUSE'
          ? `پورت ${c.address.port} رو برنامه‌ی دیگه‌ای گرفته.`
          : `سیستم مرکزی روشن نشد (${code ?? (e as Error).message}).`
      console.error('[hub]', e)
    }
  }
  const relocate = async (): Promise<{ host: string; port: number } | undefined> => {
    if (c.hub || !c.hubId) return undefined
    const found = (await findHubs(undefined, udpPort)).find((h) => h.hubId === c.hubId)
    if (found) {
      c.address = { ...c.address, host: found.host, port: found.port }
      persist()
    }
    return found && { host: found.host, port: found.port }
  }
  client = new HubClient(c.me, { ...c.address }, relocate)
  client.on('status', (s) => {
    if (s.state !== 'online') snapshot = undefined
    if (s.state === 'denied') incoming = []
    if (s.state !== 'online') refreshPopup()
    refreshApp()
  })
  client.on('pinned', (fingerprint) => {
    c.address.fingerprint = fingerprint
    persist()
  })
  client.on('state', (s) => {
    const news = diffNotices(snapshot, s)
    const waiting = (x?: Snapshot): string => (x?.pending ?? []).map((p) => p.id).join()
    const changed = waiting(snapshot) !== waiting(s)
    snapshot = s
    // اگر همان سیستم بعداً دوباره درخواست داد، باز هم نشانش بده
    for (const id of hiddenRequests) if (!s.pending.some((p) => p.id === id)) hiddenRequests.delete(id)
    if (changed) refreshPopup()
    if (c.hubId !== s.workspace.hubId) {
      c.hubId = s.workspace.hubId
      persist()
    }
    refreshApp()
    addNotices(news)
  })
  client.on('incoming', (alerts) => {
    incoming = alerts
    refreshPopup()
  })
  client.on('hub', (h) => {
    if (update?.state === 'downloading' || update?.state === 'installing') return
    const offer = !c.hub && h.installer && isNewer(h.version, version)
    if (offer === !!update) return
    update = offer ? { version: h.version, state: 'available' } : undefined
    refreshApp()
    if (offer) {
      addNotices([{ id: `update:${h.version}`, who: 'ندا', about: 'پنجره‌ی ندا رو باز کن و نصبش کن', text: 'نسخه‌ی جدید آماده‌ست', tone: 'info' }])
    }
  })
  client.on('chat', (m) => {
    mainWin?.webContents.send('chat', m)
    const from = snapshot?.devices.find((d) => d.id === m.from)
    if (!from || snapshot?.self.dnd) return
    addNotices([{ id: `chat:${m.id}`, who: from.name, about: 'چت', text: m.text, tone: 'info', chatWith: m.from }])
  })
  client.start()
  refreshApp()
}

async function stopNetwork(): Promise<void> {
  client?.removeAllListeners()
  client?.stop()
  client = undefined
  responder?.close()
  responder = undefined
  await hub?.stop()
  hub = undefined
  store?.close()
  store = undefined
  hubError = undefined
  update = undefined
  snapshot = undefined
  incoming = []
  notices = []
  refreshPopup()
}

function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer()
    probe.once('error', () => resolve(false))
    probe.listen({ port, host: bindHost }, () => probe.close(() => resolve(true)))
  })
}

/** کلاینت‌ها پورت جدید را با جستجوی خودکار پیدا می‌کنند */
async function changePort(port: number): Promise<Result> {
  if (!config?.hub) return fail('پورت فقط روی سیستم مرکزی عوض می‌شه.')
  const old = config.address.port
  if (port === old && !hubError) return { ok: true, data: null }
  // قبل از قطع کردن بقیه مطمئن می‌شویم پورت جدید آزاد است
  if (!(await portFree(port))) return fail(`پورت ${port} رو برنامه‌ی دیگه‌ای گرفته یا ویندوز اجازه‌اش رو نمی‌ده. یکی دیگه انتخاب کن.`)
  await stopNetwork()
  config.address.port = port
  await startNetwork()
  if (hubError) {
    const error = hubError
    await stopNetwork()
    config.address.port = old
    await startNetwork()
    return fail(error)
  }
  persist()
  return { ok: true, data: null }
}

async function installUpdate(): Promise<void> {
  if (!update || !config || !client?.target.fingerprint) return
  if (update.state === 'downloading' || update.state === 'installing') return
  const next = update.version
  const { host, port, fingerprint } = client.target
  const dest = join(app.getPath('userData'), 'updates', 'Neda-Setup.exe')
  const set = (u: Partial<UpdateState>): void => {
    update = { version: next, state: 'downloading', ...u }
    refreshApp()
  }
  try {
    set({ percent: 0 })
    await downloadUpdate({
      host,
      port,
      fingerprint: fingerprint!,
      deviceId: config.me.deviceId,
      token: config.me.token,
      dest,
      onProgress: (percent) => set({ percent })
    })
    set({ state: 'installing' })
    if (!app.isPackaged) return
    // ویندوز اینجا اجازه‌ی مدیر سیستم می‌خواهد؛ اگر رد شود برنامه باز می‌ماند.
    const error = await shell.openPath(dest)
    if (error) throw new Error('نصب شروع نشد. دوباره امتحان کن و اجازه‌ی ویندوز رو تأیید کن.')
    app.quit()
  } catch (e) {
    set({ state: 'failed', error: (e as Error).message })
  }
}

// ---------- ارتباط با پنجره‌ها ----------

const personSchema = z.object({
  name: z.string().trim().min(1).max(40),
  title: z.string().trim().min(1).max(40)
})
const setupSchema = personSchema.extend({ workspace: z.string().trim().min(1).max(40) })
const joinSchema = personSchema.extend({
  host: z.string().trim().regex(/^[\w.:-]{1,253}$/),
  port: z.number().int().min(1).max(65535)
})
// UDP و TCP با هم تداخل ندارند، ولی جدا بودنشان عیب‌یابی را ساده می‌کند
const portSchema = z.number().int().min(1024).max(65535).refine((n) => n !== DISCOVERY_PORT)
const prefsSchema = z.object({
  hotkey: z
    .string()
    .regex(/^$|^(Control\+)?(Alt\+)?(Shift\+)?([A-Z0-9]|F\d{1,2}|Space)$/)
    .refine((k) => k === '' || /Control|Alt|F\d/.test(k))
    .optional(),
  bar: z.boolean().optional()
})
const newIdentity = (p: { name: string; title: string }): Config['me'] => ({
  deviceId: randomUUID(),
  token: randomBytes(32).toString('hex'),
  name: p.name,
  title: p.title
})
const fail = (error: string): Result<never> => ({ ok: false, error })

function registerIpc(): void {
  ipcMain.handle('app:get', () => appState())
  ipcMain.handle('popup:get', () => popupState())
  ipcMain.handle('hubs:find', () => findHubs(undefined, udpPort))
  ipcMain.handle('call', async (_, method: Method, params: unknown): Promise<Result> => {
    if (!Object.hasOwn(methods, method)) return fail('درخواست نامعتبر')
    if (!client) return fail('ارتباط با سیستم مرکزی قطعه.')
    try {
      return { ok: true, data: await client.call(method, params as never) }
    } catch (e) {
      return fail((e as Error).message)
    }
  })
  ipcMain.handle('hub:setup', async (_, raw: unknown): Promise<Result> => {
    const p = setupSchema.safeParse(raw)
    if (!p.success) return fail('همه‌ی خونه‌ها رو پر کن (حداکثر ۴۰ حرف).')
    if (config) return fail('این سیستم قبلاً راه‌اندازی شده.')
    const me = newIdentity(p.data)
    const notAfterDate = new Date()
    notAfterDate.setFullYear(notAfterDate.getFullYear() + 20)
    const pems = await generate([{ name: 'commonName', value: 'Neda' }], {
      keyType: 'ec',
      curve: 'P-256',
      algorithm: 'sha256',
      notAfterDate
    })
    const data: HubData = {
      hubId: randomUUID(),
      name: p.data.workspace,
      staffToStaff: false,
      devices: [
        { id: me.deviceId, tokenHash: hashToken(me.token), name: me.name, title: me.title, level: 'owner' }
      ],
      access: {},
      buttons: {}
    }
    const fingerprint = new X509Certificate(pems.cert).fingerprint256
    config = {
      me,
      address: { host: '127.0.0.1', port: hubPort, fingerprint },
      hubId: data.hubId,
      hub: { data, cert: pems.cert, key: pems.private, fingerprint }
    }
    persist()
    enableAutoStart()
    await startNetwork()
    return { ok: true, data: null }
  })
  ipcMain.handle('hub:join', async (_, raw: unknown): Promise<Result> => {
    const p = joinSchema.safeParse(raw)
    if (!p.success) return fail('نام، سمت و آدرس رو درست وارد کن.')
    if (config) return fail('این سیستم قبلاً راه‌اندازی شده.')
    config = { me: newIdentity(p.data), address: { host: p.data.host, port: p.data.port } }
    persist()
    enableAutoStart()
    await startNetwork()
    return { ok: true, data: null }
  })
  let changingPort = false
  ipcMain.handle('hub:port', async (_, raw: unknown): Promise<Result> => {
    const p = portSchema.safeParse(raw)
    if (!p.success) return fail(`یه عدد بین ۱۰۲۴ تا ۶۵۵۳۵ وارد کن، به‌جز ${DISCOVERY_PORT}.`)
    if (changingPort) return fail('یه تغییر دیگه در حال انجامه.')
    changingPort = true
    try {
      return await changePort(p.data)
    } finally {
      changingPort = false
    }
  })
  ipcMain.handle('leave', async (): Promise<Result<boolean>> => {
    if (!config) return { ok: true, data: true }
    if (snapshot || config.hub) {
      const { response } = await dialog.showMessageBox(mainWin!, {
        type: 'warning',
        buttons: ['انصراف', 'قطع ارتباط'],
        defaultId: 0,
        cancelId: 0,
        title: 'ندا',
        message: config.hub ? 'این سیستم مرکزیه. مطمئنی؟' : 'ارتباط این سیستم قطع بشه؟',
        detail: config.hub
          ? 'ارتباط همه‌ی سیستم‌ها قطع می‌شه و نقش‌ها، دسترسی‌ها و دکمه‌ها پاک می‌شن. این کار برگشت نداره.'
          : 'برای وصل شدن دوباره، مدیر اصلی باید این سیستم رو از نو تأیید کنه.'
      })
      if (response !== 1) return { ok: true, data: false }
    }
    await stopNetwork()

    rmSync(configFile, { force: true })
    for (const end of ['', '-wal', '-shm']) rmSync(dbFile + end, { force: true })
    rmSync(soundDir, { recursive: true, force: true })
    config = undefined
    quickWin?.hide()
    refreshApp()
    return { ok: true, data: true }
  })
  ipcMain.handle('autostart', (_, on: unknown) => {
    app.setLoginItemSettings({ openAtLogin: on === true, args: ['--hidden'] })
    refreshApp()
  })
  ipcMain.on('popup:height', (_, px: unknown) => {
    if (typeof px !== 'number' || !Number.isFinite(px) || !popupWin) return
    if (popupEmpty()) return
    placePopup(px)
    // showInactive: پنجره میاد جلو ولی کیبورد را از برنامه‌ی فعلی نمی‌گیرد.
    if (!popupWin.isVisible()) popupWin.showInactive()
    popupWin.moveTop()
  })
  ipcMain.on('notice:dismiss', (_, id: unknown) => dropNotice(String(id)))
  ipcMain.on('update:install', () => void installUpdate())
  ipcMain.on('ask-again', () => client?.restart())
  ipcMain.on('request:hide', (_, id: unknown) => {
    hiddenRequests.add(String(id))
    refreshPopup()
  })
  ipcMain.on('main:open', () => openMain())
  ipcMain.on('chat:open', (_, id: unknown) => {
    openMain()
    mainWin?.webContents.send('open-chat', String(id))
    notices = notices.filter((n) => n.chatWith !== id)
    refreshPopup()
  })
  ipcMain.on('chat:visible', (_, id: unknown) => (visibleChat = String(id)))
  ipcMain.on('quick:open', () => openQuick())
  ipcMain.on('quick:hide', () => quickWin?.hide())
  ipcMain.on('window:height', (e, px: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win || (win !== quickWin && win !== barWin)) return
    if (typeof px !== 'number' || !Number.isFinite(px)) return
    const { x, y, width } = win.getBounds()
    const max = screen.getDisplayMatching(win.getBounds()).workArea.height - 40
    win.setBounds({ x, y, width, height: Math.min(Math.max(60, Math.ceil(px)), max) })
  })
  ipcMain.handle('prefs', (_, raw: unknown): Result => {
    const p = prefsSchema.safeParse(raw)
    if (!p.success || !config) return fail('این کلید قابل استفاده نیست.')
    if (p.data.bar !== undefined) config.bar = { ...config.bar, on: p.data.bar }
    if (p.data.hotkey !== undefined) {
      const old = config.hotkey
      config.hotkey = p.data.hotkey
      applyHotkey()
      if (hotkeyError) {
        config.hotkey = old
        applyHotkey()
        refreshApp()
        return fail('برنامه‌ی دیگه‌ای از این کلید استفاده می‌کنه. یکی دیگه انتخاب کن.')
      }
    }
    persist()
    refreshApp()
    return { ok: true, data: null }
  })
}

async function confirmQuit(): Promise<void> {
  if (config?.hub) {
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      buttons: ['انصراف', 'خروج'],
      defaultId: 0,
      cancelId: 0,
      title: 'ندا',
      message: 'این سیستم مرکزیه',
      detail: 'اگه از ندا خارج بشی، ارتباط همه‌ی سیستم‌ها قطع می‌شه.'
    })
    if (response !== 1) return
  }
  app.quit()
}

// ---------- شروع برنامه ----------

app.on('second-instance', openMain)
app.on('before-quit', () => (quitting = true))
app.on('will-quit', () => globalShortcut.unregisterAll())
app.on('window-all-closed', () => {})
app.on('web-contents-created', (_, wc) => {
  wc.on('will-navigate', (e) => e.preventDefault())
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
})

void app.whenReady().then(async () => {
  Menu.setApplicationMenu(null)
  // فقط میکروفون، فقط برای پنجره‌های خود برنامه
  session.defaultSession.setPermissionRequestHandler((_, permission, done, details) => {
    const types = 'mediaTypes' in details ? details.mediaTypes : undefined
    done(permission === 'media' && !!types?.length && types.every((t) => t === 'audio'))
  })
  config = loadConfig(configFile)
  // فایل آپدیت قبلی دیگر لازم نیست
  rmSync(join(app.getPath('userData'), 'updates'), { recursive: true, force: true })
  registerIpc()
  tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16, quality: 'best' }))
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'باز کردن ندا', click: openMain },
      { label: 'پیام فوری', click: openQuick },
      { type: 'separator' },
      { label: 'خروج', click: () => void confirmQuit() }
    ])
  )
  tray.on('click', openMain)
  createPopup()
  createMain(!process.argv.includes('--hidden') || !config)
  await startNetwork()
  refreshApp()
})
