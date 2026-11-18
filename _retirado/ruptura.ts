import * as THREE from 'three'

/*
  La capa de ruptura: Gojo rompe el dominio de Sukuna.
  Al entrar al vacío, la última imagen del santuario queda congelada como un vidrio delante de la cámara del vacío,
  justo detrás de Gojo (3 m), y llena la pantalla exacta: no se nota el corte. Después se agrieta desde Gojo (las
  grietas se encienden con la luz azul del vacío que se cuela) y los pedazos salen volando hacia la cámara y hacia
  afuera, girando, hasta dejar ver el vacío.
  Los pedazos siguen un patrón de vidrio roto: anillos alrededor del impacto y grietas radiales en zigzag que se
  ramifican hacia afuera. Todo el movimiento va en el vertex shader (una sola malla, un solo draw).
*/

const DURACION = 2.6 // s

const VERT = /* glsl */ `
attribute vec3 aCentro;
attribute vec4 aDatos;     // orden (0 en el impacto … 1 lejos), azar, azar, borde (0 centro … 1 contorno)
attribute vec3 aEje;
uniform float uK, uEscala;
uniform vec2 uImpacto;
varying vec2 vUv;
varying float vBorde, vGrieta, vSuelto, vBrillo, vAlfa;
vec3 rotar(vec3 v, vec3 e, float a) { return v * cos(a) + cross(e, v) * sin(a) + e * dot(e, v) * (1.0 - cos(a)); }
void main() {
  float orden = aDatos.x;
  float inicio = 0.05 + orden * 0.5 + aDatos.y * 0.07;
  float t = clamp((uK - inicio) / 0.42, 0.0, 1.0);
  float e = t * t;
  vec3 radial = normalize(vec3(aCentro.xy - uImpacto, 0.0) + vec3(1e-4, 0.0, 0.0));
  vec3 vuelo = (radial * (0.5 + 1.6 * aDatos.z) + vec3(0.0, 0.0, 1.0) * (1.0 + 2.6 * (1.0 - orden) + 0.8 * aDatos.y)) * uEscala * e;
  float giro = e * (1.6 + 5.0 * aDatos.z);
  vec3 p = aCentro + rotar(position - aCentro, aEje, giro) * (1.0 - 0.35 * e) + vuelo;
  vec3 n = rotar(vec3(0.0, 0.0, 1.0), aEje, giro);
  vUv = uv;
  vBorde = aDatos.w;
  vGrieta = smoothstep(inicio - 0.16, inicio - 0.02, uK) * (1.0 - t);
  vSuelto = t;
  vBrillo = pow(max(dot(n, normalize(vec3(0.35, 0.55, 0.76))), 0.0), 28.0) * smoothstep(0.0, 0.15, t) * 1.4;
  vAlfa = 1.0 - smoothstep(0.55, 1.0, t);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`

const FRAG = /* glsl */ `
uniform sampler2D uImagen;
varying vec2 vUv;
varying float vBorde, vGrieta, vSuelto, vBrillo, vAlfa;
void main() {
  vec3 col = texture2D(uImagen, vUv).rgb;
  // el filo de cada pedazo: unos 2 px, con la luz del vacío colándose por la grieta
  float w = fwidth(vBorde);
  float filo = 1.0 - smoothstep(w * 0.7, w * 2.4, 1.0 - vBorde);
  col = mix(col, vec3(0.78, 0.9, 1.0) * 1.7, filo * vGrieta);
  col *= 1.0 - 0.4 * vSuelto;
  col += vec3(0.85, 0.92, 1.0) * vBrillo;
  gl_FragColor = vec4(col, vAlfa);
}`

export type Ruptura = {
  malla: THREE.Mesh
  /** true mientras quedan pedazos en el aire. */
  readonly activa: boolean
  /**
   * Arma el vidrio con la imagen capturada, a `distancia` m delante de la cámara (que ya está en la toma del vacío),
   * llenando su encuadre; el impacto es donde se ve `impacto` (Gojo). La rotura arranca en `t` (s).
   */
  romper: (camara: THREE.PerspectiveCamera, imagen: THREE.Texture, impacto: THREE.Vector3, distancia: number, t: number) => void
  actualizar: (t: number) => void
  ocultar: () => void
  dispose: () => void
}

export function crearRuptura(): Ruptura {
  const material = new THREE.ShaderMaterial({
    uniforms: { uK: { value: 0 }, uEscala: { value: 1 }, uImpacto: { value: new THREE.Vector2() }, uImagen: { value: null } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const malla = new THREE.Mesh(new THREE.BufferGeometry(), material)
  malla.matrixAutoUpdate = false
  malla.frustumCulled = false
  malla.renderOrder = 30 // encima de todo: es lo más cercano a la cámara
  malla.visible = false
  let t0 = 0
  let activa = false

  function romper(camara: THREE.PerspectiveCamera, imagen: THREE.Texture, impacto: THREE.Vector3, distancia: number, t: number) {
    camara.updateMatrixWorld()
    camara.updateProjectionMatrix()
    // el encuadre de la cámara a esa distancia (con el desplazamiento de vista del celular incluido), en su espacio
    const esquina = (x: number, y: number) => {
      const p = new THREE.Vector3(x, y, 0.5).applyMatrix4(camara.projectionMatrixInverse)
      return p.multiplyScalar(distancia / -p.z)
    }
    const a = esquina(-1, -1)
    const b = esquina(1, 1)
    const ancho = b.x - a.x
    const alto = b.y - a.y
    // un 15 % más grande por si la cámara se mueve un poco: fuera de la imagen se estira el borde
    const margen = 0.15 * Math.max(ancho, alto)
    const imp = impacto.clone().applyMatrix4(camara.matrixWorldInverse)
    const ix = (imp.x * distancia) / -imp.z
    const iy = (imp.y * distancia) / -imp.z
    const lejos = Math.max(...[[a.x - margen, a.y - margen], [b.x + margen, a.y - margen], [a.x - margen, b.y + margen], [b.x + margen, b.y + margen]].map(([x, y]) => Math.hypot(x - ix, y - iy)))

    malla.geometry.dispose()
    malla.geometry = vidrio(ix, iy, alto, lejos * 1.04, distancia, (x, y) => [(x - a.x) / ancho, (y - a.y) / alto])
    malla.matrix.copy(camara.matrixWorld)
    malla.matrixWorld.copy(camara.matrixWorld)
    malla.matrixWorldNeedsUpdate = true
    material.uniforms.uImagen.value = imagen
    material.uniforms.uImpacto.value.set(ix, iy)
    material.uniforms.uEscala.value = alto
    material.uniforms.uK.value = 0
    malla.visible = true
    t0 = t
    activa = true
  }

  function actualizar(t: number) {
    if (!activa) return
    const k = (t - t0) / DURACION
    material.uniforms.uK.value = k
    if (k > 1.05) ocultar()
  }

  function ocultar() {
    activa = false
    malla.visible = false
  }

  return {
    malla,
    get activa() {
      return activa
    },
    romper,
    actualizar,
    ocultar,
    dispose() {
      malla.geometry.dispose()
      material.dispose()
    },
  }
}

/** Azar repetible (el vidrio se rompe siempre igual). */
function azar(semilla: number) {
  let s = semilla >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let x = Math.imul(s ^ (s >>> 15), 1 | s)
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Patrón de vidrio roto alrededor de (ix, iy): anillos que se agrandan hacia afuera y grietas radiales en zigzag que
 * se ramifican. Cada pedazo es un polígono (abanico desde su centro) con sus datos de vuelo.
 */
function vidrio(ix: number, iy: number, alto: number, lejos: number, distancia: number, uvDe: (x: number, y: number) => [number, number]) {
  const rnd = azar(7)
  // anillos: el primero chico (el hueco por donde pasó Gojo), cada uno ~1.5 veces el anterior
  const radios: number[] = []
  for (let r = alto * 0.03; ; r *= 1.42 + rnd() * 0.16) {
    radios.push(r)
    if (r > lejos) break
  }
  // grietas radiales: cada una con su ángulo (las ramas nacen entre dos vecinas, más afuera) y en cada anillo un punto
  // con un temblor chico que no se acumula (las grietas nunca se cruzan); el punto lo comparten los dos pedazos vecinos
  type Grieta = { desde: number; angulo: number; puntos: [number, number][] }
  const grietas: Grieta[] = []
  const base = 10 + Math.floor(rnd() * 4)
  for (let i = 0; i < base; i++) grietas.push({ desde: 0, angulo: ((i + 0.2 + rnd() * 0.6) / base) * Math.PI * 2, puntos: [] })
  for (let j = 2; j < radios.length; j++) {
    const vivas = grietas.filter((g) => g.desde < j).sort((p, q) => p.angulo - q.angulo)
    if ((Math.PI * 2 * radios[j]) / vivas.length < alto * 0.16) continue
    for (let k = 0; k < vivas.length; k++) {
      if (rnd() < 0.55) continue
      const a0 = vivas[k].angulo
      let a1 = vivas[(k + 1) % vivas.length].angulo
      if (a1 <= a0) a1 += Math.PI * 2
      grietas.push({ desde: j, angulo: (a0 + (a1 - a0) * (0.35 + rnd() * 0.3)) % (Math.PI * 2), puntos: [] })
    }
  }
  for (const g of grietas) {
    for (let j = g.desde; j < radios.length; j++) {
      const temblor = Math.min(0.06, (0.012 * alto) / radios[j]) * (rnd() * 2 - 1)
      const r = radios[j] * (1 + (rnd() - 0.5) * 0.08)
      g.puntos[j] = [ix + Math.cos(g.angulo + temblor) * r, iy + Math.sin(g.angulo + temblor) * r]
    }
  }

  const pos: number[] = []
  const uv: number[] = []
  const centro: number[] = []
  const datos: number[] = []
  const eje: number[] = []

  function pedazo(contorno: [number, number][]) {
    let cx = 0
    let cy = 0
    for (const [x, y] of contorno) {
      cx += x
      cy += y
    }
    cx /= contorno.length
    cy /= contorno.length
    const orden = Math.min(1, Math.hypot(cx - ix, cy - iy) / lejos)
    const r1 = rnd()
    const r2 = rnd()
    const e = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize()
    const z = -distancia
    const vertice = (x: number, y: number, borde: number) => {
      pos.push(x, y, z)
      uv.push(...uvDe(x, y))
      centro.push(cx, cy, z)
      datos.push(orden, r1, r2, borde)
      eje.push(e.x, e.y, e.z)
    }
    for (let i = 0; i < contorno.length; i++) {
      const [x0, y0] = contorno[i]
      const [x1, y1] = contorno[(i + 1) % contorno.length]
      vertice(cx, cy, 0)
      vertice(x0, y0, 1)
      vertice(x1, y1, 1)
    }
  }

  // el centro: triángulos del impacto al primer anillo
  const primeras = grietas.filter((g) => g.desde === 0).sort((p, q) => p.angulo - q.angulo)
  for (let k = 0; k < primeras.length; k++) pedazo([[ix, iy], primeras[k].puntos[0], primeras[(k + 1) % primeras.length].puntos[0]])
  // cada anillo: entre dos grietas vecinas, por dentro sus puntos en el anillo j y por fuera los del anillo j+1, con
  // las ramas que nacen ahí en el medio (así los bordes de los pedazos coinciden sin huecos)
  const vuelta = (a: number, desde: number) => {
    while (a <= desde) a += Math.PI * 2
    return a
  }
  for (let j = 0; j < radios.length - 1; j++) {
    const vivas = grietas.filter((g) => g.desde <= j).sort((p, q) => p.angulo - q.angulo)
    const nuevas = grietas.filter((g) => g.desde === j + 1)
    for (let k = 0; k < vivas.length; k++) {
      const g0 = vivas[k]
      const g1 = vivas[(k + 1) % vivas.length]
      const fin = vivas.length === 1 ? g0.angulo + Math.PI * 2 : vuelta(g1.angulo, g0.angulo)
      const ramas = nuevas.filter((g) => vuelta(g.angulo, g0.angulo) < fin).sort((p, q) => vuelta(p.angulo, g0.angulo) - vuelta(q.angulo, g0.angulo))
      pedazo([g0.puntos[j], g0.puntos[j + 1], ...ramas.map((g) => g.puntos[j + 1]), g1.puntos[j + 1], g1.puntos[j]])
    }
  }

  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('aCentro', new THREE.Float32BufferAttribute(centro, 3))
  g.setAttribute('aDatos', new THREE.Float32BufferAttribute(datos, 4))
  g.setAttribute('aEje', new THREE.Float32BufferAttribute(eje, 3))
  return g
}
