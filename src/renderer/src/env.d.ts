import type { NedaBridge } from '../../shared/bridge'
declare global {
  interface Window {
    neda: NedaBridge
  }
}
