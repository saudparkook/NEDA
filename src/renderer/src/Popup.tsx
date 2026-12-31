import CloseIcon from '@mui/icons-material/Close'
import { Box, Button, IconButton, Stack, TextField, Typography } from '@mui/material'
import { useEffect, useRef, useState } from 'react'
import type { Notice, PopupState } from '../../shared/bridge'
import type { IncomingAlert, PendingView } from '../../shared/protocol'
import { VoicePlayer } from './Voice'
import { play } from './sound'
import { colorInfo } from './theme'
import { useCall } from './toast'

/** از فاصله هم خوانا و راحت برای کلیک */
const big = { fontSize: 19, minHeight: 56 }
const toneColor = { ok: '#2E7D32', info: '#1565C0', warn: '#B45309' }

export function Popup() {
  const [state, setState] = useState<PopupState>({ incoming: [], notices: [], requests: [] })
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
      {state.requests.map((p) => (
        <RequestCard key={p.id} p={p} />
      ))}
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
      <Stack direction="row" sx={{ bgcolor: c.main, color: '#fff', px: 3, py: 1.75, alignItems: 'center', gap: 1.25 }}>
        <Typography sx={{ fontWeight: 700, fontSize: 21 }}>{a.fromName}</Typography>
        <Typography sx={{ opacity: 0.95 }}>
          {a.fromTitle}
        </Typography>
        <Box sx={{ flex: 1 }} />
        {a.urgent && (
          <Typography sx={{ bgcolor: '#fff', color: c.main, px: 1.5, borderRadius: 4, fontWeight: 700 }}>
            فوری
          </Typography>
        )}
        {more > 0 && <Typography>{more.toLocaleString('fa')} پیام دیگه</Typography>}
      </Stack>
      <Box sx={{ bgcolor: c.soft, px: 3, py: 4 }}>
        <Typography
          sx={{ fontSize: a.text.length > 200 ? 20 : a.text.length > 80 ? 26 : 36, fontWeight: 700, lineHeight: 1.6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 420, overflowY: 'auto' }}
        >
          {open ? a.text : 'پیام محرمانه'}
        </Typography>
      </Box>
      {!open && (
        <Box sx={{ p: 2 }}>
          <Button fullWidth size="large" variant="contained" disabled={off} onClick={() => setOpen(true)} sx={{ ...big, bgcolor: c.main, '&:hover': { bgcolor: c.main, filter: 'brightness(.9)' } }}>
            نمایش پیام
          </Button>
        </Box>
      )}
      <Stack sx={{ p: 2.5, gap: 2, ...{ '& .MuiButton-root': big }, ...(!open && { display: 'none' }) }}>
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

/** درخواست وصل شدن یک سیستم؛ پزشک یا مدیر با یک کلیک قبول می‌کند */
function RequestCard({ p }: { p: PendingView }) {
  const call = useCall()
  const [ready, setReady] = useState(false)
  useEffect(() => {
    play('chime')
    const t = setTimeout(() => setReady(true), 500)
    return () => clearTimeout(t)
  }, [])
  return (
    <Box role="alertdialog" aria-label={`درخواست وصل شدن ${p.name}`} sx={{ p: 3, borderTop: '1px solid', borderColor: 'divider' }}>
      <Typography sx={{ fontSize: 26, fontWeight: 700, overflowWrap: 'anywhere' }}>{p.name} می‌خواد وصل بشه</Typography>
      <Typography sx={{ color: 'text.secondary', mb: 2 }}>
        {p.title}، شناسه <span dir="ltr">{p.code}</span>. اگه می‌شناسیش قبول کن تا عضو تیمت بشه.
      </Typography>
      <Stack direction="row" sx={{ gap: 1, '& .MuiButton-root': big }}>
        <Button variant="contained" disabled={!ready} sx={{ flex: 1 }} onClick={() => void call('device.approve', { deviceId: p.id, level: 'staff' })}>
          وصل کن
        </Button>
        <Button color="error" disabled={!ready} onClick={() => void call('device.remove', { deviceId: p.id })}>
          رد کن
        </Button>
        <Button color="inherit" onClick={() => window.neda.hideRequest(p.id)}>
          بعداً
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
      sx={{ alignItems: 'center', gap: 2, px: 2.5, py: 2, borderTop: '1px solid', borderColor: 'divider' }}
    >
      <Box sx={{ width: 16, height: 16, borderRadius: '50%', bgcolor: toneColor[n.tone], flexShrink: 0 }} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography
          sx={{ fontWeight: 700, fontSize: 21, overflowWrap: 'anywhere', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
        >
          {n.who}: {n.text}
        </Typography>
        <Typography noWrap sx={{ color: 'text.secondary' }}>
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
