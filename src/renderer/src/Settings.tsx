import { Button, Card, FormControlLabel, MenuItem, Stack, Switch, TextField, Typography } from '@mui/material'
import { useState } from 'react'
import type { AppState } from '../../shared/bridge'
import { DEFAULT_PORT, isBoss, type RetentionDays, type Snapshot } from '../../shared/protocol'
import { Hotkey, PortField, Sounds } from './SettingsExtra'
import { useCall } from './toast'

export function Settings({ app, s }: { app: AppState; s: Snapshot }) {
  const call = useCall()
  const [name, setName] = useState(s.workspace.name)
  const [clearing, setClearing] = useState(false)
  const { hubId: _, ...workspace } = s.workspace
  const save = (p: Partial<typeof workspace>, done?: string): void => void call('workspace.update', { ...workspace, ...p }, done)
  return (
    <Stack sx={{ gap: 2, maxWidth: 640 }}>
      {s.self.level === 'owner' && (
        <Card variant="outlined" sx={{ p: 2 }}>
          <Typography variant="h6" component="h2" sx={{ mb: 2 }}>
            مجموعه
          </Typography>
          <Stack direction="row" sx={{ gap: 1, mb: 1 }}>
            <TextField fullWidth size="small" label="نام مجموعه" value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 40 } }} />
            <Button
              variant="contained"
              disabled={!name.trim() || name.trim() === s.workspace.name}
              onClick={() => save({ name }, 'ذخیره شد')}
            >
              ذخیره
            </Button>
          </Stack>
          <FormControlLabel
            control={
              <Switch
                checked={s.workspace.staffToStaff}
                onChange={(_, staffToStaff) => save({ staffToStaff })}
              />
            }
            label="کارمندها بتونن به هم پیام بدن"
          />
          <Stack direction="row" sx={{ gap: 1, mt: 2, flexWrap: 'wrap' }}>
            <TextField
              select
              size="small"
              label="نگه‌داری چت و تاریخچه"
              value={workspace.retentionDays}
              onChange={(e) => save({ retentionDays: Number(e.target.value) as RetentionDays }, 'ذخیره شد')}
              sx={{ minWidth: 200 }}
            >
              {[1, 7, 30, 90].map((n) => (
                <MenuItem key={n} value={n}>
                  {n.toLocaleString('fa')} روز
                </MenuItem>
              ))}
            </TextField>
            <Button
              color="error"
              variant={clearing ? 'contained' : 'text'}
              onBlur={() => setClearing(false)}
              onClick={async () => {
                if (!clearing) return setClearing(true)
                await call('history.clear', {}, 'پاک شد')
                setClearing(false)
              }}
            >
              {clearing ? 'چت و تاریخچه‌ی همه برای همیشه پاک بشه' : 'پاک کردن همین حالا'}
            </Button>
          </Stack>
          <Typography variant="body2" sx={{ color: 'text.secondary', mt: 1 }}>
            چت و تاریخچه روی سیستم مرکزی می‌مونن و قدیمی‌ترها خودکار پاک می‌شن.
          </Typography>
        </Card>
      )}
      {s.devices.some((d) => d.canSend) && <Hotkey app={app} boss={isBoss(s.self.level)} />}
      {isBoss(s.self.level) && <Sounds s={s} />}
      <Card variant="outlined" sx={{ p: 2 }}>
        <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
          این سیستم
        </Typography>
        <FormControlLabel
          control={<Switch checked={app.autoStart} onChange={(_, on) => void window.neda.setAutoStart(on)} />}
          label="با روشن شدن ویندوز، ندا هم اجرا بشه"
        />
        {app.isHub && (
          <>
            <Typography sx={{ mt: 1, mb: 2 }}>
              این سیستم مرکزیه و باید روشن بمونه. آدرسش:{' '}
              <b dir="ltr">{app.addresses.map((a) => (app.port === DEFAULT_PORT ? a : `${a}:${app.port}`)).join('  ,  ') || 'به شبکه وصل نیست'}</b>
            </Typography>
            <PortField app={app} />
          </>
        )}
        <Typography variant="body2" sx={{ color: 'text.secondary', mt: 1 }}>
          نسخه‌ی <span dir="ltr">{app.version}</span>
        </Typography>
        <Button color="error" sx={{ mt: 1 }} onClick={() => void window.neda.leave()}>
          قطع ارتباط این سیستم
        </Button>
      </Card>
    </Stack>
  )
}
