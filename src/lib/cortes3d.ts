import * as THREE from 'three'

/*
  Los cortes del santuario de Sukuna, en el espacio 3D de la escena.
  Cada corte es una cinta curva (arco de Bézier) que se traza en ~70 ms, arde al rojo con un núcleo
  blanco y se apaga. La cinta mira siempre a la cámara (como una línea con grosor), pero vive en el mundo:
  tiene perspectiva, paralaje y, como el splat escribe profundidad, queda oculta detrás del templo.
  Todos los cortes son instancias de una sola malla (una llamada de dibujo).
*/

const MAX = 1600
const TRAZO = 0.03 // s: el tajo cruza casi de golpe
const VIDA = 0.48 // s
const SEGMENTOS = 40

const azar = (a: number, b: number) => a + Math.random() * (b - a)

/** Un cilindro del mundo (centro x/z, radio y alto en m) donde también caen tajos, por todos lados del modelo. */
export type ZonaCortes = { x: number; z: number; radio: number; alto: number }

const VERT = /* glsl */ `
attribute vec3 aP0;
attribute vec3 aC;
attribute vec3 aP1;
attribute vec4 aT;     // inicio (s), trazo (s), vida (s), -
attribute vec4 aForma; // medio ancho del núcleo (m), intensidad, tono, -
uniform float uT;
varying float vU;
varying float vV;
varying float vEdad;
varying vec4 vTiempo;
varying vec4 vForma;

vec3 bez(float u) {
  float a = (1.0 - u) * (1.0 - u), b = 2.0 * (1.0 - u) * u, c = u * u;
  return a * aP0 + b * aC + c * aP1;
}

void main() {
  float u = position.x, v = position.y;
  vec3 B = bez(u);
  vec3 T = normalize(2.0 * (1.0 - u) * (aC - aP0) + 2.0 * u * (aP1 - aC));
  vec3 V = normalize(cameraPosition - B);
  vec3 S = normalize(cross(T, V));
  float edad = uT - aT.x;
  float punta = pow(sin(3.14159265 * u), 0.45);           // afilado en los extremos
  float golpe = 1.0 + 0.7 * exp(-max(edad - aT.y, 0.0) * 9.0); // se ensancha un instante al terminar de trazarse
  // la cinta cubre núcleo + brillo: 9 veces el medio ancho del núcleo
  vec3 p = B + S * v * aForma.x * 9.0 * punta * golpe;
  vU = u; vV = v; vEdad = edad; vTiempo = aT; vForma = aForma;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`

const FRAG = /* glsl */ `
uniform float uBrillo;
varying float vU;
varying float vV;
varying float vEdad;
varying vec4 vTiempo;
varying vec4 vForma;

void main() {
  if (vEdad < 0.0) discard;
  float trazo = vTiempo.y, vida = vTiempo.z;
  float avance = 1.0 - pow(1.0 - clamp(vEdad / trazo, 0.0, 1.0), 3.0);
  if (vU > avance) discard;
  float cabeza = smoothstep(avance - 0.35, avance, vU);              // la punta que avanza arde más
  float brillo = vEdad < trazo ? 1.0 : exp(-(vEdad - trazo) / (vida * 0.32));
  float fin = 1.0 - smoothstep(vida * 0.5, vida, vEdad);
  float d = abs(vV) * 9.0;                                           // en medios anchos del núcleo
#ifdef ANIME
  // como en el anime: una grieta negra y nítida con un filo blanco pegado que estalla y se apaga.
  // Mezcla premultiplicada: el negro tapa lo que hay detrás, el blanco emite.
  float negro = (1.0 - smoothstep(0.7, 1.1, d)) * fin;               // la grieta dura toda la vida del corte
  float filo = exp(-pow(max(d - 0.85, 0.0) / 0.6, 2.0));           // el borde blanco, pegado al negro
  float halo = exp(-d * 0.6) * 0.28;                                 // el resplandor, corto: no tapa la escena
  float luz = (filo + halo) * brillo * fin * mix(0.8, 1.4, cabeza) * vForma.y;
  vec3 col = vec3(1.0, 0.975, 0.965) * luz * (1.0 - negro) * 1.5;
  gl_FragColor = vec4(col * uBrillo, clamp(negro + luz * 0.6, 0.0, 1.0));
#else
  float nucleo = exp(-d * d * 1.4);
  float halo = exp(-d * 0.55);
  // carmesí: el brillo es rojo puro y el núcleo arde al rojo blanco, no blanco
  vec3 rojo = mix(vec3(1.0, 0.0, 0.015), vec3(1.0, 0.07, 0.03), vForma.z);
  vec3 col = rojo * halo * 2.9 + mix(rojo, vec3(1.0, 0.62, 0.55), 0.5) * nucleo * 3.3;
  float a = (nucleo + halo) * brillo * fin * mix(0.75, 1.3, cabeza) * vForma.y;
  gl_FragColor = vec4(col * uBrillo, clamp(a, 0.0, 1.0));
#endif
}`

type Corte = { inicio: number; dist: number; fuerza: number }

export type Cortes = {
  malla: THREE.Mesh
  /** Avanza la animación; devuelve [sacudida 0..1, destello rojo 0..1] para la cámara y el cielo. */
  actualizar: (camara: THREE.PerspectiveCamera, t: number, activo: boolean) => [number, number]
  /** Una ráfaga grande ya mismo (al abrirse el dominio). */
  rafagaYa: (camara: THREE.PerspectiveCamera, t: number) => void
  dispose: () => void
}

/** Lo que cae, para el sonido: el tipo y dónde (−1 izquierda … 1 derecha de la pantalla). */
export type AlCaer = (tipo: 'rafaga' | 'cruz', pan: number, fuerza: number) => void

/**
 * `ritmo` escala cuántos tajos caen (1 = la portada) y `brillo` su intensidad. Sin `zona`, todos nacen dentro
 * del encuadre de la cámara; con `zona`, todos nacen repartidos por esa zona del mundo, se mire desde donde se mire.
 */
export function crearCortes({
  ritmo = 1,
  brillo = 1,
  zona,
  estilo = 'carmesi',
  alCaer,
}: {
  ritmo?: number
  brillo?: number
  zona?: ZonaCortes
  alCaer?: AlCaer
  /** 'anime': línea negra con filo blanco (los tajos del anime); 'carmesi': cintas rojas aditivas. */
  estilo?: 'carmesi' | 'anime'
} = {}): Cortes {
  const anime = estilo === 'anime'
  // tira base: u (0..1) a lo largo, v (−1..1) a lo ancho
  const base = new THREE.PlaneGeometry(1, 2, SEGMENTOS, 1)
  base.translate(0.5, 0, 0)
  const geo = new THREE.InstancedBufferGeometry()
  geo.index = base.index
  geo.setAttribute('position', base.getAttribute('position'))
  const atributo = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(MAX * n), n).setUsage(THREE.DynamicDrawUsage)
  const aP0 = atributo(3), aC = atributo(3), aP1 = atributo(3), aT = atributo(4), aForma = atributo(4)
  geo.setAttribute('aP0', aP0)
  geo.setAttribute('aC', aC)
  geo.setAttribute('aP1', aP1)
  geo.setAttribute('aT', aT)
  geo.setAttribute('aForma', aForma)
  geo.instanceCount = MAX
  // todos empiezan "en el pasado" (invisibles)
  for (let i = 0; i < MAX; i++) aT.setXYZW(i, -100, TRAZO, VIDA, 0)

  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { uT: { value: 0 }, uBrillo: { value: brillo } },
    defines: anime ? { ANIME: 1 } : {},
    transparent: true,
    depthWrite: false,
    depthTest: true,
    // el negro no se puede sumar: el estilo anime mezcla premultiplicado (tapa y emite a la vez)
    blending: anime ? THREE.NormalBlending : THREE.AdditiveBlending,
    premultipliedAlpha: anime,
    side: THREE.DoubleSide,
  })
  const malla = new THREE.Mesh(geo, material)
  malla.frustumCulled = false
  malla.renderOrder = 10 // después del splat, que deja la profundidad escrita

  const vivos: Corte[] = Array.from({ length: MAX }, () => ({ inicio: -100, dist: 10, fuerza: 0 }))
  let siguiente = 0
  let proximaRafaga = 0
  let acumulado = 0
  let ultimo = 0

  const tmp = new THREE.Vector3(), mira = new THREE.Vector3(), dir = new THREE.Vector3()
  const centro = new THREE.Vector3(), eje = new THREE.Vector3(), curva = new THREE.Vector3()

  function lanzar(
    camara: THREE.PerspectiveCamera,
    t: number,
    opciones: { centro?: THREE.Vector3; eje?: THREE.Vector3; piso?: boolean } = {},
  ) {
    const i = siguiente
    siguiente = (siguiente + 1) % MAX
    camara.getWorldDirection(mira)
    let dist: number
    let delMundo = false
    if (opciones.centro) {
      centro.copy(opciones.centro)
      dist = centro.distanceTo(camara.position)
      delMundo = !!zona
    } else if (zona) {
      // un punto cualquiera de la escena (detrás, a los lados, arriba), fijo en el mundo y separado de los demás
      puntoDelMundo(centro, camara, zona)
      dist = centro.distanceTo(camara.position)
      delMundo = true
    } else {
      // un punto dentro del encuadre, entre 2.5 y 22 m de la cámara, con más tajos cerca (pasan encima de quien mira)
      dist = 2.5 + 19.5 * Math.random() ** 1.6
      tmp.set(azar(-0.9, 0.9), azar(-0.7, 0.8), 0.5).unproject(camara)
      dir.copy(tmp).sub(camara.position).normalize()
      centro.copy(camara.position).addScaledVector(dir, dist)
    }
    const piso = opciones.piso ?? Math.random() < 0.22
    if (piso) {
      centro.y = azar(0.06, 0.35) // rasante: raja el piso y las pilas de cráneos
      eje.set(azar(-1, 1), 0, azar(-1, 1)).normalize()
    } else if (opciones.eje) {
      eje.copy(opciones.eje)
    } else {
      // dirección al azar, pero nunca de frente a la cámara (se vería como un punto)
      eje.set(azar(-1, 1), azar(-0.8, 0.8), azar(-1, 1)).normalize()
      eje.addScaledVector(mira, -eje.dot(mira) * 0.85).normalize()
    }
    centro.y = Math.max(centro.y, 0.05)
    // cerca de la cámara el largo sigue a la distancia (se ven del mismo tamaño en pantalla);
    // los del mundo tienen tamaño real, para que los de lejos se vean lejos
    let largo = (piso ? azar(0.6, 1.2) : azar(0.7, 1.6)) * Math.max(dist, 5)
    if (delMundo) largo = Math.min(largo, piso ? azar(6, 14) : azar(9, 22))
    curva.crossVectors(eje, mira).normalize().multiplyScalar(azar(-0.12, 0.12) * largo)
    aP0.setXYZ(i, centro.x - eje.x * largo * 0.5, centro.y - eje.y * largo * 0.5, centro.z - eje.z * largo * 0.5)
    aP1.setXYZ(i, centro.x + eje.x * largo * 0.5, centro.y + eje.y * largo * 0.5, centro.z + eje.z * largo * 0.5)
    aC.setXYZ(i, centro.x + curva.x, centro.y + curva.y, centro.z + curva.z)
    const fuerza = azar(0.85, 1.4)
    aT.setXYZW(i, t, TRAZO * azar(0.7, 1.2), VIDA * azar(0.8, 1.2), 0)
    // el anime los quiere finos: una grieta de pocos píxeles
    aForma.setXYZW(i, largo * azar(0.0022, 0.0042) * fuerza * (anime ? 0.5 : 1), fuerza, Math.random(), 0)
    vivos[i] = { inicio: t, dist, fuerza }
    for (const a of [aP0, aC, aP1, aT, aForma]) a.needsUpdate = true
  }

  // tormenta, no muro: cada tajo nuevo busca un sitio lejos de la cámara y de los que acaban de caer
  const recientes = Array.from({ length: 48 }, () => new THREE.Vector3(1e6, 1e6, 1e6))
  let iReciente = 0
  const LEJOS_CAMARA = 8 // m: más cerca, un tajo de 10–20 m tapa media pantalla
  const SEPARACION = 4.5 // m entre tajos casi simultáneos

  function puntoDelMundo(destino: THREE.Vector3, camara: THREE.PerspectiveCamera, z: ZonaCortes) {
    const candidato = new THREE.Vector3()
    let mejor = -1
    for (let intento = 0; intento < 10; intento++) {
      const ang = Math.random() * Math.PI * 2
      const r = z.radio * Math.sqrt(Math.random())
      candidato.set(z.x + Math.cos(ang) * r, 0.4 + z.alto * Math.random() ** 1.4, z.z + Math.sin(ang) * r)
      if (candidato.distanceTo(camara.position) < LEJOS_CAMARA) continue
      let cerca = Infinity
      for (const p of recientes) cerca = Math.min(cerca, candidato.distanceTo(p))
      if (cerca > mejor) {
        mejor = cerca
        destino.copy(candidato)
      }
      if (cerca >= SEPARACION) break
    }
    if (mejor < 0) destino.copy(candidato) // la cámara está en medio de la zona: se acepta el último
    recientes[iReciente].copy(destino)
    iReciente = (iReciente + 1) % recientes.length
    return destino
  }

  /** `cuantos` multiplica los tajos de la ráfaga (1 = normal). */
  function rafaga(camara: THREE.PerspectiveCamera, t: number, cuantos = 1) {
    if (cuantos <= 1 && Math.random() < 0.3) {
      // cruz: dos tajos que se cortan en el mismo punto del espacio (frente a la cámara o en cualquier lado del modelo)
      camara.getWorldDirection(mira)
      const c = zona ? puntoDelMundo(new THREE.Vector3(), camara, zona) : camara.position.clone().addScaledVector(mira, azar(7, 16))
      c.y = Math.max(c.y, 1.2)
      const a = new THREE.Vector3().crossVectors(mira, new THREE.Vector3(0, 1, 0)).normalize()
      const arriba = new THREE.Vector3(0, 1, 0)
      lanzar(camara, t, { centro: c, eje: a.clone().addScaledVector(arriba, 0.75).normalize(), piso: false })
      lanzar(camara, t + azar(0.025, 0.05), { centro: c, eje: a.clone().addScaledVector(arriba, -0.75).normalize(), piso: false })
      // dónde cae en la pantalla, para el paneo del sonido (detrás de la cámara cuenta como centro)
      tmp.copy(c).project(camara)
      alCaer?.('cruz', tmp.z < 1 ? Math.max(-1, Math.min(1, tmp.x)) : 0, 1)
    } else {
      alCaer?.('rafaga', azar(-0.6, 0.6), cuantos)
    }
    // a más ritmo, más tajos por ráfaga, repartidos en ~0.5–1 s y por toda la escena: una tormenta que rueda
    const paso = 1 / Math.sqrt(Math.max(1, ritmo))
    let s = t
    for (let k = 0, n = Math.max(2, Math.round((14 + Math.random() * 14) * ritmo * cuantos)); k < n; k++) {
      lanzar(camara, s)
      s += azar(0.008, 0.028) * paso
    }
  }

  return {
    malla,
    actualizar(camara, t, activo) {
      const dt = Math.min(0.1, Math.max(0, t - ultimo))
      ultimo = t
      material.uniforms.uT.value = t
      if (activo) {
        // lluvia constante (~24 por segundo) y ráfagas de 14–27 tajos cada 0.3–0.7 s
        acumulado += dt * 24 * ritmo
        while (acumulado >= 1) {
          acumulado -= 1
          lanzar(camara, t + Math.random() * dt)
        }
        if (t >= proximaRafaga) {
          if (proximaRafaga > 0) rafaga(camara, t)
          proximaRafaga = t + azar(0.3, 0.7) / Math.sqrt(Math.max(ritmo, 0.1))
        }
      }
      let sacudida = 0, destello = 0
      for (const c of vivos) {
        const e = t - c.inicio
        if (e < 0 || e > VIDA * 1.2) continue
        const cerca = Math.min(1.5, 8 / Math.max(c.dist, 3))
        sacudida += c.fuerza * cerca * Math.exp(-e / 0.07)
        destello += c.fuerza * Math.exp(-e / 0.12)
      }
      // con tantos tajos el temblor y el destello se escalan para no quedarse fijos al máximo
      const escala = 1 / Math.max(1, ritmo ** 0.75)
      return [Math.min(1, sacudida * 0.16 * escala), Math.min(0.85, destello * 0.05 * escala)]
    },
    rafagaYa(camara, t) {
      ultimo = Math.max(ultimo, t)
      rafaga(camara, t, 1.8)
      proximaRafaga = t + 0.45 // la tormenta sigue enseguida
    },
    dispose() {
      geo.dispose()
      base.dispose()
      material.dispose()
    },
  }
}
