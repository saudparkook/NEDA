// مطب نمایشی: پزشک، منشی و دستیار، هر کدام یک برنامه‌ی جدا روی همین سیستم.
// اجرا: npm run demo    |    پایان: Ctrl+C
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Page, sleep, until } from './page.mjs'

const electron = createRequire(import.meta.url)('electron')
const root = mkdtempSync(join(tmpdir(), 'neda-demo-'))
const people = [
  { id: 'doctor', name: 'دکتر احمدی', title: 'پزشک', port: 9341, at: 0.5 },
  { id: 'sec', name: 'خانم رضایی', title: 'منشی', port: 9342, at: 0 },
  { id: 'helper', name: 'آقای کریمی', title: 'دستیار', port: 9343, at: 1 }
]
const procs = []
let ending = false
async function end(code = 0) {
  if (ending) return
  ending = true
  for (const p of procs) p.kill()
  await sleep(1000)
  try {
    rmSync(root, { recursive: true, force: true })
  } catch {
    // پوشه‌ی موقت است؛ ویندوز بعداً پاکش می‌کند
  }
  process.exit(code)
}
process.on('SIGINT', () => void end())
process.on('SIGTERM', () => void end())

try {
  for (const p of people) {
    const child = spawn(electron, [`--inspect=127.0.0.1:${p.port + 100}`, '.', `--remote-debugging-port=${p.port}`], {
      env: { ...process.env, NEDA_PROFILE: join(root, p.id), NEDA_PORT: '47991', NEDA_UDP: '47897', NEDA_HOST: '127.0.0.1', NEDA_POPUP_AT: String(p.at) },
      stdio: 'ignore'
    })
    procs.push(child)
    child.once('exit', () => procs.every((x) => x.exitCode !== null || x.signalCode) && void end())
  }
  const [dr, ...staff] = await Promise.all(people.map((p) => Page.open(p.port, '#main')))
  const mains = await Promise.all(people.map((p) => Page.open(p.port + 100, '')))
  const arg = (o) => JSON.stringify(o)
  await dr.see('ندا رو راه بندازیم')
  await dr.js(`window.neda.setupHub(${arg({ workspace: 'مطب نمایشی', name: people[0].name, title: people[0].title })})`)
  await until(() => dr.js(`window.neda.getApp().then((a) => !!a.snapshot)`), 'hub ready')
  for (const [i, page] of staff.entries()) {
    const { name, title } = people[i + 1]
    await page.js(`window.neda.joinHub(${arg({ host: '127.0.0.1', port: 47991, name, title })})`)
    await until(
      () => dr.js(`window.neda.getApp().then(async (a) => { const p = a.snapshot.pending[0]; return !!p && (await window.neda.call('device.approve', { deviceId: p.id, level: 'staff' })).ok })`),
      `approve ${name}`
    )
  }
  // پزشک وسط، منشی و دستیار دو طرف
  for (const [i, m] of mains.entries()) {
    await m.js(`(() => {
      const { BrowserWindow, screen } = process.mainModule.require('electron')
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('#main'))
      const a = screen.getPrimaryDisplay().workArea
      const side = Math.max(420, Math.round(a.width * 0.25)), top = a.y + Math.round(a.height * 0.3), h = Math.max(560, Math.round(a.height * 0.7))
      const mid = Math.max(420, a.width - 2 * side)
      w.setBounds([{ x: a.x + side, y: top, width: mid, height: h }, { x: a.x, y: top, width: side, height: h }, { x: a.x + a.width - side, y: top, width: side, height: h }][${i}])
    })()`)
  }
  for (const p of [dr, ...staff, ...mains]) p.ws.close()
  console.log('DEMO READY')
} catch (e) {
  console.error('DEMO FAILED', e.message)
  await end(1)
}
