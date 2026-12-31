import createCache from '@emotion/cache'
import { CacheProvider } from '@emotion/react'
import { CssBaseline, ThemeProvider } from '@mui/material'
import rtlPlugin from '@mui/stylis-plugin-rtl'
import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { prefixer } from 'stylis'
import 'vazirmatn/Vazirmatn-font-face.css'
import { App } from './App'
import { Bar } from './Bar'
import { Popup } from './Popup'
import { Quick } from './Quick'
import { ToastProvider } from './toast'
import { theme } from './theme'

const cache = createCache({ key: 'rtl', stylisPlugins: [prefixer, rtlPlugin] })

const pages: Record<string, () => ReactNode> = { '#popup': Popup, '#quick': Quick, '#bar': Bar }
const Page = pages[location.hash] ?? App

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CacheProvider value={cache}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <ToastProvider><Page /></ToastProvider>
      </ThemeProvider>
    </CacheProvider>
  </StrictMode>
)
