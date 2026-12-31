import DeleteIcon from '@mui/icons-material/DeleteOutlined'
import MicIcon from '@mui/icons-material/MicNone'
import PlayIcon from '@mui/icons-material/PlayArrow'
import StopIcon from '@mui/icons-material/Stop'
import { Button, FormControlLabel, IconButton, Stack, Switch, Typography } from '@mui/material'
import { useEffect, useRef, useState } from 'react'
import { MAX_VOICE_SEC, type AlertContent, type Params } from '../../shared/protocol'
import { loadAudio } from './sound'
import { useToast } from './toast'

export interface Recording {
  blob: Blob
  seconds: number
  autoplay: boolean
}

const clock = (sec: number): string =>
  `${Math.floor(sec / 60).toLocaleString('fa')}:${(sec % 60).toLocaleString('fa', { minimumIntegerDigits: 2 })}`

function micError(e: unknown): string {
  const name = (e as DOMException)?.name
  if (name === 'NotFoundError') return 'میکروفونی پیدا نشد. وصلش کن و دوباره امتحان کن.'
  if (name === 'NotReadableError') return 'میکروفون در دسترس نیست. شاید برنامه‌ی دیگه‌ای گرفته باشدش.'
  return 'ویندوز اجازه‌ی میکروفون نمی‌ده. از تنظیمات ویندوز، بخش Privacy و بعد Microphone روشنش کن.'
}

export async function voiceParams(r: Recording): Promise<Params<'voice.put'>> {
  return { mime: 'audio/webm', data: await toBase64(r.blob) }
}
export function toBase64(blob: Blob): Promise<string> {
  return new Promise((ok, no) => {
    const f = new FileReader()
    f.onload = () => ok(String(f.result).split(',')[1])
    f.onerror = () => no(f.error)
    f.readAsDataURL(blob)
  })
}

export function VoiceRecorder({ value, onChange }: { value?: Recording; onChange: (r?: Recording) => void }) {
  const toast = useToast()
  const rec = useRef<MediaRecorder>(undefined)
  const [seconds, setSeconds] = useState<number>()

  // اگر پنجره وسط ضبط بسته شد، میکروفون روشن نماند
  useEffect(() => () => rec.current?.stream.getTracks().forEach((t) => t.stop()), [])

  const start = async (): Promise<void> => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const r = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 24_000 })
      const parts: Blob[] = []
      const began = Date.now()
      const elapsed = (): number => Math.floor((Date.now() - began) / 1000)
      const tick = setInterval(() => {
        setSeconds(elapsed())
        if (elapsed() >= MAX_VOICE_SEC && r.state === 'recording') r.stop()
      }, 250)
      r.ondataavailable = (e) => parts.push(e.data)
      r.onstop = () => {
        clearInterval(tick)
        stream.getTracks().forEach((t) => t.stop())
        rec.current = undefined
        setSeconds(undefined)
        const length = Math.min(MAX_VOICE_SEC, Math.max(1, Math.round((Date.now() - began) / 1000)))
        onChange({ blob: new Blob(parts, { type: 'audio/webm' }), seconds: length, autoplay: true })
      }
      rec.current = r
      r.start()
      setSeconds(0)
    } catch (e) {
      toast(micError(e), 'error')
    }
  }

  if (seconds !== undefined) {
    return (
      <Button variant="contained" color="error" startIcon={<StopIcon />} onClick={() => rec.current?.stop()}>
        تمام شد ({clock(seconds)})
      </Button>
    )
  }
  if (!value) {
    return (
      <Button variant="outlined" startIcon={<MicIcon />} onClick={() => void start()}>
        ضبط صدا
      </Button>
    )
  }
  return (
    <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
      <Preview blob={value.blob} />
      <Typography>صدای {clock(value.seconds)}</Typography>
      <FormControlLabel
        control={<Switch checked={value.autoplay} onChange={(_, autoplay) => onChange({ ...value, autoplay })} />}
        label="خودکار پخش بشه"
      />
      <IconButton aria-label="حذف صدا" onClick={() => onChange(undefined)}>
        <DeleteIcon />
      </IconButton>
    </Stack>
  )
}

function Preview({ blob }: { blob: Blob }) {
  const audio = useRef<HTMLAudioElement>(undefined)
  const [on, setOn] = useState(false)
  useEffect(() => {
    const url = URL.createObjectURL(blob)
    const a = new Audio(url)
    a.onended = a.onpause = () => setOn(false)
    audio.current = a
    return () => {
      a.pause()
      URL.revokeObjectURL(url)
    }
  }, [blob])
  const toggle = (): void => {
    const a = audio.current!
    if (on) {
      a.pause()
      a.currentTime = 0
    } else void a.play().then(() => setOn(true))
  }
  return (
    <IconButton color="primary" aria-label={on ? 'توقف' : 'شنیدن صدا'} onClick={toggle}>
      {on ? <StopIcon /> : <PlayIcon />}
    </IconButton>
  )
}

/** پخش پیام صوتی روی سیستم گیرنده، خودکار یا با کلیک */
export function VoicePlayer({ voice, onTalking }: { voice: NonNullable<AlertContent['voice']>; onTalking: (on: boolean) => void }) {
  const audio = useRef<HTMLAudioElement>(undefined)
  const talking = useRef(onTalking)
  talking.current = onTalking
  const [state, setState] = useState<'loading' | 'ready' | 'playing' | 'failed'>('loading')

  useEffect(() => {
    let gone = false
    let url: string | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const set = (s: 'ready' | 'playing'): void => {
      talking.current(s === 'playing')
      setState(s)
    }
    void loadAudio(voice.audioId).then((u) => {
      if (gone) return u && URL.revokeObjectURL(u)
      if (!u) return setState('failed')
      url = u
      const a = new Audio(u)
      a.onplay = () => set('playing')
      a.onended = a.onpause = () => set('ready')
      audio.current = a
      setState('ready')
      // اول صدای هشدار شنیده شود، بعد حرف پزشک
      if (voice.autoplay) timer = setTimeout(() => void a.play().catch(() => setState('failed')), 1400)
    })
    return () => {
      gone = true
      clearTimeout(timer)
      talking.current(false)
      audio.current?.pause()
      if (url) URL.revokeObjectURL(url)
    }
  }, [voice.audioId, voice.autoplay])

  if (state === 'failed') return <Typography color="error">صدا پخش نشد. از فرستنده بخواه دوباره بفرسته.</Typography>
  return (
    <Button
      size="large"
      variant="outlined"
      loading={state === 'loading'}
      startIcon={state === 'playing' ? <StopIcon /> : <PlayIcon />}
      onClick={() => {
        const a = audio.current!
        if (state === 'playing') a.pause()
        else {
          a.currentTime = 0
          void a.play()
        }
      }}
    >
      {state === 'playing' ? 'در حال پخش، توقف' : `پخش پیام صوتی (${clock(voice.seconds)})`}
    </Button>
  )
}
