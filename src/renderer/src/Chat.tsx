import SendIcon from '@mui/icons-material/Send'
import { Box, Button, Card, Chip, IconButton, List, ListItemButton, ListItemText, Stack, TextField, Typography } from '@mui/material'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ChatMessage, Snapshot } from '../../shared/protocol'
import { useCall, useToast } from './toast'

const PAGE = 50
const time = (at: number): string =>
  new Date(at).toLocaleString('fa-IR', {
    ...(Date.now() - at > 72_000_000 && { month: 'long', day: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit'
  })

export function Chat({ s, peer, onPeer }: { s: Snapshot; peer?: string; onPeer: (id: string) => void }) {
  const people = s.devices
    .filter((d) => d.canChat || s.chats[d.id])
    .sort((a, b) => (s.chats[b.id]?.lastId ?? 0) - (s.chats[a.id]?.lastId ?? 0))
  const current = people.find((d) => d.id === peer)

  if (!people.length) {
    return (
      <Typography sx={{ textAlign: 'center', py: 10, color: 'text.secondary' }}>
        هنوز کسی برای چت نیست. وقتی مدیر بهت پیام بده، از همین‌جا جوابش رو می‌دی.
      </Typography>
    )
  }
  return (
    <Box sx={{ display: 'grid', gap: 2, height: 'calc(100vh - 114px)', minHeight: 380, gridTemplateColumns: '220px minmax(0, 1fr)' }}>
      <Card variant="outlined" sx={{ overflowY: 'auto' }}>
        <List disablePadding>
          {people.map((d) => (
            <ListItemButton key={d.id} selected={d.id === peer} onClick={() => onPeer(d.id)}>
              <ListItemText primary={d.name} secondary={`${d.title}، ${d.online ? 'آنلاین' : 'آفلاین'}`} />
              {!!s.chats[d.id]?.unread && <Chip size="small" color="primary" label={s.chats[d.id].unread.toLocaleString('fa')} />}
            </ListItemButton>
          ))}
        </List>
      </Card>
      {current ? (
        <Conversation key={current.id} id={current.id} canChat={current.canChat} unread={s.chats[current.id]?.unread ?? 0} empty={!s.chats[current.id]} />
      ) : (
        <Card variant="outlined" sx={{ display: 'grid', placeContent: 'center' }}>
          <Typography sx={{ color: 'text.secondary' }}>یک نفر رو از فهرست انتخاب کن.</Typography>
        </Card>
      )}
    </Box>
  )
}

function Conversation({ id, canChat, unread, empty }: { id: string; canChat: boolean; unread: number; empty: boolean }) {
  const call = useCall()
  const toast = useToast()
  const [list, setList] = useState<ChatMessage[]>([])
  const [more, setMore] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const lastId = list.at(-1)?.id

  const load = useCallback(
    async (before?: number) => {
      const r = await window.neda.call('chat.list', { with: id, before })
      if (!r.ok) return toast(r.error, 'error')
      const page = r.data as ChatMessage[]
      setMore(page.length === PAGE)
      // پیامی که وسط بارگذاری رسیده تکراری نشود
      setList((old) => [...page, ...old.filter((m) => !page.some((p) => p.id === m.id))])
    },
    [id, toast]
  )
  useEffect(() => {
    void load()
    return window.neda.onChat((m) => {
      if (m.from === id || m.to === id) setList((old) => (old.some((x) => x.id === m.id) ? old : [...old, m]))
    })
  }, [id, load])

  useEffect(() => {
    window.neda.chatVisible(id)
    return () => window.neda.chatVisible('')
  }, [id])

  // تاریخچه از جای دیگری پاک شده
  useEffect(() => {
    if (empty) setList([])
  }, [empty])

  // فقط وقتی واقعاً جلوی چشم است «خوانده‌شده» حساب می‌شود
  useEffect(() => {
    const seen = (): void => {
      if (unread && document.hasFocus()) void window.neda.call('chat.seen', { with: id })
    }
    seen()
    window.addEventListener('focus', seen)
    return () => window.removeEventListener('focus', seen)
  }, [id, unread])

  useLayoutEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight })
  }, [lastId])

  const submit = async (): Promise<void> => {
    if (!text.trim() || busy) return
    setBusy(true)
    if (await call('chat.send', { to: id, text })) setText('')
    setBusy(false)
  }

  return (
    <Card variant="outlined" sx={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <Stack ref={box} role="log" sx={{ flex: 1, overflowY: 'auto', p: 2, gap: 1 }}>
        {more && <Button onClick={() => void load(list[0].id)}>پیام‌های قدیمی‌تر</Button>}
        {list.map((m) => {
          const mine = m.from !== id
          return (
            <Box
              key={m.id}
              sx={{
                alignSelf: mine ? 'flex-start' : 'flex-end', maxWidth: '78%', px: 1.75, py: 1, borderRadius: '14px',
                bgcolor: mine ? 'primary.main' : '#E6EEEC', color: mine ? '#fff' : 'text.primary'
              }}
            >
              <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.text}</Typography>
              <Typography variant="caption" sx={{ opacity: 0.85 }}>
                {time(m.at)}
              </Typography>
            </Box>
          )
        })}
      </Stack>
      <Stack direction="row" sx={{ p: 1.5, gap: 1, borderTop: '1px solid', borderColor: 'divider', alignItems: 'flex-end' }}>
        {canChat ? (
          <>
            <TextField
              fullWidth
              multiline
              maxRows={5}
              size="small"
              label="پیام بنویس"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
                e.preventDefault()
                void submit()
              }}
              slotProps={{ htmlInput: { maxLength: 1000 } }}
            />
            <IconButton color="primary" aria-label="فرستادن چت" disabled={!text.trim() || busy} onClick={() => void submit()}>
              <SendIcon sx={{ transform: 'scaleX(-1)' }} />
            </IconButton>
          </>
        ) : (
          <Typography sx={{ color: 'text.secondary' }}>اجازه‌ی چت با این نفر رو نداری.</Typography>
        )}
      </Stack>
    </Card>
  )
}
