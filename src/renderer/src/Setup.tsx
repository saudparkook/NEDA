import DnsIcon from '@mui/icons-material/DnsOutlined'
import LanIcon from '@mui/icons-material/LanOutlined'
import { Alert, Button, Card, CardActionArea, Container, List, ListItemButton, ListItemText, Stack, TextField, Typography } from '@mui/material'
import { useEffect, useState } from 'react'
import type { Result } from '../../shared/bridge'
import { DEFAULT_PORT, type FoundHub } from '../../shared/protocol'

type Mode = 'choose' | 'hub' | 'join'

export function Setup({ userName }: { userName: string }) {
  const [mode, setMode] = useState<Mode>('choose')
  return (
    <Container maxWidth="sm" sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', justifyContent: 'center', py: 4 }}>
      {mode === 'choose' ? <Choose onPick={setMode} /> : <Form mode={mode} userName={userName} onBack={() => setMode('choose')} />}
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

function Form({ mode, userName, onBack }: { mode: 'hub' | 'join'; userName: string; onBack: () => void }) {
  const [workspace, setWorkspace] = useState('')
  const [name, setName] = useState(userName)
  const [manual, setManual] = useState(false)
  const [title, setTitle] = useState('')
  const [host, setHost] = useState('')
  const [port, setPort] = useState(DEFAULT_PORT)
  const [hubs, setHubs] = useState<FoundHub[]>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // تا وقتی سیستم مرکزی پیدا نشده، خودش می‌گردد
  useEffect(() => {
    if (mode !== 'join' || manual) return
    let stop = false
    void (async () => {
      while (!stop) {
        const list = await window.neda.findHubs()
        if (stop) return
        setHubs(list)
        if (list.length) {
          setHost(list[0].host)
          setPort(list[0].port)
          return
        }
        await new Promise((r) => setTimeout(r, 1500))
      }
    })()
    return () => {
      stop = true
    }
  }, [mode, manual])

  const submit = async (): Promise<void> => {
    setBusy(true)
    // آدرس دستی می‌تواند پورت هم داشته باشد: 192.168.1.10:5000
    const typed = /^([^:]+):(\d{1,5})$/.exec(host.trim())
    const r: Result =
      mode === 'hub'
        ? await window.neda.setupHub({ workspace, name, title })
        : await window.neda.joinHub({ host: typed?.[1] ?? host, port: typed ? Number(typed[2]) : port, name, title })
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
            {!hubs?.length ? (
              <Typography sx={{ p: 2 }}>در حال گشتن دنبال سیستم مرکزی… مطمئن شو روشنه و هر دو به یک شبکه وصلن.</Typography>
            ) : (
              <>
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
              </>
            )}
          </Card>
          {!manual && (
            <Button color="inherit" sx={{ alignSelf: 'flex-start' }} onClick={() => setManual(true)}>
              پیدا نشد؟ وارد کردن دستی آدرس
            </Button>
          )}
          {manual && <TextField
            required
            label="آدرس سیستم مرکزی"
            placeholder="192.168.1.10"
            value={host}
            onChange={(e) => {
              setHost(e.target.value)
              setPort(DEFAULT_PORT)
            }}
            helperText="آدرس توی «تنظیمات» سیستم مرکزی نوشته شده. اگه پورت هم داره، همون‌طور کامل بنویس."
            slotProps={{ htmlInput: { dir: 'ltr' } }}
          />}
        </>
      )}
      <TextField required label="نام کاربر این سیستم" placeholder="مثلاً خانم رضایی" value={name} onChange={(e) => setName(e.target.value)} slotProps={max} />
      <TextField required label="سمت" placeholder="مثلاً پزشک، منشی، دستیار" value={title} onChange={(e) => setTitle(e.target.value)} slotProps={max} />
      {mode === 'hub' && (
        <Alert severity="info">کاربر این سیستم فعلاً مدیر اصلی می‌شه. بعد از وصل شدن بقیه، از بخش «سیستم‌ها» می‌تونی عوضش کنی.</Alert>
      )}
      {error && <Alert severity="error">{error}</Alert>}
      <Stack direction="row" sx={{ gap: 1 }}>
        <Button type="submit" variant="contained" size="large" loading={busy} disabled={mode === 'join' && !host}>
          {mode === 'hub' ? 'راه‌اندازی' : 'وصل شو'}
        </Button>
        <Button size="large" color="inherit" onClick={onBack}>
          برگشت
        </Button>
      </Stack>
    </Stack>
  )
}
