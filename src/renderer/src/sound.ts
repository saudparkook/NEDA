import type { AudioFile, SoundName, SoundRef } from '../../shared/protocol'

let ctx: AudioContext | undefined

// [فرکانس، شروع، طول، بلندی]
type Note = [number, number, number, number]
const tunes: Record<Exclude<SoundName, 'none'>, { wave: OscillatorType; notes: Note[] }> = {
  chime: { wave: 'sine', notes: [[784, 0, 0.6, 0.6], [523, 0.32, 0.9, 0.6]] },
  bell: { wave: 'triangle', notes: [[1047, 0, 0.35, 0.6], [1047, 0.22, 0.35, 0.6], [1047, 0.44, 0.7, 0.6]] },
  alarm: {
    wave: 'square',
    notes: [0, 1, 2, 3, 4, 5].map((i): Note => [i % 2 ? 660 : 940, i * 0.2, 0.19, 0.35])
  },
  soft: { wave: 'sine', notes: [[587, 0, 0.5, 0.25]] }
}

const cache = new Map<string, string>()

/** صدا را از سیستم مرکزی می‌گیرد و آدرس قابل پخش برمی‌گرداند */
export async function loadAudio(audioId: string): Promise<string | undefined> {
  const r = await window.neda.call('audio.get', { audioId })
  if (!r.ok) return undefined
  const { mime, data } = r.data as AudioFile
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
  return URL.createObjectURL(new Blob([bytes], { type: mime }))
}

export function play(sound: SoundRef): void {
  if (!sound.startsWith('custom:')) return beep(sound as SoundName)
  void playCustom(sound.slice(7)).catch(() => beep('chime')) // اگر حذف شده، بی‌صدا نماند
}

async function playCustom(id: string): Promise<void> {
  const url = cache.get(id) ?? (await loadAudio(id))
  if (!url) throw new Error('missing sound')
  cache.set(id, url)
  await new Audio(url).play()
}

function beep(name: SoundName): void {
  if (name === 'none') return
  ctx ??= new AudioContext()
  void ctx.resume()
  const { wave, notes } = tunes[name]
  for (const [freq, at, len, gain] of notes) {
    const start = ctx.currentTime + 0.02 + at
    const osc = ctx.createOscillator()
    const vol = ctx.createGain()
    osc.type = wave
    osc.frequency.value = freq
    vol.gain.setValueAtTime(0.0001, start)
    vol.gain.exponentialRampToValueAtTime(gain, start + 0.015)
    vol.gain.exponentialRampToValueAtTime(0.0001, start + len)
    osc.connect(vol).connect(ctx.destination)
    osc.start(start)
    osc.stop(start + len + 0.02)
  }
}
