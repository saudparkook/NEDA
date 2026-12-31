import DragIcon from '@mui/icons-material/DragIndicator'
import { Box, Button, Stack, Typography } from '@mui/material'
import { useState } from 'react'
import type { AlertButton } from '../../shared/protocol'
import { useApp, useFitWindow } from './hooks'
import { colorInfo } from './theme'

/** نوار شناور: پنج دکمه‌ی اول و پیام فوری */
export function Bar() {
  const app = useApp()
  const ref = useFitWindow()
  const [result, setResult] = useState<{ id: string; ok: boolean }>()

  const fire = async ({ id, title: _, to, ...content }: AlertButton): Promise<void> => {
    const r = await window.neda.call('alert.send', { to, content })
    setResult({ id, ok: r.ok })
    setTimeout(() => setResult(undefined), 1800)
  }
  return (
    <Box ref={ref} sx={{ bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider', p: 1 }}>
      <Stack direction="row" sx={{ alignItems: 'center', color: 'text.secondary', WebkitAppRegion: 'drag', pb: 0.5 }}>
        <DragIcon fontSize="small" />
        <Typography variant="body2">ندا</Typography>
      </Stack>
      <Stack sx={{ gap: 0.75 }}>
        {app?.snapshot?.buttons.slice(0, 5).map((b) => (
          <Button
            key={b.id}
            variant="contained"
            disabled={result?.id === b.id && result.ok}
            onClick={() => void fire(b)}
            sx={{ bgcolor: colorInfo[b.color].main, '&:hover': { bgcolor: colorInfo[b.color].main, filter: 'brightness(.9)' } }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {result?.id !== b.id ? b.title : result.ok ? 'فرستاده شد' : 'فرستاده نشد'}
            </span>
          </Button>
        ))}
        <Button variant="outlined" onClick={() => window.neda.openQuick()}>
          پیام فوری
        </Button>
      </Stack>
    </Box>
  )
}
