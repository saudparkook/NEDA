import { Alert, AppBar, Box, Button, Chip, CircularProgress, Container, FormControlLabel, Stack, Switch, Tab, Tabs, Toolbar, Typography } from '@mui/material'
import { useEffect, useState } from 'react'
import type { AppState } from '../../shared/bridge'
import { isBoss, type Snapshot } from '../../shared/protocol'
import { Chat } from './Chat'
import { Devices } from './Devices'
import { History } from './History'
import { Messages } from './Messages'
import { Settings } from './Settings'
import { Setup } from './Setup'
import { useApp } from './hooks'
import { PortField } from './SettingsExtra'
import { useCall } from './toast'

export function App() {
  const app = useApp()

  if (!app) return null
  if (!app.configured) return <Setup userName={app.userName} />
  if (app.snapshot && app.conn.state === 'online') return <Home app={app} s={app.snapshot} />
  return <Waiting app={app} />
}

const deniedText: Record<string, string> = {
  removed: 'مدیر این سیستم رو قبول نکرد یا حذفش کرد. اگه اشتباه شده، دوباره درخواست بده.',
  version: 'نسخه‌ی این برنامه با سیستم مرکزی یکی نیست. هر دو رو به آخرین نسخه آپدیت کن.',
  auth: 'سیستم مرکزی هویت این سیستم رو قبول نکرد. قطع ارتباط کن و دوباره وصل شو.',
  busy: 'سیستم‌های زیادی منتظر تأییدن. چند لحظه‌ی دیگه خودش دوباره تلاش می‌کنه.',
  fingerprint: 'این سیستم مرکزی همون قبلی نیست، برای همین وصل نشدیم. اگه سیستم مرکزی رو عوض کردین، قطع ارتباط کن و دوباره وصل شو.'
}

function UpdateBanner({ u }: { u: AppState['update'] }) {
  if (!u) return null
  const busy = u.state === 'downloading' || u.state === 'installing'
  return (
    <Alert
      severity={u.state === 'failed' ? 'error' : 'info'}
      sx={{ borderRadius: 0, textAlign: 'start' }}
      action={!busy && <Button onClick={() => window.neda.installUpdate()}>{u.state === 'failed' ? 'دوباره' : 'دریافت و نصب'}</Button>}
    >
      {u.state === 'available' && 'نسخه‌ی جدید ندا آماده‌ست. نصبش اجازه‌ی مدیر ویندوز رو می‌خواد.'}
      {u.state === 'downloading' && `در حال دریافت نسخه‌ی جدید: ${(u.percent ?? 0).toLocaleString('fa')}٪`}
      {u.state === 'installing' && 'نسخه‌ی جدید دریافت شد. نصب شروع می‌شه.'}
      {u.state === 'failed' && u.error}
    </Alert>
  )
}

function Waiting({ app }: { app: AppState }) {
  const { conn } = app
  return (
    <Container maxWidth="xs" sx={{ minHeight: '100vh', display: 'grid', placeContent: 'center', textAlign: 'center' }}>
      <Stack sx={{ gap: 2.5, alignItems: 'center' }}>
        {app.hubError ? (
          <>
            <Alert severity="error" sx={{ textAlign: 'start' }}>
              {app.hubError} پورت رو عوض کن، یا اون برنامه رو ببند و ندا رو دوباره باز کن.
            </Alert>
            <PortField app={app} />
          </>
        ) : conn.state === 'pending' ? (
          <>
            <Typography variant="h5">منتظر اجازه‌ی مدیر</Typography>
            <Typography sx={{ color: 'text.secondary' }}>
              درخواستت روی صفحه‌ی پزشک یا مدیر رفت. قبول که کنه، خودش وصل می‌شه و دفعه‌های بعد هم خودکاره.
            </Typography>
            <CircularProgress />
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              شناسه‌ی این سیستم: <span dir="ltr">{conn.code}</span>
            </Typography>
          </>
        ) : conn.state === 'denied' ? (
          <>
            <Alert severity="warning" sx={{ textAlign: 'start' }}>
              {deniedText[conn.reason] ?? 'اتصال رد شد.'}
            </Alert>
            {conn.reason === 'removed' && (
              <Button variant="contained" size="large" onClick={() => window.neda.askAgain()}>
                درخواست دوباره
              </Button>
            )}
          </>
        ) : (
          <>
            <CircularProgress />
            <Typography variant="h5">در حال وصل شدن به سیستم مرکزی</Typography>
            <Typography sx={{ color: 'text.secondary' }}>
              مطمئن شو سیستم مرکزی روشنه و هر دو به یک شبکه وصلن. خودش دوباره تلاش می‌کنه.
            </Typography>
          </>
        )}
        <UpdateBanner u={app.update} />
        <Button color="inherit" onClick={() => void window.neda.leave()}>
          {conn.state === 'pending' ? 'انصراف' : 'قطع ارتباط و راه‌اندازی دوباره'}
        </Button>
      </Stack>
    </Container>
  )
}

type TabName = 'messages' | 'chat' | 'history' | 'devices' | 'settings'

function Home({ app, s }: { app: AppState; s: Snapshot }) {
  const [tab, setTab] = useState<TabName>('messages')
  const [peer, setPeer] = useState<string>()
  const call = useCall()
  useEffect(
    () =>
      window.neda.onOpenChat((id) => {
        setPeer(id)
        setTab('chat')
      }),
    []
  )
  const unread = Object.values(s.chats).reduce((n, c) => n + c.unread, 0)
  const count = (text: string, n: number): string => (n ? `${text} (${n.toLocaleString('fa')})` : text)
  const boss = isBoss(s.self.level)
  return (
    <Box sx={{ minHeight: '100vh' }}>
      <AppBar position="sticky" elevation={0} sx={{ bgcolor: 'background.paper', color: 'text.primary', borderBottom: '1px solid', borderColor: 'divider' }}>
        <Toolbar sx={{ gap: 1.5 }}>
          <Typography variant="h6" noWrap sx={{ color: 'primary.main' }}>
            {s.workspace.name}
          </Typography>
          <Tabs value={tab} onChange={(_, v: TabName) => setTab(v)} variant="scrollable" sx={{ flex: 1 }}>
            <Tab value="messages" label="پیام‌ها" />
            <Tab value="chat" label={count('چت', unread)} />
            <Tab value="history" label="تاریخچه" />
            <Tab value="devices" label={count('سیستم‌ها', s.pending.length)} />
            <Tab value="settings" label="تنظیمات" />
          </Tabs>
          {boss && (
            <FormControlLabel
              control={<Switch checked={s.self.dnd} onChange={(_, on) => void call('self.dnd', { on })} />}
              label="مزاحم نشو"
              sx={{ whiteSpace: 'nowrap' }}
            />
          )}
          <Chip label={`${s.self.name}، ${s.self.title}`} sx={{ display: { xs: 'none', md: 'flex' } }} />
        </Toolbar>
      </AppBar>
      {s.pending.length > 0 && tab !== 'devices' && (
        <Alert severity="info" action={<Button onClick={() => setTab('devices')}>بررسی</Button>} sx={{ borderRadius: 0 }}>
          یه سیستم جدید منتظر تأیید توئه.
        </Alert>
      )}
      <UpdateBanner u={app.update} />
      <Container maxWidth="lg" sx={{ py: 3 }}>
        {tab === 'messages' && <Messages s={s} />}
        {tab === 'chat' && <Chat s={s} peer={peer} onPeer={setPeer} />}
        {tab === 'history' && <History />}
        {tab === 'devices' && <Devices s={s} boss={boss} />}
        {tab === 'settings' && <Settings app={app} s={s} />}
      </Container>
    </Box>
  )
}
