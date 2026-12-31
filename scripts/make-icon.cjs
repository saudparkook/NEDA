// build/icon.svg -> resources/icon.png | اجرا: npm run icon
const { app, BrowserWindow } = require('electron')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const svg = readFileSync(join(__dirname, '../build/icon.svg'), 'utf8')
  const win = new BrowserWindow({ show: false })
  await win.loadURL('data:text/html,<body></body>')
  const url = await win.webContents.executeJavaScript(`new Promise((ok, no) => {
    const img = new Image(512, 512)
    img.onerror = () => no(new Error('svg'))
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = c.height = 512
      c.getContext('2d').drawImage(img, 0, 0, 512, 512)
      ok(c.toDataURL('image/png'))
    }
    img.src = 'data:image/svg+xml,' + encodeURIComponent(${JSON.stringify(svg)})
  })`)
  writeFileSync(join(__dirname, '../resources/icon.png'), Buffer.from(url.split(',')[1], 'base64'))
  app.exit(0)
}).catch((e) => { console.error(e); app.exit(1) })
