/*
  El sonido de la rueda de Mahoraga, sintetizado con Web Audio (sin archivos):
  un golpe grave, el chasquido metálico del engranaje, una resonancia de campana y un segundo clic
  cuando el diente encaja. Al completar la adaptación, un golpe más hondo que resuena más tiempo.
  (Se probó un crujido de puerta malograda y un clip de Pixabay; se quedó este, el primero.)
  Los navegadores no dejan sonar nada hasta el primer clic o tecla: `desbloquear` se llama en ese gesto.
*/

let ctx: AudioContext | null = null
let ruido: AudioBuffer | null = null
let activo = true
const oyentes = new Set<() => void>()
const avisar = () => oyentes.forEach((f) => f())

/** El botón de sonido de la rueda silencia todo (la rueda, el dominio de la portada y el tajo del final). */
export function setSonidoActivo(v: boolean) {
  if (activo === v) return
  activo = v
  avisar()
}

/** Avisa cuando el audio arranca o se silencia/activa. Devuelve la función para dejar de escuchar. */
export function alCambiarAudio(fn: () => void) {
  oyentes.add(fn)
  return () => void oyentes.delete(fn)
}

/** El contexto y el ruido compartidos, solo si el audio ya suena y no está silenciado. */
export function audioListo(): { c: AudioContext; ruido: AudioBuffer } | null {
  return ctx && ctx.state === 'running' && ruido && activo ? { c: ctx, ruido } : null
}

// con la pestaña oculta no suena nada
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return
    if (document.hidden) void ctx.suspend()
    else void ctx.resume().then(avisar)
  })
}

/** Arranca el audio (debe llamarse dentro de un clic, toque o tecla). Resuelve true cuando ya suena. */
export function desbloquear(): Promise<boolean> {
  try {
    ctx ??= new AudioContext()
    if (!ruido) {
      ruido = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.3), ctx.sampleRate)
      const d = ruido.getChannelData(0)
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    }
    const c = ctx
    if (c.state === 'running') return Promise.resolve(true)
    return c.resume().then(
      () => {
        avisar()
        return c.state === 'running'
      },
      () => false,
    )
  } catch {
    ctx = null
    return Promise.resolve(false)
  }
}

export const sonidoListo = () => ctx?.state === 'running'

function envolvente(g: GainNode, t: number, pico: number, ataque: number, caida: number) {
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(pico, t + ataque)
  g.gain.exponentialRampToValueAtTime(0.0001, t + ataque + caida)
}

function chasquido(c: AudioContext, salida: AudioNode, t: number, frecuencia: number, pico: number, caida: number) {
  const n = c.createBufferSource()
  n.buffer = ruido
  const f = c.createBiquadFilter()
  f.type = 'bandpass'
  f.frequency.value = frecuencia
  f.Q.value = 1.4
  const g = c.createGain()
  envolvente(g, t, pico, 0.002, caida)
  n.connect(f).connect(g).connect(salida)
  n.start(t)
  n.stop(t + caida + 0.05)
}

/** Un octavo de vuelta. `final` = la adaptación se completa. */
export function sonarGiro(final = false, volumen = 0.55) {
  const c = ctx
  if (!c || c.state !== 'running' || !ruido || !activo) return
  const t = c.currentTime + 0.005
  const salida = c.createGain()
  salida.gain.value = volumen
  salida.connect(c.destination)

  // golpe grave que cae de tono
  const o = c.createOscillator()
  o.type = 'sine'
  o.frequency.setValueAtTime(final ? 110 : 150, t)
  o.frequency.exponentialRampToValueAtTime(final ? 38 : 52, t + (final ? 0.35 : 0.14))
  const g = c.createGain()
  envolvente(g, t, final ? 1 : 0.8, 0.004, final ? 0.7 : 0.22)
  o.connect(g).connect(salida)
  o.start(t)
  o.stop(t + 1)

  // chasquido del diente y el segundo clic cuando encaja
  chasquido(c, salida, t, 2600, 0.5, 0.05)
  chasquido(c, salida, t + 0.075, 3400, 0.22, 0.035)

  // resonancia metálica (parciales inarmónicos, como una campana de bronce)
  const base = final ? 196 : 523
  const parciales = final ? [1, 2.32, 4.25, 6.8] : [1, 2.27, 3.8, 5.18]
  parciales.forEach((k, i) => {
    const p = c.createOscillator()
    p.type = 'sine'
    p.frequency.value = base * k
    const gp = c.createGain()
    envolvente(gp, t, (final ? 0.28 : 0.11) / (i + 1), 0.003, (final ? 2.6 : 0.7) / (1 + i * 0.4))
    p.connect(gp).connect(salida)
    p.start(t)
    p.stop(t + 3)
  })
}

/** El corte que divide el mundo: un silbido filoso que barre de grave a agudo, el filo y un estruendo hondo. */
export function sonarTajo(volumen = 0.7) {
  const c = ctx
  if (!c || c.state !== 'running' || !ruido || !activo) return
  const t = c.currentTime + 0.005
  const salida = c.createGain()
  salida.gain.value = volumen
  salida.connect(c.destination)

  // silbido: ruido por un pasabanda que sube rápido
  const n = c.createBufferSource()
  n.buffer = ruido
  n.loop = true
  const bp = c.createBiquadFilter()
  bp.type = 'bandpass'
  bp.Q.value = 2.5
  bp.frequency.setValueAtTime(700, t)
  bp.frequency.exponentialRampToValueAtTime(7500, t + 0.22)
  const gn = c.createGain()
  envolvente(gn, t, 0.9, 0.06, 0.32)
  n.connect(bp).connect(gn).connect(salida)
  n.start(t)
  n.stop(t + 0.5)

  // el filo: un tintineo agudo y breve
  for (const [f, v] of [[4200, 0.12], [6300, 0.07]] as const) {
    const o = c.createOscillator()
    o.type = 'sine'
    o.frequency.value = f
    const g = c.createGain()
    envolvente(g, t + 0.16, v, 0.002, 0.5)
    o.connect(g).connect(salida)
    o.start(t + 0.16)
    o.stop(t + 0.8)
  }

  // estruendo: el espacio que se parte
  const o = c.createOscillator()
  o.type = 'sine'
  o.frequency.setValueAtTime(70, t + 0.18)
  o.frequency.exponentialRampToValueAtTime(28, t + 1.2)
  const g = c.createGain()
  envolvente(g, t + 0.18, 1, 0.01, 1.3)
  o.connect(g).connect(salida)
  o.start(t + 0.18)
  o.stop(t + 1.6)
}
