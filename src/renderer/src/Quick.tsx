import CloseIcon from '@mui/icons-material/Close'
import { Box, IconButton, Stack, Typography } from '@mui/material'
import { useEffect } from 'react'
import { Composer } from './Composer'
import { useApp, useFitWindow } from './hooks'

/** پنجره‌ی کلید میانبر */
export function Quick() {
  const app = useApp()
  const ref = useFitWindow()
  useEffect(() => {
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !e.defaultPrevented) window.neda.hideQuick()
    }
    // هر بار که پنجره باز شد، نشانگر داخل کادر متن باشد
    const focus = (): void => document.querySelector<HTMLTextAreaElement>('textarea:not([readonly])')?.focus()
    window.addEventListener('keydown', esc)
    window.addEventListener('focus', focus)
    return () => {
      window.removeEventListener('keydown', esc)
      window.removeEventListener('focus', focus)
    }
  }, [])
  return (
    <Box ref={ref} sx={{ bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider', p: 2 }}>
      <Stack direction="row" sx={{ alignItems: 'center', mb: 2 }}>
        <Typography variant="h6" component="h1" sx={{ flex: 1, WebkitAppRegion: 'drag' }}>
          پیام فوری
        </Typography>
        <IconButton aria-label="بستن" onClick={() => window.neda.hideQuick()}>
          <CloseIcon />
        </IconButton>
      </Stack>
      {app?.snapshot ? (
        <Composer s={app.snapshot} onSent={() => window.neda.hideQuick()} />
      ) : (
        <Typography color="error">ارتباط با سیستم مرکزی قطعه.</Typography>
      )}
    </Box>
  )
}
