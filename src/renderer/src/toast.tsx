import { Alert, Snackbar } from '@mui/material'
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import type { Method, Params } from '../../shared/protocol'

type Show = (text: string, severity?: 'success' | 'error') => void
const Ctx = createContext<Show>(() => {})
export const useToast = (): Show => useContext(Ctx)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState({ open: false, text: '', severity: 'success' as 'success' | 'error' })
  const show = useCallback<Show>((text, severity = 'success') => setToast({ open: true, text, severity }), [])
  return (
    <Ctx.Provider value={show}>
      {children}
      <Snackbar
        open={toast.open}
        autoHideDuration={toast.severity === 'error' ? 6000 : 2500}
        onClose={(_, why) => why !== 'clickaway' && setToast((t) => ({ ...t, open: false }))}
      >
        <Alert variant="filled" severity={toast.severity}>
          {toast.text}
        </Alert>
      </Snackbar>
    </Ctx.Provider>
  )
}

/** درخواست به سیستم مرکزی؛ خطا را خودش نشان می‌دهد و موفق بودن را برمی‌گرداند */
export function useCall() {
  const toast = useToast()
  return useCallback(
    async <M extends Method>(method: M, params: Params<M>, done?: string): Promise<boolean> => {
      const r = await window.neda.call(method, params)
      if (!r.ok) toast(r.error, 'error')
      else if (done) toast(done)
      return r.ok
    },
    [toast]
  )
}
