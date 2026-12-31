import DnsIcon from '@mui/icons-material/DnsOutlined'
import LanIcon from '@mui/icons-material/LanOutlined'
import { Alert, Button, Card, CardActionArea, Container, List, ListItemButton, ListItemText, Stack, TextField, Typography } from '@mui/material'
import { useCallback, useEffect, useState } from 'react'
import type { Result } from '../../shared/bridge'
import { DEFAULT_PORT, type FoundHub } from '../../shared/protocol'

type Mode = 'choose' | 'hub' | 'join'

export function Setup() {
  const [mode, setMode] = useState<Mode>('choose')
  return (
    <Container maxWidth="sm" sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', justifyContent: 'center', py: 4 }}>
      {mode === 'choose' ? <Choose onPick={setMode} /> : <Form mode={mode} onBack={() => setMode('choose')} />}
    </Container>
  )
}

function Choose({ onPick }: { onPick: (m: Mode) => void }) {
  const options = [
    { mode: 'join' as const, icon: <LanIcon color="primary" fontSize="large" />, title: 'وصل شدن به ندا', text: 'ندا قبلاً روی یکی از سیستم‌ها راه افتاده و این سیستم به اون وصل می‌شه.' },
    { mode: 'hub' as const, icon: <DnsIcon color="primary" fontSize="large" />, title: 'اولین سیستم اینجاست', text: 'این سیستم مرکز ارتباط می‌شه. سیستمی رو انتخاب کن که همیشه روشنه، مثل پذیرش.' }
  ]
  return (
    <Stack sx={{ gap: 2 }}>
      <Typography variant="h5" component="h1">
        ندا رو راه بندازیم
      </Typography>
      {options.map((o) => (
        <Card key={o.mode} variant="outlined">
          <CardActionArea onClick={() => onPick(o.mode)} sx={{ p: 2.5 }}>
            <Stack direction="row" sx={{ gap: 2.5, alignItems: 'center' }}>
              {o.icon}
              <div>
                <Typography variant="h6">{o.title}</Typography>
                <Typography sx={{ color: 'text.secondary' }}>{o.text}</Typography>
              </div>
            </Stack>
          </CardActionArea>
        </Card>
      ))}
    </Stack>
  )
}

function Form({ mode, onBack }: { mode: 'hub' | 'join'; onBack: () => void }) {
  const [workspace, setWorkspace] = useState('')
  const [name, setName] = useState('')
  const [title, setTitle] = useState('')
  const [host, setHost] = useState('')
  const [port, setPort] = useState(DEFAULT_PORT)
  const [hubs, setHubs] = useState<FoundHub[]>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const search = useCallback(async () => {
    setHubs(undefined)
    const list = await window.neda.findHubs()
    setHubs(list)
    if (list.length === 1) {
      setHost(list[0].host)
      setPort(list[0].port)
    }
  }, [])
  useEffect(() => {
    if (mode === 'join') void search()
  }, [mode, search])

  const submit = async (): Promise<void> => {
    setBusy(true)
    const r: Result =
      mode === 'hub'
        ? await window.neda.setupHub({ workspace, name, title })
        : await window.neda.joinHub({ host, port, name, title })
    if (!r.ok) {
      setError(r.error)
      setBusy(false)
    }
  }
  const max = { htmlInput: { maxLength: 40 } }

  return (
    <Stack
      component="form"
      sx={{ gap: 2.5 }}
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <Typography variant="h5" component="h1">
        {mode === 'hub' ? 'راه‌اندازی سیستم مرکزی' : 'وصل شدن به ندا'}
      </Typography>
      {mode === 'hub' ? (
        <TextField required label="نام مجموعه" placeholder="مثلاً مطب دکتر احمدی" value={workspace} onChange={(e) => setWorkspace(e.target.value)} slotProps={max} />
      ) : (
        <>
          <Card variant="outlined">
            {hubs === undefined ? (
              <Typography sx={{ p: 2 }}>در حال گشتن دنبال سیستم مرکزی…</Typography>
            ) : (
              <>
                {hubs.length === 0 && (
                  <Typography sx={{ p: 2 }}>سیستم مرکزی پیدا نشد. آدرسش رو از «تنظیمات» همون سیستم ببین و پایین وارد کن.</Typography>
                )}
                <List disablePadding>
                  {hubs.map((h) => (
                    <ListItemButton
                      key={h.hubId}
                      selected={h.host === host}
                      onClick={() => {
                        setHost(h.host)
                        setPort(h.port)
                      }}
                    >
                      <ListItemText primary={h.name} secondary={h.host} />
                    </ListItemButton>
                  ))}
                </List>
                <Button onClick={() => void search()} sx={{ m: 1 }}>
                  جستجوی دوباره
                </Button>
              </>
            )}
          </Card>
          <TextField
            required
            label="آدرس سیستم مرکزی"
            placeholder="192.168.1.10"
            value={host}
            onChange={(e) => {
              setHost(e.target.value)
              setPort(DEFAULT_PORT)
            }}
            slotProps={{ htmlInput: { dir: 'ltr' } }}
          />
        </>
      )}
      <TextField required label="نام کاربر این سیستم" placeholder="مثلاً خانم رضایی" value={name} onChange={(e) => setName(e.target.value)} slotProps={max} />
      <TextField required label="سمت" placeholder="مثلاً پزشک، منشی، دستیار" value={title} onChange={(e) => setTitle(e.target.value)} slotProps={max} />
      {mode === 'hub' && (
        <Alert severity="info">کاربر این سیستم فعلاً مدیر اصلی می‌شه. بعد از وصل شدن بقیه، از بخش «سیستم‌ها» می‌تونی عوضش کنی.</Alert>
      )}
      {error && <Alert severity="error">{error}</Alert>}
      <Stack direction="row" sx={{ gap: 1 }}>
        <Button type="submit" variant="contained" size="large" loading={busy}>
          {mode === 'hub' ? 'راه‌اندازی' : 'وصل شو'}
        </Button>
        <Button size="large" color="inherit" onClick={onBack}>
          برگشت
        </Button>
      </Stack>
    </Stack>
  )
}
