// دو نسخه‌ی واقعی برنامه را کنار هم اجرا و مثل کاربر امتحان می‌کند.
// اجرا: npm run build && npm run e2e
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import WebSocket from 'ws'

const electron = createRequire(import.meta.url)('electron')
const root = mkdtempSync(join(tmpdir(), 'neda-e2e-'))
const shots = process.argv[2] ?? join(root, 'shots')
mkdirSync(shots, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (fn, what, ms = 12000) => {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn().catch(() => undefined)
    if (v) return v
    if (Date.now() > end) throw new Error(`timeout: ${what}`)
    await sleep(60)
  }
}

class Page {
  static async open(port, hash) {
    const t = await until(async () => {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
      return list.find((x) => !hash || x.url.endsWith(hash))
    }, `page ${hash}`)
    const p = new Page()
    p.ws = new WebSocket(t.webSocketDebuggerUrl)
    p.n = 0
    p.wait = new Map()
    p.errors = []
    p.ws.on('message', (m) => {
      const d = JSON.parse(m)
      if (d.id) p.wait.get(d.id)?.(d)
      if (d.method === 'Runtime.exceptionThrown') p.errors.push(d.params.exceptionDetails.exception?.description)
      if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') p.errors.push(d.params.entry.text)
    })
    await new Promise((r) => p.ws.once('open', r))
    await p.cmd('Runtime.enable')
    await p.cmd('Log.enable')
    return p
  }
  cmd(method, params = {}) {
    const id = ++this.n
    this.ws.send(JSON.stringify({ id, method, params }))
    return new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error(`no reply: ${method}`)), 4000)
      this.wait.set(id, (d) => (clearTimeout(t), ok(d)))
    })
  }
  async js(expression) {
    const { result } = await this.cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description)
    return result.result.value
  }
  /** وضعیت واقعی پنجره‌ی اعلان از خود Electron؛ فقط برای اتصال به پردازه‌ی اصلی */
  win(title) {
    return this.js(`(() => {
      const w = process.mainModule.require('electron').BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('${title}'))
      return w && { visible: w.isVisible(), focused: w.isFocused(), height: w.getBounds().height } })()`)
  }
  popup() {
    return this.js(`(() => {
      const w = process.mainModule.require('electron').BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('#popup'))
      return { visible: w.isVisible(), focused: w.isFocused(), top: w.isAlwaysOnTop(), height: w.getBounds().height } })()`)
  }
  see(text) {
    return until(() => this.js(`document.body.innerText.includes(${JSON.stringify(text)})`), `see "${text}"`)
  }
  click(text) {
    return until(() => this.js(`(() => {
      const els = [...document.querySelectorAll('button,[role=button],[role=tab],[role=option],[role=combobox],label')]
      const name = (e) => (e.getAttribute('aria-label') ?? e.innerText).trim()
      const el = els.find((e) => !e.disabled && name(e) === ${JSON.stringify(text)}) ?? els.find((e) => !e.disabled && name(e).includes(${JSON.stringify(text)}))
      el?.click(); return !!el })()`), `click "${text}"`)
  }
  async type(label, text) {
    await until(() => this.js(`(() => {
      const l = [...document.querySelectorAll('label')].find((x) => x.innerText.includes(${JSON.stringify(label)}))
      const i = l && document.getElementById(l.htmlFor); i?.focus(); i?.select(); return !!i })()`), `field "${label}"`)
    await this.cmd('Input.insertText', { text })
  }
  async shot(name) {
    await sleep(350)
    const { result } = await this.cmd('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(shots, `${name}.png`), Buffer.from(result.data, 'base64'))
  }
}

const procs = []
let opened = {}
const setup = join(root, 'fake-setup.exe')
writeFileSync(setup, Buffer.alloc(20_000_000, 1))
function launch(name, port, extra = {}) {
  const p = spawn(electron, [`--inspect=127.0.0.1:${port + 100}`, '--use-fake-device-for-media-stream', '.', `--remote-debugging-port=${port}`], {
    env: { ...process.env, NEDA_PROFILE: join(root, name), NEDA_PORT: '47990', NEDA_HOST: '127.0.0.1', ...extra },
    stdio: ['ignore', 'ignore', 'pipe']
  })
  p.stderr.on('data', (d) => /Error|\[hub\]|\[config\]/.test(d) && console.error(name, String(d).slice(0, 400)))
  procs.push(p)
  return p
}
/** همان دکمه‌ی ضربدر پنجره */
function closeWindow(pid) {
  execFileSync('powershell', ['-NoProfile', '-Command', `[void](Get-Process -Id ${pid}).CloseMainWindow()`])
}
setTimeout(() => {
  console.error('FAIL: took too long')
  for (const p of procs) p.kill()
  process.exit(1)
}, 90_000)
const step = (s) => console.log('ok', s)

try {
  // سیستم مرکزی نسخه‌ی جدیدتری دارد
  launch('doctor', 9331, { NEDA_VERSION: '99.0.0', NEDA_INSTALLER: setup })
  launch('sec', 9332)
  const [dr, drPop, sec, secPop] = await Promise.all([
    Page.open(9331, '#main'), Page.open(9331, '#popup'), Page.open(9332, '#main'), Page.open(9332, '#popup')
  ])
  opened = { dr, drPop, sec, secPop }
  const [drMain, secMain] = await Promise.all([Page.open(9431, ''), Page.open(9432, '')])
  if ((await secMain.popup()).visible) throw new Error('popup visible too early')
  await dr.see('ندا رو راه بندازیم')
  await dr.shot('01-setup')
  await dr.click('اولین سیستم اینجاست')
  await dr.type('نام مجموعه', 'مطب دکتر احمدی')
  await dr.type('نام کاربر', 'دکتر احمدی')
  await dr.type('سمت', 'پزشک')
  await dr.click('راه‌اندازی')
  await dr.see('هنوز سیستمی وصل نشده')
  step('hub setup')

  await sec.click('وصل شدن به ندا')
  await sec.see('مطب دکتر احمدی')
  await sec.shot('02-join')
  await sec.type('نام کاربر', 'خانم رضایی')
  await sec.type('سمت', 'منشی')
  await sec.click('وصل شو')
  await sec.see('منتظر اجازه')
  const code = await sec.js(`document.body.innerText.match(/\\d{6}/)[0]`)
  await drPop.see('می‌خواد وصل بشه')
  await drPop.see(code)
  await until(async () => (await drMain.popup()).visible, 'request popup visible')
  await drPop.shot('03-request')
  await sec.shot('03-pending')
  await dr.click('سیستم‌ها')
  await dr.see(code)
  await dr.shot('04-approve')
  // اول رد، بعد درخواست دوباره و قبول با یک کلیک از روی پاپ‌آپ
  await drPop.click('رد کن')
  await sec.click('درخواست دوباره')
  await drPop.click('وصل کن')
  await sec.see('همه‌چیز آماده‌ست')
  step('discovery, refusal, asking again, one-click approval')
  await dr.shot('05-devices')

  await dr.click('پیام‌ها')
  await dr.click('ارسال بیا داخل')
  await secPop.see('لطفاً بیا داخل')
  const shown = await until(async () => { const w = await secMain.popup(); return w.visible && w }, 'popup visible')
  if (shown.focused || !shown.top) throw new Error(`popup state: ${JSON.stringify(shown)}`)
  await secPop.shot('06-popup-action')
  await dr.see('روی صفحه‌ست')
  await secPop.click('اومدم')
  await dr.see('اومدم')
  step('scenario 1 and 8: popup without focus, quick action')

  await dr.type('چی می‌خوای بگی', 'چند نفر دیگه موندن؟')
  await dr.click('پاسخ متنی')
  await dr.click('ارسال')
  await secPop.see('چند نفر دیگه موندن؟')
  await secPop.type('جواب بنویس', 'سه نفر')
  await secPop.shot('07-popup-reply')
  // پنل دکتر بسته است، پس جواب باید خودش روی صفحه بیاید
  closeWindow(procs[0].pid)
  await until(() => dr.js(`document.visibilityState === 'hidden'`), 'main window hides')
  await secPop.click('ارسال')
  await drPop.see('سه نفر')
  await until(async () => (await drMain.popup()).visible, 'notice visible')
  await drPop.shot('08-doctor-notice')
  step('scenario 2: free text, reply shown on doctor screen while app is closed')

  await dr.js(`window.neda.openMain()`)
  await dr.click('ارسال کمک فوری')
  await secPop.see('فوری بیا')
  await secPop.shot('09-popup-urgent')
  await dr.shot('10-doctor-panel')
  await secPop.click('دیدم، بدون جواب')
  await until(async () => !(await secMain.popup()).visible, 'popup hides')
  step('urgent alert, popup hides afterwards')

  await dr.click('دکمه‌ی جدید')
  await dr.type('اسم دکمه', 'چای')
  await dr.type('متنی که گیرنده', 'لطفاً یه چای بیار')
  await dr.shot('11-button-dialog')
  await dr.click('ذخیره')
  await dr.see('چای')
  await dr.click('تنظیمات')
  await dr.shot('12-settings')
  step('custom button, settings')

  await dr.click('پیام‌ها')
  await dr.click('ضبط صدا')
  await dr.see('تمام شد')
  await sleep(2200)
  await dr.click('تمام شد')
  await dr.see('خودکار پخش بشه')
  await dr.shot('13-voice-composer')
  await dr.click('ارسال')
  await secPop.see('پیام صوتی')
  await secPop.see('در حال پخش')
  await secPop.shot('14-voice-popup')
  await secPop.see('پخش پیام صوتی')
  await secPop.click('دیدم، بدون جواب')
  step('phase 2: record, send, autoplay to the end')

  const key = await drMain.js(`process.mainModule.require('electron').globalShortcut.isRegistered('Control+Alt+M')`)
  if (!key) throw new Error('hotkey not registered')
  await dr.js('window.neda.setPrefs({ bar: true })')
  const bar = await Page.open(9331, '#bar')
  await until(async () => (await drMain.win('#bar'))?.visible, 'bar visible')
  await bar.see('نفر بعدی')
  await bar.shot('15-bar')
  await bar.click('نفر بعدی')
  await secPop.see('نفر بعدی رو بفرست داخل')
  await secPop.click('چشم')
  await bar.click('پیام فوری')
  const quick = await Page.open(9331, '#quick')
  await quick.see('چی می‌خوای بگی')
  await until(async () => (await drMain.win('#quick'))?.visible, 'quick visible')
  await sleep(300)
  await quick.type('چی می‌خوای بگی', 'پرونده رو بیار')
  await quick.shot('16-quick')
  await quick.click('ارسال')
  await secPop.see('پرونده رو بیار')
  await until(async () => !(await drMain.win('#quick')).visible, 'quick hides after sending')
  await secPop.click('دیدم، بدون جواب')
  await dr.js('window.neda.setPrefs({ bar: false })')
  step('phase 2: hotkey, floating bar, quick window')

  await dr.click('چت')
  await until(() => dr.js(`(() => { const el = [...document.querySelectorAll('[role=button]')].find((x) => x.innerText.includes('خانم رضایی')); el?.click(); return !!el })()`), 'chat peer')
  await dr.type('پیام بنویس', 'نوبت ساعت ۵ لغو شد؟')
  await dr.click('فرستادن چت')
  await secPop.see('نوبت ساعت ۵ لغو شد؟')
  await secPop.click('باز کردن')
  await sec.type('پیام بنویس', 'بله، لغو شد')
  await sec.click('فرستادن چت')
  await dr.see('بله، لغو شد')
  await dr.shot('17-chat')
  step('phase 3: chat both ways, notice opens the conversation')

  await dr.js(`window.neda.getApp().then(({ snapshot: s }) => window.neda.call('alert.send', { to: [], content: {
    text: 'جواب آزمایش حساسه', color: 'purple', sound: 'soft', kind: 'action', actions: ['چشم'], urgent: false, private: true, stopOnFirst: false, repeatSec: 0, timeoutSec: 0 } }))`)
  await secPop.see('پیام محرمانه')
  if (await secPop.js(`document.body.innerText.includes('حساسه')`)) throw new Error('private text visible')
  await secPop.shot('18-private')
  await secPop.click('نمایش پیام')
  await secPop.see('حساسه')
  await secPop.click('چشم')
  await dr.click('تاریخچه')
  await dr.see('پیام محرمانه')
  if (await dr.js(`document.body.innerText.includes('حساسه')`)) throw new Error('private text in history')
  await dr.shot('19-history')
  step('phase 3: private message, history')

  procs[1].kill()
  await dr.click('سیستم‌ها')
  await dr.see('آفلاین')
  await dr.click('پیام‌ها')
  await dr.click('ارسال چای')
  await dr.see('نرسید')
  step('scenario 5: offline recipient reported')

  launch('sec', 9333)
  const again = await Page.open(9333, '#main')
  await again.see('همه‌چیز آماده‌ست')
  step('restart keeps pairing')
  await again.see('نسخه‌ی جدید ندا آماده‌ست')
  await again.shot('20-update')
  await again.click('دریافت و نصب')
  await again.see('نسخه‌ی جدید دریافت شد')
  step('phase 4: update offered and downloaded from the hub')

  const errors = [dr, drPop, sec, secPop, bar, quick, again].flatMap((p) => p.errors)
  if (errors.length) throw new Error(`renderer errors:\n${errors.join('\n')}`)
  console.log('PASS', shots)
} catch (e) {
  console.error('FAIL', e.message)
  process.exitCode = 1
  for (const [n, p] of Object.entries(opened)) {
    const s = await Promise.race([p.js("document.visibilityState + ' focus=' + document.hasFocus() + ' | ' + document.body.innerText.slice(0, 500)"), sleep(1500)]).catch(String)
    console.error(`--- ${n}: ${s}`, p.errors)
  }
} finally {
  for (const p of procs) p.kill()
  await sleep(800)
  for (const n of ['doctor', 'sec', 'fake-setup.exe']) {
    try {
      rmSync(join(root, n), { recursive: true, force: true })
    } catch {
      // ویندوز گاهی چند لحظه فایل را نگه می‌دارد
    }
  }
}
process.exit()
