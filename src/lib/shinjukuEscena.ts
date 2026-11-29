import * as THREE from 'three'
import { dyno, SparkRenderer, SplatMesh } from '@sparkjsdev/spark'
import { DPR_MAX, nivelCalidad, segun } from '@/lib/calidad'

/*
  Shinjuku en ruinas: la escena de Blender (Documents\GojoVsSukuna\shinjuku: la ciudad de Tripo alrededor del choque)
  como splat. 604 vistas de EEVEE con el cielo negro, entrenado en Kaggle y retocado con máscaras para que las
  fachadas oscuras queden opacas; exportar_web.py lo comprime. Está en coordenadas de Blender (Z arriba,
  1 m ≈ 0.43 unidades): (x, y, z) → three.js (x, z, −y). La versión anterior, la ciudad hecha en three.js alrededor
  del splat del choque, está en _retirado/shinjukuEscena_ciudad3js.ts.

  Lo que no está en el splat se pone aquí, por capas (Spark no escribe profundidad, así que el orden es el que tapa):
    1. el cielo del atardecer, con el sol entre las torres del Tochō al fondo de la avenida y humo que se arrastra;
    2. las columnas de humo de los incendios, detrás de la ciudad (los edificios del splat las tapan);
    3. el splat, con bruma cálida hacia lo lejos (calculada una vez, sobre cada gaussiana);
    4. brasas y ceniza alrededor de la cámara, delante de todo.
  Con el scroll la cámara se aleja de los puños hacia atrás y arriba por la avenida: el mismo recorrido con el que se
  renderizó el dataset, así nunca sale de lo que el splat conoce. Arrastrar gira la mirada; el puntero la mece.
*/

export const SPLAT_SHINJUKU = {
  sh1: { url: '/splat/shinjuku_sh1.compressed.ply', bytes: 28_377_372 },
  sh0: { url: '/splat/shinjuku_sh0.compressed.ply', bytes: 18_275_249 },
}

export type EstadoShinjuku = {
  /** 0 = los puños, 1 = la vista alta de la ciudad */
  a: number
  puntero: { x: number; y: number }
  /** giro de la mirada al arrastrar (radianes): x = horizontal, y = vertical */
  giro?: { x: number; y: number }
  /** segundos, para lo que se mueve solo (humo, brasas, nubes) */
  t?: number
}

export type EscenaShinjuku = {
  actualizar: (e: EstadoShinjuku) => void
  ajustar: () => void
  destruir: () => void
}

const RAD = Math.PI / 180
/** Ángulo horizontal del lente de 22 mm del dataset (sensor de 36 mm). */
const FOV_HORIZONTAL = 2 * Math.atan(18 / 22) / RAD

// ---- la avenida de armar_shinjuku.py (en Blender) y el paso a three.js
const deBlender = (v: THREE.Vector3) => new THREE.Vector3(v.x, v.z, -v.y)
const C0 = new THREE.Vector3(0.2, 0, 0)
const D = new THREE.Vector3(-0.31, 0.95, 0).normalize()
const P = new THREE.Vector3(D.y, -D.x, 0)
const enCalle = (s: number, l: number, z: number) => C0.clone().addScaledVector(D, s).addScaledVector(P, l).setZ(z)
const calle = (s: number, l: number, z: number) => deBlender(enCalle(s, l, z))
const CHOQUE_B = new THREE.Vector3(0.22, -0.06, 0.62)
const CHOQUE = deBlender(CHOQUE_B)

// el recorrido del dataset (dataset_shinjuku.py, ESTACIONES): de los puños hacia atrás y arriba. Termina a mitad del
// tramo entre (−24, 6) y (−40, 15): más atrás y más alto (hasta (−60, 30)) se ven los costados de la ciudad, que el
// dataset casi no cubrió, y salen manchas grandes y borrosas
const P1 = CHOQUE_B.clone().addScaledVector(D, -1.5).addScaledVector(P, 0.3).setZ(0.13)
const CAMINO = new THREE.CatmullRomCurve3(
  [deBlender(P1), calle(-4.6, 0.55, 0.26), calle(-12, 1.0, 1.6), calle(-24, 0, 6), calle(-32, 0, 10.5)],
  false,
  'centripetal',
)
const MIRADA = new THREE.CatmullRomCurve3(
  [CHOQUE.clone().add(new THREE.Vector3(0, 0.15, 0)), calle(4, -0.3, 1.9), calle(8, 0, 3.5), calle(20, 0, 7), calle(27.5, 0, 7.5)],
  false,
  'centripetal',
)

// el sol se pone al fondo de la avenida, entre las dos torres del Tochō (8.5° sobre el horizonte, como en Blender)
const FRENTE = deBlender(D).normalize()
const SOL = FRENTE.clone().multiplyScalar(Math.cos(8.5 * RAD)).add(new THREE.Vector3(0, Math.sin(8.5 * RAD), 0)).normalize()

// columnas de humo de armar_shinjuku.py: (s, l, ancho, alto)
const HUMOS: [number, number, number, number][] = [
  [38, 19, 10, 70],
  [96, -24, 15, 110],
  [152, 27, 13, 90],
  [72, 5, 11, 64],
]

const RUIDO = /* glsl */ `
  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float ruido(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { s += a * ruido(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; }
    return s;
  }
`

function crearCielo() {
  const material = new THREE.ShaderMaterial({
    uniforms: { uSol: { value: SOL }, uT: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSol;
      uniform float uT;
      varying vec3 vDir;
      ${RUIDO}
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        float s = max(dot(d, uSol), 0.0);
        // degradado del atardecer: horizonte encendido, cénit casi noche
        vec3 c = mix(vec3(0.86, 0.44, 0.22), vec3(0.47, 0.22, 0.16), smoothstep(0.0, 0.09, h));
        c = mix(c, vec3(0.19, 0.10, 0.13), smoothstep(0.07, 0.32, h));
        c = mix(c, vec3(0.045, 0.04, 0.07), smoothstep(0.28, 0.9, h));
        c = mix(c, vec3(0.10, 0.06, 0.05), smoothstep(0.0, -0.3, h));
        // el lado del sol, su halo y el disco
        c += vec3(1.0, 0.52, 0.22) * pow(s, 5.0) * 0.5 * (1.0 - smoothstep(0.0, 0.55, h));
        c += vec3(1.0, 0.68, 0.38) * pow(s, 60.0) * 0.7;
        c += vec3(1.0, 0.88, 0.66) * smoothstep(0.9991, 0.9996, s) * 1.3;
        // humo que se arrastra por el cielo (más denso cerca del horizonte, encendido del lado del sol)
        vec2 uv = d.xz / (h + 0.22);
        float n = fbm(vec3(uv * 1.3 + vec2(uT * 0.006, uT * 0.003), uT * 0.012));
        float humo = smoothstep(0.42, 0.82, n) * smoothstep(-0.02, 0.1, h) * (1.0 - smoothstep(0.45, 0.95, h));
        vec3 colHumo = mix(vec3(0.09, 0.065, 0.065), vec3(0.62, 0.3, 0.15), pow(s, 4.0) * (1.0 - smoothstep(0.0, 0.4, h)));
        c = mix(c, colHumo, humo * 0.8);
        c += (hash3(vec3(gl_FragCoord.xy, uT)) - 0.5) / 255.0; // sin bandas en el degradado
        gl_FragColor = vec4(c, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
  })
  const malla = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 24), material)
  malla.renderOrder = -100
  malla.frustumCulled = false
  return malla
}

function crearHumos() {
  const geometria = new THREE.PlaneGeometry(1, 1)
  geometria.translate(0, 0.5, 0) // la base en el piso
  const grupo = new THREE.Group()
  const columnas = HUMOS.map(([s, l, ancho, alto], i) => {
    const material = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uSemilla: { value: i * 7.31 }, uContraluz: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform float uT, uSemilla, uContraluz;
        varying vec2 vUv;
        ${RUIDO}
        void main() {
          float y = vUv.y;
          float t = uT * 0.05;
          // la columna sube, se abre con la altura y el viento la inclina
          float x = vUv.x - 0.5 - 0.16 * y * y;
          float ancho = mix(0.1, 0.46, pow(y, 0.65));
          vec3 q = vec3(vUv.x * 2.5, y * 3.2 - t * 1.6, uSemilla + t * 0.25);
          float n = fbm(q + vec3(fbm(q * 0.7 + 4.0) - 0.5, 0.0, 0.0) * 1.2);
          float forma = 1.0 - smoothstep(0.5, 1.0, abs(x) / ancho + (n - 0.5) * 0.7);
          float a = forma * smoothstep(0.0, 0.1, y) * (1.0 - smoothstep(0.7, 1.0, y)) * smoothstep(0.3, 0.7, n + 0.2 * (1.0 - y));
          vec3 col = mix(vec3(0.06, 0.05, 0.05), vec3(0.2, 0.15, 0.13), n);
          // a contraluz los bordes se encienden con el sol
          col += vec3(0.85, 0.42, 0.18) * smoothstep(0.35, 1.0, abs(x) / ancho) * uContraluz * 0.45;
          gl_FragColor = vec4(col, a * 0.85);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    })
    const m = new THREE.Mesh(geometria, material)
    m.position.copy(calle(s, l, 0))
    m.scale.set(ancho * 1.7, alto * 1.25, 1)
    m.renderOrder = -50
    m.frustumCulled = false
    grupo.add(m)
    return { malla: m, material }
  })
  return { grupo, columnas, geometria }
}

/** Brasas y ceniza en una caja que viaja con la cámara (y se repite al salir), delante de todo. */
function crearBrasas(cantidad: number) {
  const pos = new Float32Array(cantidad * 3)
  const datos = new Float32Array(cantidad * 2)
  for (let i = 0; i < cantidad; i++) {
    pos.set([Math.random(), Math.random(), Math.random()], i * 3)
    datos.set([Math.random(), Math.random() < 0.3 ? 1 : 0], i * 2) // fase, brasa (1) o ceniza (0)
  }
  const geometria = new THREE.BufferGeometry()
  geometria.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geometria.setAttribute('datos', new THREE.BufferAttribute(datos, 2))
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uT: { value: 0 },
      uCentro: { value: new THREE.Vector3() },
      uCaja: { value: 4 },
      uAltoPx: { value: 800 },
    },
    vertexShader: /* glsl */ `
      uniform float uT, uCaja, uAltoPx;
      uniform vec3 uCentro;
      attribute vec2 datos;
      varying float vBrasa, vBrillo;
      void main() {
        float fase = datos.x;
        vBrasa = datos.y;
        // las brasas suben, la ceniza cae despacio; las dos se mecen con el aire
        vec3 v = vec3(0.012 * sin(uT * 0.4 + fase * 40.0), mix(-0.012, 0.03, vBrasa), 0.008);
        vec3 p = position + v * uT + vec3(0.03 * sin(uT * 0.9 + fase * 20.0), 0.0, 0.03 * cos(uT * 0.7 + fase * 13.0));
        p = fract(p - uCentro / uCaja) - 0.5; // la caja sigue a la cámara
        vec3 mundo = uCentro + p * uCaja;
        vec4 mv = modelViewMatrix * vec4(mundo, 1.0);
        // se apagan en los bordes de la caja para que no aparezcan de golpe
        vBrillo = (1.0 - smoothstep(0.32, 0.5, length(p))) * mix(0.55, 0.5 + 0.5 * sin(uT * 3.0 + fase * 50.0), vBrasa);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = mix(0.012, 0.008, vBrasa) * uCaja * uAltoPx / max(-mv.z, 0.05);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vBrasa, vBrillo;
      void main() {
        float r = length(gl_PointCoord - 0.5);
        float a = (1.0 - smoothstep(0.15, 0.5, r)) * vBrillo;
        vec3 col = mix(vec3(0.42, 0.38, 0.36), vec3(1.0, 0.5, 0.16), vBrasa);
        gl_FragColor = vec4(col, a * mix(0.35, 0.9, vBrasa));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.NormalBlending,
  })
  const puntos = new THREE.Points(geometria, material)
  puntos.renderOrder = 20
  puntos.frustumCulled = false
  return { puntos, material, geometria }
}

export async function crearEscenaShinjuku(canvas: HTMLCanvasElement, onProgreso?: (fraccion: number) => void): Promise<EscenaShinjuku> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
  renderer.setClearColor(0x000000, 1)

  const escena = new THREE.Scene()
  const camara = new THREE.PerspectiveCamera(50, 1, 0.02, 3000)
  const spark = new SparkRenderer({ renderer })
  escena.add(spark)

  const cielo = crearCielo()
  escena.add(cielo)
  const humos = crearHumos()
  escena.add(humos.grupo)
  const brasas = crearBrasas(segun({ alta: 420, media: 260, baja: 140 }))
  escena.add(brasas.puntos)

  // ---- el splat (con armónicos de primer orden solo en equipos con tarjeta dedicada)
  const archivo = nivelCalidad() === 'alta' ? SPLAT_SHINJUKU.sh1 : SPLAT_SHINJUKU.sh0
  const malla = new SplatMesh({
    url: archivo.url,
    onProgress: (e: ProgressEvent) => {
      const total = e.lengthComputable && e.total > 0 ? e.total : archivo.bytes
      onProgreso?.(Math.min(0.99, e.loaded / total))
    },
  })
  malla.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2) // Blender (Z arriba) → three.js (Y arriba)
  // Fijo, se calcula una sola vez sobre cada gaussiana:
  //  - los personajes traen la luz de estudio de la escena original (frontal, blanca azulada, y un charco blanco en el
  //    piso) y la ciudad está a contraluz con el atardecer: se baja esa luz y se pasa a un tono cálido, respetando los
  //    acentos de color (el contraluz rojo de Sukuna, el brillo azul del puño de Gojo), y se apaga el charco del piso;
  //  - bruma cálida hacia el fondo de la avenida.
  // Probado y descartado: desvanecer las gaussianas grandes de los costados (dejaba ver cielo con estrías) y una bruma
  // más fuerte (todo quedaba naranja).
  const frente3 = deBlender(D).normalize(), lado3 = deBlender(P).normalize()
  const v2 = (x: number, y: number) => `vec2(${x.toFixed(4)}, ${y.toFixed(4)})`
  malla.worldModifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
    const bruma = new dyno.Dyno({
      inTypes: { gsplat: dyno.Gsplat },
      outTypes: { gsplat: dyno.Gsplat },
      statements: ({ inputs, outputs }) => {
        const g = inputs.gsplat
        const o = outputs.gsplat
        return [
          `${o} = ${g};`,
          `vec3 c = ${g}.center;`,
          `vec3 rgb = ${g}.rgba.rgb;`,
          // posición respecto del choque: a lo largo de la avenida y de lado (los dos ocupan ~1.9 × 1.2 unidades)
          `vec2 q = c.xz - ${v2(CHOQUE.x, CHOQUE.z)};`,
          `float r = length(vec2(dot(q, ${v2(frente3.x, frente3.z)}) / 0.95, dot(q, ${v2(lado3.x, lado3.z)}) / 0.6));`,
          `float wP = (1.0 - smoothstep(0.85, 1.05, r)) * smoothstep(0.012, 0.03, c.y) * (1.0 - smoothstep(0.98, 1.12, c.y));`,
          `float mx = max(rgb.r, max(rgb.g, rgb.b));`,
          `float sat = (mx - min(rgb.r, min(rgb.g, rgb.b))) / max(mx, 1e-3);`,
          `float acento = smoothstep(0.38, 0.68, sat);`,
          // (pasarlos a gris cálido los dejaba apagados: se conserva su color y solo se baja y entibia la luz)
          `vec3 calido = pow(max(rgb, vec3(0.0)), vec3(1.12)) * vec3(0.97, 0.84, 0.72) * 0.86;`,
          `rgb = mix(rgb, mix(calido, rgb * 0.95, acento), wP);`,
          // el charco de luz blanca del piso alrededor de los dos
          `float rP = length(q);`,
          `float piso = (1.0 - smoothstep(0.02, 0.05, c.y)) * (1.0 - smoothstep(0.6, 2.8, rP));`,
          `rgb *= mix(vec3(1.0), vec3(0.62, 0.56, 0.5), piso);`,
          // bruma
          `float lejos = length(q);`,
          `float f = smoothstep(28.0, 250.0, lejos) * 0.6 + smoothstep(60.0, 220.0, c.y) * 0.15;`,
          `${o}.rgba.rgb = mix(rgb, vec3(0.43, 0.25, 0.18), clamp(f, 0.0, 0.75));`,
        ]
      },
    })
    return { gsplat: bruma.apply({ gsplat }).gsplat }
  })
  escena.add(malla)
  await malla.initialized
  onProgreso?.(1)

  const ajustar = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    const nivel = nivelCalidad()
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX[nivel], Math.sqrt((nivel === 'baja' ? 1.0e6 : 2.2e6) / (w * h)))
    renderer.setPixelRatio(dpr)
    renderer.setSize(w, h, false)
    camara.aspect = w / h
    // el mismo ancho de cuadro que el lente del dataset; en vertical, sin pasarse de un gran angular razonable
    const v = (2 * Math.atan(Math.tan((FOV_HORIZONTAL / 2) * RAD) / camara.aspect)) / RAD
    camara.fov = Math.min(Math.max(v, 34), 86)
    camara.updateProjectionMatrix()
    brasas.material.uniforms.uAltoPx.value = h * dpr / (2 * Math.tan((camara.fov / 2) * RAD))
  }
  ajustar()

  const pos = new THREE.Vector3(), mira = new THREE.Vector3(), frente = new THREE.Vector3(), derecha = new THREE.Vector3()
  const ARRIBA = new THREE.Vector3(0, 1, 0)
  const relojInicio = performance.now()

  function actualizar(e: EstadoShinjuku) {
    // en desarrollo, window.__shinjukuA = 0..1 fija el punto del recorrido (para revisarlo sin hacer scroll)
    const fijado = import.meta.env.DEV ? (window as unknown as { __shinjukuA?: number }).__shinjukuA : undefined
    const a = THREE.MathUtils.clamp(fijado ?? e.a, 0, 1)
    const t = e.t ?? (performance.now() - relojInicio) / 1000
    CAMINO.getPoint(a, pos)
    MIRADA.getPoint(a, mira)
    camara.position.copy(pos)

    // la mirada: el recorrido + arrastrar + el puntero (giro horizontal sobre la vertical, luego hacia arriba/abajo)
    frente.subVectors(mira, pos).normalize()
    const giroX = (e.giro?.x ?? 0) - e.puntero.x * 2.5 * RAD
    const giroY = (e.giro?.y ?? 0) + e.puntero.y * 1.5 * RAD
    frente.applyAxisAngle(ARRIBA, giroX)
    derecha.crossVectors(frente, ARRIBA).normalize()
    frente.applyAxisAngle(derecha, giroY)
    camara.lookAt(mira.copy(pos).add(frente))
    camara.updateMatrixWorld()

    cielo.position.copy(pos)
    cielo.material.uniforms.uT.value = t
    for (const c of humos.columnas) {
      c.malla.rotation.y = Math.atan2(pos.x - c.malla.position.x, pos.z - c.malla.position.z) // siempre de frente
      c.material.uniforms.uT.value = t
      frente.subVectors(c.malla.position, pos).setY(0).normalize()
      c.material.uniforms.uContraluz.value = Math.max(0, frente.dot(FRENTE))
    }
    // la caja de brasas crece al alejarse (de ~5 m junto a los puños a ~30 m al final)
    const u = brasas.material.uniforms
    u.uT.value = t
    u.uCaja.value = THREE.MathUtils.lerp(2.2, 14, a * a)
    u.uCentro.value.copy(pos).addScaledVector(camara.getWorldDirection(frente), u.uCaja.value * 0.45)

    renderer.render(escena, camara)
  }

  if (import.meta.env.DEV) Object.assign(window, { __shinjuku: { camara, escena, renderer, malla } })

  return {
    actualizar,
    ajustar,
    destruir: () => {
      escena.remove(malla)
      malla.dispose()
      cielo.geometry.dispose()
      cielo.material.dispose()
      humos.geometria.dispose()
      humos.columnas.forEach((c) => c.material.dispose())
      brasas.geometria.dispose()
      brasas.material.dispose()
      spark.dispose()
      renderer.dispose()
    },
  }
}
