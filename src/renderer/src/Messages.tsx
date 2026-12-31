import AddIcon from '@mui/icons-material/Add'
import EditIcon from '@mui/icons-material/EditOutlined'
import { Alert, Box, Button, ButtonBase, Card, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, Switch, TextField, Typography } from '@mui/material'
import { useState } from 'react'
import { isBoss, type AlertButton, type RecipientView, type SentAlert, type Snapshot } from '../../shared/protocol'
import { Composer } from './Composer'
import { ColorPicker, KindPicker, MoreFields, Recipients, emptyContent } from './ContentFields'
import { colorInfo } from './theme'
import { useCall, useToast } from './toast'

export function Messages({ s }: { s: Snapshot }) {
  const targets = s.devices.filter((d) => d.canSend)
  const noTeam = isBoss(s.self.level) && !s.devices.some((d) => d.bosses.includes(s.self.id))
  if (!targets.length) {
    const alone = s.devices.length === 0
    return (
      <Box sx={{ textAlign: 'center', py: 10 }}>
        <Typography variant="h5">{alone ? 'هنوز سیستمی وصل نشده' : noTeam ? 'هنوز کسی توی تیمت نیست' : 'همه‌چیز آماده‌ست'}</Typography>
        <Typography sx={{ color: 'text.secondary', mt: 1 }}>
          {alone
            ? 'ندا رو روی سیستم بعدی نصب کن و «وصل شدن به ندا» رو بزن.'
            : noTeam
            ? 'از بخش «سیستم‌ها» کارمندهات رو به تیمت اضافه کن.'
            : 'می‌تونی این پنجره رو ببندی؛ پیام که بیاد خودش روی صفحه نشون داده می‌شه.'}
        </Typography>
      </Box>
    )
  }
  return (
    <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1.6fr) minmax(0, 1fr)' } }}>
      <Stack sx={{ gap: 3 }}>
        {noTeam && <Alert severity="info">هنوز کارمندی توی تیمت نیست. از بخش «سیستم‌ها» اضافه‌شون کن.</Alert>}
        <Buttons s={s} />
        <section>
          <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
            پیام فوری
          </Typography>
          <Card variant="outlined" sx={{ p: 2 }}>
            <Composer s={s} />
          </Card>
        </section>
      </Stack>
      <Sent list={s.sent} s={s} />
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
    b.to.length ? b.to.map((id) => s.devices.find((d) => d.id === id)?.name ?? 'حذف‌شده').join('، ') : isBoss(s.self.level) ? 'همه‌ی تیمم' : 'همه'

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
  const toast = useToast()
  const [b, setB] = useState(initial)
  const patch = (p: Partial<AlertButton>): void => setB((x) => ({ ...x, ...p }))
  const save = async (): Promise<void> => {
    // گیرنده‌ای که دیگر در دسترس نیست نباید دکمه را از کار بیندازد،
    // ولی خالی شدن فهرست هم نباید بی‌خبر به «همه» تبدیل شود.
    const to = b.to.filter((id) => s.devices.some((d) => d.id === id && d.canSend))
    if (b.to.length && !to.length) {
      setB({ ...b, to: [] })
      return toast('گیرنده‌ی این دکمه دیگه در دسترس نیست و روی همه رفت. اگه درسته دوباره ذخیره کن.', 'error')
    }
    if (await call('button.save', { ...b, to }, 'ذخیره شد')) onClose()
  }
  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose}>
      <DialogTitle>{exists ? 'ویرایش دکمه' : 'دکمه‌ی جدید'}</DialogTitle>
      <DialogContent>
        <Stack sx={{ gap: 2.5, pt: 1 }}>
          <TextField autoFocus required label="اسم دکمه" value={b.title} onChange={(e) => patch({ title: e.target.value })} slotProps={{ htmlInput: { maxLength: 40 } }} />
          <TextField required multiline label="متنی که گیرنده می‌بینه" value={b.text} onChange={(e) => patch({ text: e.target.value })} slotProps={{ htmlInput: { maxLength: 500 } }} />
          <Recipients boss={isBoss(s.self.level)} devices={s.devices.filter((d) => d.canSend)} value={b.to} onChange={(to) => patch({ to })} />
          <Stack direction="row" sx={{ gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
            <KindPicker value={b.kind} onChange={(kind) => patch({ kind })} />
            <ColorPicker value={b.color} onChange={(color) => patch({ color })} />
            <FormControlLabel control={<Switch checked={b.urgent} onChange={(_, urgent) => patch({ urgent })} />} label="فوری" />
          </Stack>
          <MoreFields value={b} sounds={s.sounds} onChange={patch} />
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

export function statusOf(r: Pick<RecipientView, 'status' | 'answer'> & { late?: boolean }, dnd = false): { text: string; color: 'default' | 'success' | 'info' | 'warning' } {
  if (r.status === 'answered') return { text: r.answer ?? 'جواب داد', color: 'success' }
  if (r.status === 'seen') return { text: 'دید', color: 'info' }
  if (r.status === 'missed') return { text: 'نرسید', color: 'warning' }
  if (r.status === 'stopped') return { text: 'متوقف شد', color: 'default' }
  if (dnd && r.status === 'sent') return { text: 'مزاحم نشو؛ بعداً می‌بینه', color: 'default' }
  if (r.late) return { text: 'جواب نداده', color: 'warning' }
  return { text: r.status === 'delivered' ? 'روی صفحه‌ست' : 'در صف', color: 'default' }
}

function Sent({ list, s }: { list: SentAlert[]; s: Snapshot }) {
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
                const st = statusOf(r, s.devices.find((d) => d.id === r.deviceId)?.dnd)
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
