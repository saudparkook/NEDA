import { createTheme } from '@mui/material/styles'
import type { AlertColor, Level, SoundName } from '../../shared/protocol'

export const theme = createTheme({
  direction: 'rtl',
  palette: {
    primary: { main: '#00796B' },
    secondary: { main: '#B45309' },
    background: { default: '#F4F8F7', paper: '#FFFFFF' },
    text: { primary: '#17302C', secondary: '#526763' }
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: 'Vazirmatn, "Segoe UI", Tahoma, sans-serif',
    button: { fontWeight: 600, letterSpacing: 0 },
    h5: { fontWeight: 700 },
    h6: { fontWeight: 700 }
  },
  components: {
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiPaper: { defaultProps: { elevation: 0 } }
  }
})

/** main با متن سفید کنتراست کافی دارد */
export const colorInfo: Record<AlertColor, { name: string; main: string; soft: string }> = {
  blue: { name: 'آبی', main: '#1565C0', soft: '#E3EEFA' },
  green: { name: 'سبز', main: '#2E7D32', soft: '#E5F3E6' },
  orange: { name: 'نارنجی', main: '#B45309', soft: '#FDEFDD' },
  red: { name: 'قرمز', main: '#C62828', soft: '#FCE6E6' },
  purple: { name: 'بنفش', main: '#6A1B9A', soft: '#F2E6F7' }
}
export const soundNames: Record<SoundName, string> = {
  chime: 'دینگ‌دانگ',
  bell: 'زنگ',
  alarm: 'آژیر',
  soft: 'ملایم',
  none: 'بی‌صدا'
}
export const levelNames: Record<Level, string> = {
  owner: 'مدیر اصلی',
  manager: 'مدیر / پزشک',
  staff: 'کارمند'
}
