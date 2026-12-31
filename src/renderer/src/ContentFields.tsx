// تنظیمات یک پیام؛ هم در پیام فوری استفاده می‌شود هم در ویرایش دکمه‌ها.
import VolumeUpIcon from '@mui/icons-material/VolumeUpOutlined'
import { Autocomplete, Box, Chip, FormControlLabel, IconButton, MenuItem, Stack, Switch, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material'
import { COLORS, DEFAULT_ACTIONS, SOUNDS, type AlertContent, type AlertKind, type DeviceView, type SoundRef, type SoundView } from '../../shared/protocol'
import { play } from './sound'
import { colorInfo, soundNames } from './theme'

interface Props {
  sounds: SoundView[]
  value: AlertContent
  onChange: (patch: Partial<AlertContent>) => void
}

export const emptyContent: AlertContent = {
  text: '',
  color: 'blue',
  sound: 'chime',
  kind: 'action',
  actions: DEFAULT_ACTIONS,
  urgent: false,
  private: false,
  stopOnFirst: false,
  repeatSec: 15,
  timeoutSec: 60
}

export function Recipients({ devices, boss, value, onChange }: { devices: DeviceView[]; boss: boolean; value: string[]; onChange: (to: string[]) => void }) {
  const toggle = (id: string): void => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])
  return (
    <Stack direction="row" role="group" aria-label="گیرنده‌ها" sx={{ gap: 1, flexWrap: 'wrap' }}>
      <Chip label={boss ? 'همه‌ی تیمم' : 'همه'} onClick={() => onChange([])} color={value.length ? 'default' : 'primary'} aria-pressed={!value.length} />
      {devices.map((d) => {
        const on = value.includes(d.id)
        return (
          <Chip key={d.id} label={!d.online ? `${d.name} (آفلاین)` : d.dnd ? `${d.name} (مزاحم نشو)` : d.name} onClick={() => toggle(d.id)} color={on ? 'primary' : 'default'} aria-pressed={on} />
        )
      })}
    </Stack>
  )
}

export function KindPicker({ value, onChange }: { value: AlertKind; onChange: (k: AlertKind) => void }) {
  return (
    <ToggleButtonGroup exclusive size="small" color="primary" value={value} onChange={(_, k: AlertKind | null) => k && onChange(k)} aria-label="نوع پیام">
      <ToggleButton value="read">فقط خواندنی</ToggleButton>
      <ToggleButton value="action">اکشن سریع</ToggleButton>
      <ToggleButton value="reply">پاسخ متنی</ToggleButton>
    </ToggleButtonGroup>
  )
}

export function ColorPicker({ value, onChange }: { value: AlertContent['color']; onChange: (c: AlertContent['color']) => void }) {
  return (
    <Stack direction="row" role="radiogroup" aria-label="رنگ" sx={{ gap: 0.5 }}>
      {COLORS.map((c) => (
        <Tooltip key={c} title={colorInfo[c].name}>
          <IconButton role="radio" aria-checked={value === c} aria-label={colorInfo[c].name} onClick={() => onChange(c)} sx={{ p: 0.75 }}>
            <Box sx={{ width: 24, height: 24, borderRadius: '50%', bgcolor: colorInfo[c].main, outline: value === c ? '3px solid' : 'none', outlineColor: colorInfo[c].main, outlineOffset: 2 }} />
          </IconButton>
        </Tooltip>
      ))}
    </Stack>
  )
}

const repeatOptions = [0, 5, 15, 30, 60]
const timeoutOptions = [0, 20, 60, 120, 300]
const seconds = (n: number): string =>
  n === 0 ? 'خاموش' : n < 60 ? `${n.toLocaleString('fa')} ثانیه` : `${(n / 60).toLocaleString('fa')} دقیقه`

export const knownSound = (sound: SoundRef, sounds: SoundView[]): SoundRef =>
  !sound.startsWith('custom:') || sounds.some((s) => `custom:${s.id}` === sound) ? sound : 'chime'

export function MoreFields({ value: v, sounds, onChange }: Props) {
  const soundValue = knownSound(v.sound, sounds)
  return (
    <Stack sx={{ gap: 2 }}>
      {v.kind !== 'read' && (
        <Autocomplete
          multiple
          freeSolo
          options={DEFAULT_ACTIONS}
          value={v.actions}
          onChange={(_, list) => {
            const clean = [...new Set(list.map((x) => x.trim().slice(0, 40)).filter(Boolean))]
            onChange({ actions: clean.slice(0, 4) })
          }}
          renderInput={(p) => (
            <TextField {...p} label="دکمه‌های جواب" helperText="بنویس و Enter بزن. حداکثر ۴ تا؛ اولی یعنی قبول کردن." />
          )}
        />
      )}
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 2 }}>
        <Stack direction="row" sx={{ flex: 1, alignItems: 'center' }}>
          <TextField select fullWidth size="small" label="صدا" value={soundValue} onChange={(e) => onChange({ sound: e.target.value as SoundRef })}>
            {SOUNDS.map((s) => (
              <MenuItem key={s} value={s}>
                {soundNames[s]}
              </MenuItem>
            ))}
            {sounds.map((s) => (
              <MenuItem key={s.id} value={`custom:${s.id}`}>
                {s.name}
              </MenuItem>
            ))}
          </TextField>
          <Tooltip title="پخش نمونه">
            <span>
              <IconButton aria-label="پخش نمونه" disabled={v.sound === 'none'} onClick={() => play(v.sound)}>
                <VolumeUpIcon />
              </IconButton>
            </span>
          </Tooltip>
        </Stack>
        <TextField select size="small" label="تکرار صدا" sx={{ flex: 1 }} value={v.repeatSec} onChange={(e) => onChange({ repeatSec: Number(e.target.value) })}>
          {repeatOptions.map((n) => (
            <MenuItem key={n} value={n}>
              {n ? `هر ${seconds(n)}` : seconds(n)}
            </MenuItem>
          ))}
        </TextField>
        <TextField select size="small" label="اگه جواب نداد خبرم کن" sx={{ flex: 1 }} value={v.timeoutSec} onChange={(e) => onChange({ timeoutSec: Number(e.target.value) })}>
          {timeoutOptions.map((n) => (
            <MenuItem key={n} value={n}>
              {n ? `بعد از ${seconds(n)}` : seconds(n)}
            </MenuItem>
          ))}
        </TextField>
      </Stack>
      <FormControlLabel
        control={<Switch checked={!!v.private} onChange={(_, on) => onChange({ private: on })} />}
        label="محرمانه: متن و صدا فقط با کلیک گیرنده باز بشه"
      />
      {v.kind !== 'read' && (
        <FormControlLabel
          control={<Switch checked={v.stopOnFirst} onChange={(_, on) => onChange({ stopOnFirst: on })} />}
          label={<Typography>با قبول کردن یک نفر، هشدار بقیه قطع بشه</Typography>}
        />
      )}
    </Stack>
  )
}
