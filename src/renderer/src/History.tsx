import { Box, Button, Card, Chip, Stack, Typography } from '@mui/material'
import { useCallback, useEffect, useState } from 'react'
import type { HistoryItem } from '../../shared/protocol'
import { statusOf } from './Messages'
import { colorInfo } from './theme'
import { useToast } from './toast'

const PAGE = 50

export function History() {
  const toast = useToast()
  const [list, setList] = useState<HistoryItem[]>()
  const [more, setMore] = useState(false)
  const load = useCallback(
    async (before?: number) => {
      const r = await window.neda.call('history.list', { before })
      if (!r.ok) return toast(r.error, 'error')
      const page = r.data as HistoryItem[]
      setMore(page.length === PAGE)
      setList((old) => (before ? [...(old ?? []), ...page] : page))
    },
    [toast]
  )
  useEffect(() => void load(), [load])

  if (!list) return null
  if (!list.length) return <Typography sx={{ textAlign: 'center', py: 10, color: 'text.secondary' }}>هنوز پیامی ثبت نشده.</Typography>
  return (
    <Stack sx={{ gap: 1 }}>
      {list.map((h) => (
        <Card key={h.id} variant="outlined" sx={{ p: 1.5 }}>
          <Stack direction="row" sx={{ gap: 1.5, alignItems: 'baseline', flexWrap: 'wrap' }}>
            <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: colorInfo[h.color].main }} />
            <Typography sx={{ flex: '1 1 240px', overflowWrap: 'anywhere' }}>
              <b>{h.mine ? 'تو' : h.fromName}:</b> {h.text}
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {new Date(h.at).toLocaleString('fa-IR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
            </Typography>
          </Stack>
          <Stack direction="row" sx={{ gap: 1, mt: 1, flexWrap: 'wrap' }}>
            {h.recipients.map((r) => {
              const open = r.status === 'sent' || r.status === 'delivered'
              const st = open ? { text: 'بی‌جواب', color: 'default' as const } : statusOf(r)
              return (
                <Chip
                  key={r.deviceId}
                  size="small"
                  variant="outlined"
                  color={st.color}
                  label={`${h.mine ? r.name : 'تو'}: ${st.text}`}
                  sx={{ height: 'auto', minHeight: 24, '& .MuiChip-label': { whiteSpace: 'normal', overflowWrap: 'anywhere' } }}
                />
              )
            })}
          </Stack>
        </Card>
      ))}
      {more && <Button onClick={() => void load(list.at(-1)!.at)}>قدیمی‌ترها</Button>}
    </Stack>
  )
}
