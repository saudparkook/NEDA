// کنترل پنجره‌های برنامه از بیرون؛ مشترک بین e2e و demo
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import WebSocket from 'ws'

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const until = async (fn, what, ms = 12000) => {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn().catch(() => undefined)
    if (v) return v
    if (Date.now() > end) throw new Error(`timeout: ${what}`)
    await sleep(60)
  }
}

export class Page {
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
  async shot(shots, name) {
    await sleep(350)
    const { result } = await this.cmd('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(shots, `${name}.png`), Buffer.from(result.data, 'base64'))
  }
}
