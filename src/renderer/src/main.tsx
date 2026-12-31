import createCache from '@emotion/cache'
import { CacheProvider } from '@emotion/react'
import { CssBaseline, ThemeProvider } from '@mui/material'
import rtlPlugin from '@mui/stylis-plugin-rtl'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { prefixer } from 'stylis'
import 'vazirmatn/Vazirmatn-font-face.css'
import { App } from './App'
import { Popup } from './Popup'
import { ToastProvider } from './toast'
import { theme } from './theme'

const cache = createCache({ key: 'rtl', stylisPlugins: [prefixer, rtlPlugin] })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CacheProvider value={cache}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <ToastProvider>{location.hash === '#popup' ? <Popup /> : <App />}</ToastProvider>
      </ThemeProvider>
    </CacheProvider>
  </StrictMode>
)
