import CloseIcon from '@mui/icons-material/Close'
import { Box, Button, IconButton, Stack, TextField, Typography } from '@mui/material'
import { useEffect, useRef, useState } from 'react'
import type { Notice, PopupState } from '../../shared/bridge'
import type { IncomingAlert } from '../../shared/protocol'
import { VoicePlayer } from './Voice'
import { play } from './sound'
import { colorInfo } from './theme'
import { useCall } from './toast'

const toneColor = { ok: '#2E7D32', info: '#1565C0', warn: '#B45309' }

export function Popup() {
  const [state, setState] = useState<PopupState>({ incoming: [], notices: [] })
  const [typingIn, setTypingIn] = useState<string>()
  const root = useRef<HTMLDivElement>(null)
  const heard = useRef(new Set<string>())

  useEffect(() => {
    void window.neda.getPopup().then(setState)
    return window.neda.onPopup(setState)
  }, [])

  // وسط نوشتن جواب، پیام بعدی جای پیام فعلی را نمی‌گیرد.
  const current = state.incoming.find((a) => a.id === typingIn) ?? state.incoming[0]

  // پنجره هم‌قد محتوا می‌شود
  useEffect(() => {
    const el = root.current
    if (!el) return
    const report = (): void => window.neda.popupHeight(el.getBoundingClientRect().height)
    report()
    const ro = new ResizeObserver(report)
    ro.observe(el)
    return () => ro.disconnect()
  }, [state])

  const last = state.notices.at(-1)
  useEffect(() => {
    if (!last || heard.current.has(last.id)) return
    heard.current.add(last.id)
    play(last.tone === 'warn' ? 'bell' : 'soft')
  }, [last])

  return (
    <Box ref={root} sx={{ bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider' }}>
      {current && (
        <AlertCard
          key={current.id}
          alert={current}
          more={state.incoming.length - 1}
          onTyping={(on) => setTypingIn(on ? current.id : undefined)}
        />
      )}
      {state.notices.map((n) => (
        <NoticeRow key={n.id} n={n} />
      ))}
    </Box>
  )
}

function AlertCard({ alert: a, more, onTyping }: { alert: IncomingAlert; more: number; onTyping: (on: boolean) => void }) {
  const call = useCall()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  // کلیکی که برای پیام قبلی بود روی پیام تازه ننشیند
  const [ready, setReady] = useState(false)
  const talking = useRef(false)
  const [open, setOpen] = useState(!a.private)
  const c = colorInfo[a.color]

  useEffect(() => {
    void window.neda.call('alert.delivered', { alertId: a.id })
    play(a.sound)
    const t = setTimeout(() => setReady(true), 500)
    const r = a.repeatSec > 0 ? setInterval(() => talking.current || play(a.sound), a.repeatSec * 1000) : undefined
    return () => {
      clearTimeout(t)
      clearInterval(r)
    }
  }, [a.id, a.sound, a.repeatSec])

  const act = async (fn: () => Promise<boolean>): Promise<void> => {
    setBusy(true)
    await fn()
    setBusy(false)
  }
  const sendText = (): void => {
    if (text.trim()) void act(() => call('alert.respond', { alertId: a.id, text: text.trim() }))
  }
  const off = busy || !ready

  return (
    <Box role="alertdialog" aria-label={`پیام از ${a.fromName}`}>
      <Stack direction="row" sx={{ bgcolor: c.main, color: '#fff', px: 2.5, py: 1.25, alignItems: 'center', gap: 1 }}>
        <Typography sx={{ fontWeight: 700 }}>{a.fromName}</Typography>
        <Typography variant="body2" sx={{ opacity: 0.9 }}>
          {a.fromTitle}
        </Typography>
        <Box sx={{ flex: 1 }} />
        {a.urgent && (
          <Typography variant="body2" sx={{ bgcolor: '#fff', color: c.main, px: 1.25, borderRadius: 4, fontWeight: 700 }}>
            فوری
          </Typography>
        )}
        {more > 0 && <Typography variant="body2">{more.toLocaleString('fa')} پیام دیگه</Typography>}
      </Stack>
      <Box sx={{ bgcolor: c.soft, px: 2.5, py: 2.5 }}>
        <Typography
          sx={{ fontSize: a.text.length > 90 ? 18 : 25, fontWeight: 700, lineHeight: 1.6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 320, overflowY: 'auto' }}
        >
          {open ? a.text : 'پیام محرمانه'}
        </Typography>
      </Box>
      {!open && (
        <Box sx={{ p: 2 }}>
          <Button fullWidth size="large" variant="contained" disabled={off} onClick={() => setOpen(true)} sx={{ bgcolor: c.main, '&:hover': { bgcolor: c.main, filter: 'brightness(.9)' } }}>
            نمایش پیام
          </Button>
        </Box>
      )}
      <Stack sx={{ p: 2, gap: 1.5, ...(!open && { display: 'none' }) }}>
        {open && a.voice && <VoicePlayer voice={a.voice} onTalking={(on) => (talking.current = on)} />}
        {a.actions.length > 0 && (
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
            {a.actions.map((x, i) => (
              <Button
                key={x}
                size="large"
                variant={i === 0 ? 'contained' : 'outlined'}
                disabled={off}
                onClick={() => void act(() => call('alert.respond', { alertId: a.id, action: x }))}
                sx={{ flex: '1 1 auto', ...(i === 0 ? { bgcolor: c.main, '&:hover': { bgcolor: c.main, filter: 'brightness(.9)' } } : { color: c.main, borderColor: c.main }) }}
              >
                {x}
              </Button>
            ))}
          </Stack>
        )}
        {a.kind === 'reply' && (
          <Stack direction="row" sx={{ gap: 1 }}>
            <TextField
              fullWidth
              size="small"
              label="جواب بنویس"
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                onTyping(e.target.value.length > 0)
              }}
              onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && sendText()}
              slotProps={{ htmlInput: { maxLength: 500 } }}
            />
            <Button variant="contained" disabled={off || !text.trim()} onClick={sendText}>
              ارسال
            </Button>
          </Stack>
        )}
        <Button
          size="large"
          variant={a.kind === 'read' ? 'contained' : 'text'}
          color={a.kind === 'read' ? 'primary' : 'inherit'}
          disabled={off}
          onClick={() => void act(() => call('alert.seen', { alertId: a.id }))}
        >
          {a.kind === 'read' ? 'دیدم' : 'دیدم، بدون جواب'}
        </Button>
      </Stack>
    </Box>
  )
}

function NoticeRow({ n }: { n: Notice }) {
  return (
    <Stack
      direction="row"
      role="status"
      sx={{ alignItems: 'center', gap: 1.5, px: 2, py: 1.25, borderTop: '1px solid', borderColor: 'divider' }}
    >
      <Box sx={{ width: 12, height: 12, borderRadius: '50%', bgcolor: toneColor[n.tone], flexShrink: 0 }} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography
          sx={{ fontWeight: 700, overflowWrap: 'anywhere', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
        >
          {n.who}: {n.text}
        </Typography>
        <Typography variant="body2" noWrap sx={{ color: 'text.secondary' }}>
          {n.about}
        </Typography>
      </Box>
      {n.chatWith && <Button onClick={() => window.neda.openChat(n.chatWith!)}>باز کردن</Button>}
      <IconButton aria-label="بستن" onClick={() => window.neda.dismissNotice(n.id)}>
        <CloseIcon fontSize="small" />
      </IconButton>
    </Stack>
  )
}
