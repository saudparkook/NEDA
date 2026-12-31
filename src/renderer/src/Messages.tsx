import AddIcon from '@mui/icons-material/Add'
import EditIcon from '@mui/icons-material/EditOutlined'
import SendIcon from '@mui/icons-material/Send'
import { Box, Button, ButtonBase, Card, Chip, Collapse, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, Switch, TextField, Typography } from '@mui/material'
import { useState } from 'react'
import type { AlertButton, AlertContent, RecipientView, SentAlert, Snapshot } from '../../shared/protocol'
import { ColorPicker, KindPicker, MoreFields, Recipients, emptyContent } from './ContentFields'
import { colorInfo } from './theme'
import { useCall } from './toast'

export function Messages({ s }: { s: Snapshot }) {
  const targets = s.devices.filter((d) => d.canSend)
  if (!targets.length) {
    const alone = s.devices.length === 0
    return (
      <Box sx={{ textAlign: 'center', py: 10 }}>
        <Typography variant="h5">{alone ? 'هنوز سیستمی وصل نشده' : 'همه‌چیز آماده‌ست'}</Typography>
        <Typography sx={{ color: 'text.secondary', mt: 1 }}>
          {alone
            ? 'ندا رو روی سیستم بعدی نصب کن و «وصل شدن به ندا» رو بزن.'
            : 'می‌تونی این پنجره رو ببندی؛ پیام که بیاد خودش روی صفحه نشون داده می‌شه.'}
        </Typography>
      </Box>
    )
  }
  return (
    <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1.6fr) minmax(0, 1fr)' } }}>
      <Stack sx={{ gap: 3 }}>
        <Buttons s={s} />
        <Composer s={s} />
      </Stack>
      <Sent list={s.sent} />
    </Box>
  )
}

function Buttons({ s }: { s: Snapshot }) {
  const call = useCall()
  const [editing, setEditing] = useState<AlertButton>()
  const [manage, setManage] = useState(false)
  const [busy, setBusy] = useState<string>()

  const fire = async ({ id, title: _, to, ...content }: AlertButton): Promise<void> => {
    setBusy(id)
    await call('alert.send', { to, content }, 'فرستاده شد')
    setBusy(undefined)
  }
  const names = (b: AlertButton): string =>
    b.to.length ? b.to.map((id) => s.devices.find((d) => d.id === id)?.name ?? 'حذف‌شده').join('، ') : 'همه'

  return (
    <section>
      <Stack direction="row" sx={{ alignItems: 'center', mb: 1.5 }}>
        <Typography variant="h6" component="h2" sx={{ flex: 1 }}>
          دکمه‌های آماده
        </Typography>
        {s.buttons.length > 0 && (
          <Button startIcon={<EditIcon />} onClick={() => setManage(!manage)}>
            {manage ? 'تمام' : 'ویرایش'}
          </Button>
        )}
        <Button startIcon={<AddIcon />} onClick={() => setEditing({ ...emptyContent, id: crypto.randomUUID(), title: '', to: [] })}>
          دکمه‌ی جدید
        </Button>
      </Stack>
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))' }}>
        {s.buttons.map((b) => {
          const c = colorInfo[b.color]
          return (
            <ButtonBase
              key={b.id}
              disabled={busy === b.id}
              onClick={() => (manage ? setEditing(b) : void fire(b))}
              aria-label={manage ? `ویرایش ${b.title}` : `ارسال ${b.title}`}
              sx={{
                minHeight: 104, p: 2, borderRadius: '16px', bgcolor: manage ? c.soft : c.main, color: manage ? c.main : '#fff',
                border: '2px solid', borderColor: c.main, flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'space-between', textAlign: 'start',
                '&:hover': { filter: 'brightness(.94)' }, '&.Mui-focusVisible': { outline: '3px solid #17302C', outlineOffset: 2 }, '&.Mui-disabled': { opacity: 0.6 }
              }}
            >
              <Typography sx={{ fontSize: 20, fontWeight: 700, overflowWrap: 'anywhere' }}>{b.title}</Typography>
              <Typography variant="body2" noWrap sx={{ width: '100%' }}>
                {names(b)}
              </Typography>
            </ButtonBase>
          )
        })}
      </Box>
      {editing && (
        <ButtonDialog s={s} initial={editing} exists={s.buttons.some((b) => b.id === editing.id)} onClose={() => setEditing(undefined)} />
      )}
    </section>
  )
}

function ButtonDialog({ s, initial, exists, onClose }: { s: Snapshot; initial: AlertButton; exists: boolean; onClose: () => void }) {
  const call = useCall()
  const [b, setB] = useState(initial)
  const patch = (p: Partial<AlertButton>): void => setB((x) => ({ ...x, ...p }))
  const save = async (): Promise<void> => {
    // گیرنده‌ی حذف‌شده نباید دکمه را از کار بیندازد
    const to = b.to.filter((id) => s.devices.some((d) => d.id === id))
    if (await call('button.save', { ...b, to }, 'ذخیره شد')) onClose()
  }
  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose}>
      <DialogTitle>{exists ? 'ویرایش دکمه' : 'دکمه‌ی جدید'}</DialogTitle>
      <DialogContent>
        <Stack sx={{ gap: 2.5, pt: 1 }}>
          <TextField autoFocus required label="اسم دکمه" value={b.title} onChange={(e) => patch({ title: e.target.value })} slotProps={{ htmlInput: { maxLength: 40 } }} />
          <TextField required multiline label="متنی که گیرنده می‌بینه" value={b.text} onChange={(e) => patch({ text: e.target.value })} slotProps={{ htmlInput: { maxLength: 500 } }} />
          <Recipients devices={s.devices.filter((d) => d.canSend)} value={b.to} onChange={(to) => patch({ to })} />
          <Stack direction="row" sx={{ gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
            <KindPicker value={b.kind} onChange={(kind) => patch({ kind })} />
            <ColorPicker value={b.color} onChange={(color) => patch({ color })} />
            <FormControlLabel control={<Switch checked={b.urgent} onChange={(_, urgent) => patch({ urgent })} />} label="فوری" />
          </Stack>
          <MoreFields value={b} onChange={patch} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        {exists && (
          <Button color="error" sx={{ marginInlineEnd: 'auto' }} onClick={async () => (await call('button.delete', { id: b.id }, 'حذف شد')) && onClose()}>
            حذف
          </Button>
        )}
        <Button color="inherit" onClick={onClose}>
          انصراف
        </Button>
        <Button variant="contained" disabled={!b.title.trim() || !b.text.trim()} onClick={() => void save()}>
          ذخیره
        </Button>
      </DialogActions>
    </Dialog>
  )
}

const MEMORY = 'neda.composer'
function remembered(): { to: string[]; content: AlertContent } {
  try {
    const m = JSON.parse(localStorage.getItem(MEMORY) ?? '') as { to: string[]; content: AlertContent }
    return { to: m.to, content: { ...emptyContent, ...m.content, text: '', urgent: false } }
  } catch {
    return { to: [], content: emptyContent }
  }
}

function Composer({ s }: { s: Snapshot }) {
  const call = useCall()
  const [{ to, content }, set] = useState(remembered)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const targets = s.devices.filter((d) => d.canSend)
  const valid = to.filter((id) => targets.some((d) => d.id === id))
  // اگر گیرنده‌ی انتخاب‌شده دیگر نیست، پیام نباید بی‌خبر برای «همه» برود.
  const lost = to.length > 0 && valid.length === 0
  const patch = (p: Partial<AlertContent>): void => set((x) => ({ ...x, content: { ...x.content, ...p } }))

  const submit = async (): Promise<void> => {
    if (!content.text.trim() || busy || lost) return
    setBusy(true)
    if (await call('alert.send', { to: valid, content }, 'فرستاده شد')) {
      localStorage.setItem(MEMORY, JSON.stringify({ to: valid, content: { ...content, text: '' } }))
      patch({ text: '', urgent: false })
    }
    setBusy(false)
  }

  return (
    <section>
      <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
        پیام فوری
      </Typography>
      <Card variant="outlined" sx={{ p: 2 }}>
        <Stack sx={{ gap: 2 }}>
          <TextField
            multiline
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
          <Recipients devices={targets} value={to} onChange={(v) => set((x) => ({ ...x, to: v }))} />
          {lost && <Typography color="error">گیرنده‌ی قبلی دیگه در دسترس نیست. یکی رو انتخاب کن.</Typography>}
          <Stack direction="row" sx={{ gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
            <KindPicker value={content.kind} onChange={(kind) => patch({ kind })} />
            <ColorPicker value={content.color} onChange={(color) => patch({ color })} />
            <FormControlLabel control={<Switch checked={content.urgent} onChange={(_, urgent) => patch({ urgent })} />} label="فوری" />
          </Stack>
          <Collapse in={more} unmountOnExit>
            <MoreFields value={content} onChange={patch} />
          </Collapse>
          <Stack direction="row" sx={{ gap: 1 }}>
            <Button variant="contained" size="large" startIcon={<SendIcon sx={{ transform: 'scaleX(-1)' }} />} disabled={!content.text.trim() || lost} loading={busy} loadingPosition="start" onClick={() => void submit()}>
              ارسال
            </Button>
            <Button color="inherit" onClick={() => setMore(!more)} aria-expanded={more}>
              {more ? 'گزینه‌های کمتر' : 'صدا، تکرار و دکمه‌های جواب'}
            </Button>
          </Stack>
        </Stack>
      </Card>
    </section>
  )
}

function statusOf(r: RecipientView): { text: string; color: 'default' | 'success' | 'info' | 'warning' } {
  if (r.status === 'answered') return { text: r.answer ?? 'جواب داد', color: 'success' }
  if (r.status === 'seen') return { text: 'دید', color: 'info' }
  if (r.status === 'missed') return { text: 'نرسید', color: 'warning' }
  if (r.status === 'stopped') return { text: 'متوقف شد', color: 'default' }
  if (r.late) return { text: 'جواب نداده', color: 'warning' }
  return { text: r.status === 'delivered' ? 'روی صفحه‌ست' : 'در صف', color: 'default' }
}

function Sent({ list }: { list: SentAlert[] }) {
  const call = useCall()
  return (
    <section aria-live="polite">
      <Typography variant="h6" component="h2" sx={{ mb: 1.5, lineHeight: '36px' }}>
        وضعیت پیام‌ها
      </Typography>
      {!list.length && <Typography sx={{ color: 'text.secondary' }}>پیامی که بفرستی، وضعیتش همین‌جا زنده دیده می‌شه.</Typography>}
      <Stack sx={{ gap: 1.5 }}>
        {list.map((a) => {
          const open = a.recipients.some((r) => r.status === 'sent' || r.status === 'delivered')
          return (
            <Card key={a.id} variant="outlined" sx={{ p: 1.5, opacity: open ? 1 : 0.85 }}>
              <Stack direction="row" sx={{ alignItems: 'baseline', gap: 1 }}>
                <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: colorInfo[a.content.color].main, flexShrink: 0 }} />
                <Typography sx={{ fontWeight: 700, flex: 1, overflowWrap: 'anywhere' }}>{a.content.text}</Typography>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  {new Date(a.at).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })}
                </Typography>
              </Stack>
              {a.recipients.map((r) => {
                const st = statusOf(r)
                return (
                  <Stack key={r.deviceId} direction="row" sx={{ alignItems: 'center', mt: 1, gap: 1 }}>
                    <Typography variant="body2" sx={{ flex: 1 }}>
                      {r.name}
                    </Typography>
                    <Chip size="small" label={st.text} color={st.color} variant={st.color === 'default' ? 'outlined' : 'filled'} sx={{ height: 'auto', minHeight: 24, maxWidth: '70%', '& .MuiChip-label': { whiteSpace: 'normal', overflowWrap: 'anywhere' } }} />
                  </Stack>
                )
              })}
              {open && (
                <Button size="small" color="inherit" sx={{ mt: 1 }} onClick={() => void call('alert.cancel', { alertId: a.id })}>
                  لغو پیام
                </Button>
              )}
            </Card>
          )
        })}
      </Stack>
    </section>
  )
}
