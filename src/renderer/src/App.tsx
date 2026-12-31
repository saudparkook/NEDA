import { Alert, AppBar, Box, Button, Chip, CircularProgress, Container, Stack, Tab, Tabs, Toolbar, Typography } from '@mui/material'
import { useEffect, useState } from 'react'
import type { AppState } from '../../shared/bridge'
import { isBoss, type Snapshot } from '../../shared/protocol'
import { Devices } from './Devices'
import { Messages } from './Messages'
import { Settings } from './Settings'
import { Setup } from './Setup'

export function App() {
  const [app, setApp] = useState<AppState>()
  useEffect(() => {
    void window.neda.getApp().then(setApp)
    return window.neda.onApp(setApp)
  }, [])

  if (!app) return null
  if (!app.configured) return <Setup />
  if (app.snapshot && app.conn.state === 'online') return <Home app={app} s={app.snapshot} />
  return <Waiting app={app} />
}

const deniedText: Record<string, string> = {
  removed: 'مدیر اصلی این سیستم رو قبول نکرد یا حذفش کرد.',
  version: 'نسخه‌ی این برنامه با سیستم مرکزی یکی نیست. هر دو رو به آخرین نسخه آپدیت کن.',
  auth: 'سیستم مرکزی هویت این سیستم رو قبول نکرد. قطع ارتباط کن و دوباره وصل شو.',
  busy: 'سیستم‌های زیادی منتظر تأییدن. چند لحظه‌ی دیگه خودش دوباره تلاش می‌کنه.',
  fingerprint: 'این سیستم مرکزی همون قبلی نیست، برای همین وصل نشدیم. اگه سیستم مرکزی رو عوض کردین، قطع ارتباط کن و دوباره وصل شو.'
}

function Waiting({ app }: { app: AppState }) {
  const { conn } = app
  return (
    <Container maxWidth="xs" sx={{ minHeight: '100vh', display: 'grid', placeContent: 'center', textAlign: 'center' }}>
      <Stack sx={{ gap: 2.5, alignItems: 'center' }}>
        {app.hubError ? (
          <Alert severity="error" sx={{ textAlign: 'start' }}>
            {app.hubError} مشکل رو برطرف کن و ندا رو ببند و دوباره باز کن.
          </Alert>
        ) : conn.state === 'pending' ? (
          <>
            <Typography variant="h5">منتظر تأیید مدیر اصلی</Typography>
            <Typography sx={{ color: 'text.secondary' }}>
              این کد باید با کدی که مدیر اصلی می‌بینه یکی باشه:
            </Typography>
            <Typography dir="ltr" sx={{ fontSize: 52, fontWeight: 700, letterSpacing: 8, color: 'primary.main' }}>
              {conn.code}
            </Typography>
          </>
        ) : conn.state === 'denied' ? (
          <Alert severity="warning" sx={{ textAlign: 'start' }}>
            {deniedText[conn.reason] ?? 'اتصال رد شد.'}
          </Alert>
        ) : (
          <>
            <CircularProgress />
            <Typography variant="h5">در حال وصل شدن به سیستم مرکزی</Typography>
            <Typography sx={{ color: 'text.secondary' }}>
              مطمئن شو سیستم مرکزی روشنه و هر دو به یک شبکه وصلن. خودش دوباره تلاش می‌کنه.
            </Typography>
          </>
        )}
        <Button color="inherit" onClick={() => void window.neda.leave()}>
          {conn.state === 'pending' ? 'انصراف' : 'قطع ارتباط و راه‌اندازی دوباره'}
        </Button>
      </Stack>
    </Container>
  )
}

function Home({ app, s }: { app: AppState; s: Snapshot }) {
  const [tab, setTab] = useState(0)
  const boss = isBoss(s.self.level)
  return (
    <Box sx={{ minHeight: '100vh' }}>
      <AppBar position="sticky" elevation={0} sx={{ bgcolor: 'background.paper', color: 'text.primary', borderBottom: '1px solid', borderColor: 'divider' }}>
        <Toolbar sx={{ gap: 1.5 }}>
          <Typography variant="h6" noWrap sx={{ color: 'primary.main' }}>
            {s.workspace.name}
          </Typography>
          <Tabs value={tab} onChange={(_, v: number) => setTab(v)} sx={{ flex: 1 }}>
            <Tab label="پیام‌ها" />
            <Tab label={s.pending.length ? `سیستم‌ها (${s.pending.length.toLocaleString('fa')})` : 'سیستم‌ها'} />
            <Tab label="تنظیمات" />
          </Tabs>
          <Chip label={`${s.self.name}، ${s.self.title}`} sx={{ display: { xs: 'none', md: 'flex' } }} />
        </Toolbar>
      </AppBar>
      {s.pending.length > 0 && tab !== 1 && (
        <Alert severity="info" action={<Button onClick={() => setTab(1)}>بررسی</Button>} sx={{ borderRadius: 0 }}>
          یه سیستم جدید منتظر تأیید توئه.
        </Alert>
      )}
      <Container maxWidth="lg" sx={{ py: 3 }}>
        {tab === 0 && <Messages s={s} />}
        {tab === 1 && <Devices s={s} boss={boss} />}
        {tab === 2 && <Settings app={app} s={s} />}
      </Container>
    </Box>
  )
}
