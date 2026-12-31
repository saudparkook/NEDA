import DeleteIcon from '@mui/icons-material/DeleteOutlined'
import PlayIcon from '@mui/icons-material/PlayArrow'
import { Alert, Button, Card, FormControlLabel, IconButton, Stack, Switch, TextField, Typography } from '@mui/material'
import { useRef, useState, type KeyboardEvent } from 'react'
import type { AppState } from '../../shared/bridge'
import { AUDIO_TYPES, DEFAULT_PORT, MAX_AUDIO_BYTES, type AudioType, type Snapshot } from '../../shared/protocol'
import { play } from './sound'
import { useCall, useToast } from './toast'
import { toBase64 } from './Voice'

const pretty = (k: string): string => k.replace('Control', 'Ctrl').replaceAll('+', ' + ')

function accelerator(e: KeyboardEvent): string | undefined {
  const key = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : /^Digit\d$/.test(e.code) ? e.code.slice(5) : /^F\d+$|^Space$/.test(e.code) ? e.code : undefined
  if (!key || !(e.ctrlKey || e.altKey || key.startsWith('F'))) return undefined
  return [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+')
}

export function Hotkey({ app, boss }: { app: AppState; boss: boolean }) {
  const toast = useToast()
  const [listening, setListening] = useState(false)
  const save = async (hotkey: string): Promise<void> => {
    const r = await window.neda.setPrefs({ hotkey })
    toast(r.ok ? 'ذخیره شد' : r.error, r.ok ? 'success' : 'error')
  }
  return (
    <Card variant="outlined" sx={{ p: 2 }}>
      <Typography variant="h6" component="h2" sx={{ mb: 2 }}>
        دسترسی سریع
      </Typography>
      <Stack direction="row" sx={{ gap: 1, alignItems: 'flex-start' }}>
        <TextField
          size="small"
          label="کلید میانبر پیام فوری"
          helperText={listening ? 'حالا کلیدها رو با هم بزن؛ مثلاً Ctrl و یک حرف' : 'برای عوض کردن، اینجا کلیک کن'}
          value={listening ? '…' : app.hotkey ? pretty(app.hotkey) : 'خاموش'}
          onFocus={() => setListening(true)}
          onBlur={() => setListening(false)}
          onKeyDown={(e) => {
            if (e.key === 'Tab') return
            e.preventDefault()
            const k = accelerator(e)
            if (!k) return
            ;(e.target as HTMLElement).blur()
            void save(k)
          }}
          slotProps={{ htmlInput: { readOnly: true, dir: 'ltr' } }}
          sx={{ width: 280 }}
        />
        {app.hotkey && <Button onClick={() => void save('')}>خاموش کن</Button>}
      </Stack>
      {app.hotkeyError && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          برنامه‌ی دیگه‌ای از این کلید استفاده می‌کنه. یکی دیگه انتخاب کن.
        </Alert>
      )}
      {boss && (
        <FormControlLabel
          sx={{ mt: 1 }}
          control={<Switch checked={app.bar} onChange={(_, bar) => void window.neda.setPrefs({ bar })} />}
          label="نوار شناور با پنج دکمه‌ی اول، همیشه روی صفحه"
        />
      )}
    </Card>
  )
}

/** پورت سیستم مرکزی؛ هم در تنظیمات و هم وقتی پورت قبلی گرفته شده */
export function PortField({ app }: { app: AppState }) {
  const toast = useToast()
  const [text, setText] = useState(String(app.port))
  const [busy, setBusy] = useState(false)
  // عدد فارسی و عربی هم پذیرفته می‌شود
  const port = Number(text.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0)).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)))
  const save = async (): Promise<void> => {
    setBusy(true)
    const r = await window.neda.setPort(port)
    toast(r.ok ? 'پورت عوض شد. بقیه تا چند ثانیه‌ی دیگه خودشون وصل می‌شن.' : r.error, r.ok ? 'success' : 'error')
    setBusy(false)
  }
  return (
    <Stack direction="row" sx={{ gap: 1, alignItems: 'flex-start', textAlign: 'start' }}>
      <TextField
        size="small"
        label="پورت ارتباط"
        helperText={`پیش‌فرض ${DEFAULT_PORT}. فقط اگه برنامه‌ی دیگه‌ای گرفته باشدش عوضش کن.`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        slotProps={{ htmlInput: { dir: 'ltr', inputMode: 'numeric', maxLength: 5 } }}
        sx={{ width: 280 }}
      />
      <Button variant="outlined" loading={busy} disabled={!port || (port === app.port && !app.hubError)} onClick={() => void save()}>
        تغییر پورت
      </Button>
    </Stack>
  )
}

const aliases: Record<string, AudioType> = {
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/mp3': 'audio/mpeg',
  'audio/x-m4a': 'audio/mp4',
  'video/webm': 'audio/webm'
}

export function Sounds({ s }: { s: Snapshot }) {
  const call = useCall()
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)

  const add = async (file: File): Promise<void> => {
    const mime = aliases[file.type] ?? (file.type as AudioType)
    if (!AUDIO_TYPES.includes(mime)) return toast('این نوع فایل پشتیبانی نمی‌شه. mp3، wav، ogg یا m4a انتخاب کن.', 'error')
    if (file.size > MAX_AUDIO_BYTES) return toast('حجم فایل باید کمتر از ۱ مگابایت باشه.', 'error')
    const ctx = new AudioContext()
    try {
      const { duration } = await ctx.decodeAudioData(await file.arrayBuffer())
      if (duration > 15) return toast('صدای هشدار باید حداکثر ۱۵ ثانیه باشه.', 'error')
    } catch {
      return toast('این فایل صوتی باز نمی‌شه.', 'error')
    } finally {
      void ctx.close()
    }
    const name = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 40) || 'صدا'
    await call('sound.add', { name, mime, data: await toBase64(file) }, 'اضافه شد')
  }

  return (
    <Card variant="outlined" sx={{ p: 2 }}>
      <Typography variant="h6" component="h2">
        صداهای دلخواه
      </Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1 }}>
        حداکثر ۱۵ ثانیه و ۱ مگابایت. توی ویرایش هر دکمه می‌تونی انتخابشون کنی.
      </Typography>
      {s.sounds.map((x) => (
        <Stack key={x.id} direction="row" sx={{ alignItems: 'center' }}>
          <Typography sx={{ flex: 1, overflowWrap: 'anywhere' }}>{x.name}</Typography>
          <IconButton aria-label={`پخش ${x.name}`} onClick={() => play(`custom:${x.id}`)}>
            <PlayIcon />
          </IconButton>
          {(x.mine || s.self.level === 'owner') && (
            <IconButton aria-label={`حذف ${x.name}`} onClick={() => void call('sound.delete', { id: x.id }, 'حذف شد')}>
              <DeleteIcon />
            </IconButton>
          )}
        </Stack>
      ))}
      <input
        ref={input}
        hidden
        type="file"
        accept="audio/*"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void add(f)
        }}
      />
      <Button variant="outlined" sx={{ mt: 1 }} onClick={() => input.current?.click()}>
        افزودن صدا
      </Button>
    </Card>
  )
}
