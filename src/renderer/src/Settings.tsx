import { Button, Card, FormControlLabel, Stack, Switch, TextField, Typography } from '@mui/material'
import { useState } from 'react'
import type { AppState } from '../../shared/bridge'
import { isBoss, type Snapshot } from '../../shared/protocol'
import { Hotkey, Sounds } from './SettingsExtra'
import { useCall } from './toast'

export function Settings({ app, s }: { app: AppState; s: Snapshot }) {
  const call = useCall()
  const [name, setName] = useState(s.workspace.name)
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
              onClick={() => void call('workspace.update', { name, staffToStaff: s.workspace.staffToStaff }, 'ذخیره شد')}
            >
              ذخیره
            </Button>
          </Stack>
          <FormControlLabel
            control={
              <Switch
                checked={s.workspace.staffToStaff}
                onChange={(_, staffToStaff) => void call('workspace.update', { name: s.workspace.name, staffToStaff })}
              />
            }
            label="کارمندها بتونن به هم پیام بدن"
          />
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
          <Typography sx={{ mt: 1 }}>
            این سیستم مرکزیه و باید روشن بمونه. آدرسش: <b dir="ltr">{app.addresses.join('  ,  ') || 'به شبکه وصل نیست'}</b>
          </Typography>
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
