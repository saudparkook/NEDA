// نوشتن یا گفتن پیام فوری؛ هم در پنل اصلی و هم در پنجره‌ی کلید میانبر
import SendIcon from '@mui/icons-material/Send'
import { Button, Collapse, FormControlLabel, Stack, Switch, TextField, Typography } from '@mui/material'
import { useState } from 'react'
import { isBoss, type AlertContent, type Snapshot } from '../../shared/protocol'
import { ColorPicker, KindPicker, MoreFields, Recipients, emptyContent, knownSound } from './ContentFields'
import { useCall, useToast } from './toast'
import { VoiceRecorder, voiceParams, type Recording } from './Voice'

const MEMORY = 'neda.composer'
/** چیزهایی که فقط برای همان یک پیام‌اند و یادمان نمی‌ماند */
const once = { text: '', urgent: false, private: false, voice: undefined }

function remembered(): { to: string[]; content: AlertContent } {
  try {
    const m = JSON.parse(localStorage.getItem(MEMORY) ?? '') as { to: string[]; content: AlertContent }
    return { to: m.to, content: { ...emptyContent, ...m.content, ...once } }
  } catch {
    return { to: [], content: emptyContent }
  }
}

export function Composer({ s, onSent }: { s: Snapshot; onSent?: () => void }) {
  const call = useCall()
  const toast = useToast()
  const [{ to, content }, set] = useState(remembered)
  const [voice, setVoice] = useState<Recording>()
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const targets = s.devices.filter((d) => d.canSend)
  const valid = to.filter((id) => targets.some((d) => d.id === id))
  // اگر گیرنده‌ی انتخاب‌شده دیگر نیست، پیام نباید بی‌خبر برای «همه» برود.
  const lost = to.length > 0 && valid.length === 0
  const empty = !content.text.trim() && !voice
  const patch = (p: Partial<AlertContent>): void => set((x) => ({ ...x, content: { ...x.content, ...p } }))

  const submit = async (): Promise<void> => {
    if (empty || busy || lost) return
    setBusy(true)
    try {
      const out: AlertContent = {
        ...content,
        text: content.text.trim() || 'پیام صوتی',
        sound: knownSound(content.sound, s.sounds)
      }
      if (voice) {
        const r = await window.neda.call('voice.put', await voiceParams(voice))
        if (!r.ok) return toast(r.error, 'error')
        const { audioId } = r.data as { audioId: string }
        out.voice = { audioId, seconds: voice.seconds, autoplay: voice.autoplay }
      }
      if (!(await call('alert.send', { to: valid, content: out }, 'فرستاده شد'))) return
      localStorage.setItem(MEMORY, JSON.stringify({ to: valid, content: { ...content, ...once } }))
      patch(once)
      setVoice(undefined)
      onSent?.()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Stack sx={{ gap: 2 }}>
      <TextField
        multiline
        autoFocus={!!onSent}
        minRows={2}
        maxRows={6}
        label="چی می‌خوای بگی؟"
        helperText="Enter برای ارسال، Shift+Enter برای خط بعد"
        value={content.text}
        onChange={(e) => patch({ text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
          e.preventDefault()
          void submit()
        }}
        slotProps={{ htmlInput: { maxLength: 500 } }}
      />
      <Recipients boss={isBoss(s.self.level)} devices={targets} value={to} onChange={(v) => set((x) => ({ ...x, to: v }))} />
      {lost && <Typography color="error">گیرنده‌ی قبلی دیگه در دسترس نیست. یکی رو انتخاب کن.</Typography>}
      <Stack direction="row" sx={{ gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
        <KindPicker value={content.kind} onChange={(kind) => patch({ kind })} />
        <ColorPicker value={content.color} onChange={(color) => patch({ color })} />
        <FormControlLabel control={<Switch checked={content.urgent} onChange={(_, urgent) => patch({ urgent })} />} label="فوری" />
      </Stack>
      <Collapse in={more} unmountOnExit>
        <MoreFields value={content} sounds={s.sounds} onChange={patch} />
      </Collapse>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
        <Button
          variant="contained"
          size="large"
          startIcon={<SendIcon sx={{ transform: 'scaleX(-1)' }} />}
          disabled={empty || lost}
          loading={busy}
          loadingPosition="start"
          onClick={() => void submit()}
        >
          ارسال
        </Button>
        <VoiceRecorder value={voice} onChange={setVoice} />
        <Button color="inherit" onClick={() => setMore(!more)} aria-expanded={more}>
          {more ? 'گزینه‌های کمتر' : 'صدا، تکرار و دکمه‌های جواب'}
        </Button>
      </Stack>
    </Stack>
  )
}
