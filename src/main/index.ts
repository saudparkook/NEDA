import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, screen, session, Tray } from 'electron'
import type { Socket } from 'node:dgram'
import { randomBytes, randomUUID, X509Certificate } from 'node:crypto'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { generate } from 'selfsigned'
import { z } from 'zod'
import type { AppState, Notice, PopupState, Result } from '../shared/bridge'
import { DEFAULT_PORT, methods, type IncomingAlert, type Method, type Snapshot } from '../shared/protocol'
import { HubClient } from './client'
import { loadConfig, saveConfig, type Config } from './config'
import { findHubs, localAddresses, startResponder } from './discovery'
import { Hub, hashToken, type HubData } from './hub'
import { diffNotices } from './notices'

// فقط برای توسعه: اجرای چند نسخه‌ی جدا (با پوشه و پورت جدا) روی یک سیستم
const profile = !app.isPackaged && process.env.NEDA_PROFILE
if (profile) app.setPath('userData', profile)
const hubPort = (!app.isPackaged && Number(process.env.NEDA_PORT)) || DEFAULT_PORT
const bindHost = (!app.isPackaged && process.env.NEDA_HOST) || undefined

app.setAppUserModelId('ir.neda.app')
if (!app.requestSingleInstanceLock()) app.exit(0)

const POPUP_WIDTH = 440
const configFile = join(app.getPath('userData'), 'config.json')
let config: Config | undefined
let hub: Hub | undefined
let hubError: string | undefined
let responder: Socket | undefined
let client: HubClient | undefined
let snapshot: Snapshot | undefined
let incoming: IncomingAlert[] = []
let notices: Notice[] = []
let mainWin: BrowserWindow | undefined
let popupWin: BrowserWindow | undefined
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
    x: Math.round(area.x + (area.width - POPUP_WIDTH) / 2),
    y: area.y + 24,
    width: POPUP_WIDTH,
    height: h
  })
}

function refreshPopup(): void {
  popupWin?.webContents.send('popup', { incoming, notices } satisfies PopupState)
  if (!incoming.length && !notices.length) popupWin?.hide()
}

function appState(): AppState {
  return {
    configured: !!config,
    isHub: !!config?.hub,
    hubError,
    conn: client?.status ?? { state: 'connecting' },
    snapshot,
    addresses: localAddresses(),
    autoStart: app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin,
    version: app.getVersion()
  }
}

function refreshApp(): void {
  mainWin?.webContents.send('app', appState())
  const online = client?.status.state === 'online'
  tray?.setToolTip(!config ? 'ندا: راه‌اندازی نشده' : online ? 'ندا: وصل' : 'ندا: قطع')
}

function addNotices(list: Notice[]): void {
  // وقتی پنل جلوی چشم است، وضعیت زنده همان‌جا دیده می‌شود.
  if (!list.length || mainWin?.isFocused()) return
  notices = [...notices, ...list].slice(-4)
  for (const n of list) {
    setTimeout(() => dropNotice(n.id), n.tone === 'info' ? 5000 : 12_000)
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

async function startNetwork(): Promise<void> {
  if (!config) return
  const c = config
  if (c.hub) {
    try {
      hub = new Hub({
        ...c.hub,
        port: c.address.port,
        host: bindHost,
        save: (data) => {
          c.hub!.data = data
          persist()
        }
      })
      await hub.start()
      hubError = undefined
      const h = hub
      responder = startResponder(() => ({ ...h.info, port: h.port }), undefined, bindHost)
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
    const found = (await findHubs()).find((h) => h.hubId === c.hubId)
    if (found) {
      c.address = { ...c.address, host: found.host, port: found.port }
      persist()
    }
    return found && { host: found.host, port: found.port }
  }
  client = new HubClient(c.me, { ...c.address }, relocate)
  client.on('status', (s) => {
    if (s.state !== 'online') snapshot = undefined
    if (s.state === 'denied') {
      incoming = []
      refreshPopup()
    }
    refreshApp()
  })
  client.on('pinned', (fingerprint) => {
    c.address.fingerprint = fingerprint
    persist()
  })
  client.on('state', (s) => {
    const news = diffNotices(snapshot, s)
    snapshot = s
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
  hubError = undefined
  snapshot = undefined
  incoming = []
  notices = []
  refreshPopup()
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
const newIdentity = (p: { name: string; title: string }): Config['me'] => ({
  deviceId: randomUUID(),
  token: randomBytes(32).toString('hex'),
  name: p.name,
  title: p.title
})
const fail = (error: string): Result<never> => ({ ok: false, error })

function registerIpc(): void {
  ipcMain.handle('app:get', () => appState())
  ipcMain.handle('popup:get', (): PopupState => ({ incoming, notices }))
  ipcMain.handle('hubs:find', () => findHubs())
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
    config = undefined
    refreshApp()
    return { ok: true, data: true }
  })
  ipcMain.handle('autostart', (_, on: unknown) => {
    app.setLoginItemSettings({ openAtLogin: on === true, args: ['--hidden'] })
    refreshApp()
  })
  ipcMain.on('popup:height', (_, px: unknown) => {
    if (typeof px !== 'number' || !Number.isFinite(px) || !popupWin) return
    if (!incoming.length && !notices.length) return
    placePopup(px)
    // showInactive: پنجره میاد جلو ولی کیبورد را از برنامه‌ی فعلی نمی‌گیرد.
    if (!popupWin.isVisible()) popupWin.showInactive()
    popupWin.moveTop()
  })
  ipcMain.on('notice:dismiss', (_, id: unknown) => dropNotice(String(id)))
  ipcMain.on('main:open', () => openMain())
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
app.on('window-all-closed', () => {})
app.on('web-contents-created', (_, wc) => {
  wc.on('will-navigate', (e) => e.preventDefault())
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
})

void app.whenReady().then(async () => {
  Menu.setApplicationMenu(null)
  session.defaultSession.setPermissionRequestHandler((_, __, done) => done(false))
  config = loadConfig(configFile)
  registerIpc()
  tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16, quality: 'best' }))
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'باز کردن ندا', click: openMain },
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
