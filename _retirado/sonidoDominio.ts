import { alCambiarAudio, audioListo } from '@/lib/sonidoRueda'

/*
  El sonido del Santuario Malévolo en la portada, sintetizado con Web Audio (sin archivos): solo el fondo.
  Un retumbo grave de dos sierras desafinadas, un acorde con un tritono que respira y un viento que sopla
  (ruido por un pasabanda que se mueve despacio).
  Los cortes no suenan: se probaron un tintineo de hoja (sonaba a vidrio) y un golpe de aire, y quedó solo el fondo.
  Comparte el contexto y el botón de silencio de la rueda (sonidoRueda.ts). Si el audio no arrancó
  (sin clic todavía) o está silenciado, no suena nada.
*/

const VOLUMEN_DOMINIO = 0.42

type Grafo = { c: AudioContext; salida: GainNode }
let grafo: Grafo | null = null
let nivel = 0 // lo que se quiere: 1 con la portada en pantalla y abierta

function construir(c: AudioContext): Grafo {
  // ruido propio de 4 s: el de la rueda dura 0.3 s y en bucle se oiría la repetición
  const ruidoLargo = c.createBuffer(1, c.sampleRate * 4, c.sampleRate)
  const d = ruidoLargo.getChannelData(0)
  let marron = 0
  for (let i = 0; i < d.length; i++) {
    marron = (marron + 0.02 * (Math.random() * 2 - 1)) / 1.02 // ruido marrón: más cuerpo grave
    d[i] = marron * 3.5
  }

  const salida = c.createGain()
  salida.gain.value = 0
  salida.connect(c.destination)

  // respiración: todo el dominio sube y baja muy despacio
  const respira = c.createGain()
  respira.gain.value = 0.85
  respira.connect(salida)
  const lfoResp = c.createOscillator()
  lfoResp.frequency.value = 0.09
  const lfoRespG = c.createGain()
  lfoRespG.gain.value = 0.15
  lfoResp.connect(lfoRespG).connect(respira.gain)
  lfoResp.start()

  // 1. retumbo: sierras graves desafinadas por un pasabajos
  const pasabajos = c.createBiquadFilter()
  pasabajos.type = 'lowpass'
  pasabajos.frequency.value = 170
  pasabajos.Q.value = 1.1
  const gRetumbo = c.createGain()
  gRetumbo.gain.value = 0.3
  pasabajos.connect(gRetumbo).connect(respira)
  for (const f of [41.2, 41.75, 61.9]) {
    const o = c.createOscillator()
    o.type = 'sawtooth'
    o.frequency.value = f
    o.connect(pasabajos)
    o.start()
  }

  // 2. el acorde que se oye en parlantes chicos: La, Mi y Re# (tritono), con un leve trémolo
  const gAcorde = c.createGain()
  gAcorde.gain.value = 0.055
  gAcorde.connect(respira)
  for (const [f, v] of [
    [110, 1],
    [164.8, 0.6],
    [155.6, 0.45],
    [220.4, 0.25],
  ] as const) {
    const o = c.createOscillator()
    o.type = 'triangle'
    o.frequency.value = f
    const g = c.createGain()
    g.gain.value = v
    const trem = c.createOscillator()
    trem.frequency.value = 0.21 + Math.random() * 0.2
    const tremG = c.createGain()
    tremG.gain.value = v * 0.35
    trem.connect(tremG).connect(g.gain)
    o.connect(g).connect(gAcorde)
    o.start()
    trem.start()
  }

  // 3. viento: ruido por un pasabanda que se mueve
  const viento = c.createBufferSource()
  viento.buffer = ruidoLargo
  viento.loop = true
  const banda = c.createBiquadFilter()
  banda.type = 'bandpass'
  banda.frequency.value = 420
  banda.Q.value = 0.9
  const lfoViento = c.createOscillator()
  lfoViento.frequency.value = 0.07
  const lfoVientoG = c.createGain()
  lfoVientoG.gain.value = 220
  lfoViento.connect(lfoVientoG).connect(banda.frequency)
  const gViento = c.createGain()
  gViento.gain.value = 0.22
  viento.connect(banda).connect(gViento).connect(respira)
  viento.start()
  lfoViento.start()

  return { c, salida }
}

function aplicar() {
  const a = audioListo()
  if (a && !grafo) grafo = construir(a.c)
  if (!grafo) return
  const v = a ? nivel : 0
  grafo.salida.gain.setTargetAtTime(v * VOLUMEN_DOMINIO, grafo.c.currentTime, v > 0 ? 0.9 : 0.35)
}

alCambiarAudio(aplicar)

/** 1 = la portada está en pantalla y el dominio abierto; 0 = se apaga (con un fundido). */
export function setNivelDominio(v: number) {
  nivel = Math.max(0, Math.min(1, v))
  aplicar()
}
