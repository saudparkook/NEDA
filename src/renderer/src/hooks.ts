import { useEffect, useRef, useState, type RefObject } from 'react'
import type { AppState } from '../../shared/bridge'

export function useApp(): AppState | undefined {
  const [app, setApp] = useState<AppState>()
  useEffect(() => {
    void window.neda.getApp().then(setApp)
    return window.neda.onApp(setApp)
  }, [])
  return app
}

/** پنجره را هم‌قد محتوا نگه می‌دارد */
export function useFitWindow(): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => window.neda.windowHeight(el.getBoundingClientRect().height))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return ref
}
