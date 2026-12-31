import { Alert, Box, Button, Card, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Stack, Switch, TextField, Typography } from '@mui/material'
import { useState } from 'react'
import { DEFAULT_ACCESS, LEVELS, isBoss, type DeviceView, type Level, type PendingView, type RespondLevel, type Snapshot } from '../../shared/protocol'
import { levelNames } from './theme'
import { useCall } from './toast'

const respondNames: Record<RespondLevel, string> = {
  none: 'فقط ناظر',
  ack: 'تأیید و اکشن سریع',
  reply: 'پاسخ متنی هم بده'
}

export function Devices({ s, boss }: { s: Snapshot; boss: boolean }) {
  const [editing, setEditing] = useState<DeviceView>()
  const owner = s.self.level === 'owner'
  return (
    <Stack sx={{ gap: 2 }}>
      {s.pending.map((p) => (
        <PendingCard key={p.id} p={p} />
      ))}
      {[s.self, ...s.devices].map((d) => (
        <Card key={d.id} variant="outlined" sx={{ p: 2 }}>
          <Stack direction="row" sx={{ alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
            <Box sx={{ width: 12, height: 12, borderRadius: '50%', bgcolor: d.online ? '#2E7D32' : '#90A19D' }} />
            <Box sx={{ flex: '1 1 160px' }}>
              <Typography sx={{ fontWeight: 700 }}>
                {d.name}
                {d.id === s.self.id && ' (خودت)'}
              </Typography>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {d.title}، {d.online ? 'آنلاین' : 'آفلاین'}
              </Typography>
            </Box>
            <Chip label={levelNames[d.level]} variant="outlined" />
            {owner && <Button onClick={() => setEditing(d)}>ویرایش</Button>}
          </Stack>
          {boss && !isBoss(d.level) && <AccessRow d={d} s={s} />}
        </Card>
      ))}
      {editing && <EditDialog d={editing} self={editing.id === s.self.id} onClose={() => setEditing(undefined)} />}
    </Stack>
  )
}

function PendingCard({ p }: { p: PendingView }) {
  const call = useCall()
  const [level, setLevel] = useState<Level>('staff')
  return (
    <Card variant="outlined" sx={{ p: 2, borderColor: 'primary.main', borderWidth: 2 }}>
      <Typography variant="h6">
        {p.name}، {p.title}
      </Typography>
      <Typography sx={{ color: 'text.secondary' }}>فقط وقتی تأیید کن که همین کد روی صفحه‌ی اون سیستم هم باشه:</Typography>
      <Typography dir="ltr" sx={{ fontSize: 36, fontWeight: 700, letterSpacing: 6, color: 'primary.main', textAlign: 'end' }}>
        {p.code}
      </Typography>
      <Stack direction="row" sx={{ gap: 1, mt: 1, flexWrap: 'wrap' }}>
        <TextField select size="small" label="سطح" value={level} onChange={(e) => setLevel(e.target.value as Level)} sx={{ minWidth: 170 }}>
          {LEVELS.map((l) => (
            <MenuItem key={l} value={l}>
              {levelNames[l]}
            </MenuItem>
          ))}
        </TextField>
        <Button variant="contained" onClick={() => void call('device.approve', { deviceId: p.id, level }, 'تأیید شد')}>
          کد یکیه، تأیید
        </Button>
        <Button color="error" onClick={() => void call('device.remove', { deviceId: p.id })}>
          رد کردن
        </Button>
      </Stack>
    </Card>
  )
}

function AccessRow({ d, s }: { d: DeviceView; s: Snapshot }) {
  const call = useCall()
  const access = s.access[d.id] ?? DEFAULT_ACCESS
  return (
    <Stack direction="row" sx={{ gap: 2, mt: 2, flexWrap: 'wrap', alignItems: 'center' }}>
      <TextField
        select
        size="small"
        label="جواب دادن به پیام‌های من"
        value={access.respond}
        onChange={(e) => void call('access.set', { deviceId: d.id, access: { ...access, respond: e.target.value as RespondLevel } })}
        sx={{ minWidth: 220 }}
      >
        {(Object.keys(respondNames) as RespondLevel[]).map((r) => (
          <MenuItem key={r} value={r}>
            {respondNames[r]}
          </MenuItem>
        ))}
      </TextField>
      <FormControlLabel
        control={<Switch checked={access.initiate} onChange={(_, initiate) => void call('access.set', { deviceId: d.id, access: { ...access, initiate } })} />}
        label="خودش هم بتونه به من پیام بده"
      />
    </Stack>
  )
}

function EditDialog({ d, self, onClose }: { d: DeviceView; self: boolean; onClose: () => void }) {
  const call = useCall()
  const [name, setName] = useState(d.name)
  const [title, setTitle] = useState(d.title)
  const [level, setLevel] = useState(d.level)
  const [removing, setRemoving] = useState(false)
  const max = { htmlInput: { maxLength: 40 } }
  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <DialogTitle>ویرایش {d.name}</DialogTitle>
      <DialogContent>
        <Stack sx={{ gap: 2.5, pt: 1 }}>
          <TextField label="نام" value={name} onChange={(e) => setName(e.target.value)} slotProps={max} />
          <TextField label="سمت" value={title} onChange={(e) => setTitle(e.target.value)} slotProps={max} />
          <TextField select label="سطح" value={level} onChange={(e) => setLevel(e.target.value as Level)}>
            {LEVELS.map((l) => (
              <MenuItem key={l} value={l}>
                {levelNames[l]}
              </MenuItem>
            ))}
          </TextField>
          {self && d.level === 'owner' && level !== 'owner' && (
            <Alert severity="warning">بعد از ذخیره، دیگه خودت نمی‌تونی سیستم‌ها رو مدیریت کنی.</Alert>
          )}
          {removing && <Alert severity="error">ارتباط «{d.name}» قطع می‌شه و دکمه‌ها و دسترسی‌هاش پاک می‌شن.</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        {!self && (
          <Button
            color="error"
            variant={removing ? 'contained' : 'text'}
            sx={{ marginInlineEnd: 'auto' }}
            onClick={async () => {
              if (!removing) return setRemoving(true)
              if (await call('device.remove', { deviceId: d.id }, 'حذف شد')) onClose()
            }}
          >
            {removing ? 'مطمئنم، حذف کن' : 'حذف سیستم'}
          </Button>
        )}
        <Button color="inherit" onClick={onClose}>
          انصراف
        </Button>
        <Button
          variant="contained"
          disabled={!name.trim() || !title.trim()}
          onClick={async () => (await call('device.update', { deviceId: d.id, name, title, level }, 'ذخیره شد')) && onClose()}
        >
          ذخیره
        </Button>
      </DialogActions>
    </Dialog>
  )
}
