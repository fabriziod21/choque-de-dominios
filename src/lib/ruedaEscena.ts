import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

/*
  La rueda de Mahoraga en un lienzo chico, fijo arriba: la rueda dorada que Sukuna lleva sobre la cabeza en
  la primera escena (165 mil triángulos, sin reducir; ver Documents\DosContraUno\extraer_rueda.py).
  Cada "paso" es una adaptación: la rueda gira un octavo con un golpe seco (resorte que se pasa y vuelve),
  un destello y un salto mínimo. Con el octavo paso la adaptación se completa y queda encendida.
  Solo dibuja mientras algo se mueve.
*/

export type EscenaRueda = {
  ponerPaso: (paso: number, inmediato?: boolean) => void
  ajustar: () => void
  destruir: () => void
}

const PASOS = 8

/** `onBrillo` recibe 0..~2 en cada cuadro: el resplandor va por CSS (en un lienzo transparente, un sprite aditivo deja un recuadro oscuro). */
export async function crearRueda(canvas: HTMLCanvasElement, onBrillo?: (v: number) => void): Promise<EscenaRueda> {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' })
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.1

  const escena = new THREE.Scene()
  const camara = new THREE.PerspectiveCamera(30, 1, 0.1, 20)
  camara.position.set(0, 4.2, 0.5) // casi de frente: se lee como un círculo que gira como un reloj
  camara.lookAt(0, 0, 0)

  // reflejos de un estudio: sin entorno, el oro metálico se ve negro
  const pmrem = new THREE.PMREMGenerator(renderer)
  const entorno = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  pmrem.dispose()
  escena.environment = entorno
  escena.environmentIntensity = 0.85
  escena.add(new THREE.HemisphereLight(0xdfe6ff, 0x1c140e, 0.4))
  const clave = new THREE.DirectionalLight(0xffe2c0, 2.6)
  clave.position.set(2, 4, 2.5)
  const contra = new THREE.DirectionalLight(0x9fb8ff, 2.2)
  contra.position.set(-2.5, 1.2, -3)
  escena.add(clave, contra)

  const gltf = await new GLTFLoader().loadAsync('/modelos/rueda.glb')
  const grupo = new THREE.Group()
  grupo.add(gltf.scene)
  escena.add(grupo)

  const materiales: THREE.MeshStandardMaterial[] = []
  gltf.scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined
    if (m && 'emissive' in m) {
      m.emissive = new THREE.Color(1, 0.78, 0.5)
      m.emissiveIntensity = 0
      // más gruesa: cada vértice se empuja un poco hacia afuera por su normal (aro y rayos ~1.7× más anchos)
      m.onBeforeCompile = (s) => {
        s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normalize(objectNormal) * 0.024;')
      }
      materiales.push(m)
    }
  })

  let angulo = 0, vel = 0, objetivo = 0, pulso = 0, completo = false
  let raf = 0, antes = 0

  const ajustar = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(w, h, false)
    camara.aspect = w / h
    camara.updateProjectionMatrix()
    dibujar(performance.now() / 1000)
  }

  function dibujar(t: number) {
    grupo.rotation.y = angulo
    grupo.position.y = 0.06 * pulso
    grupo.scale.setScalar(1 + 0.07 * pulso)
    const encendida = completo ? 0.22 + 0.1 * Math.sin(t * 3) : 0
    for (const m of materiales) m.emissiveIntensity = pulso * 0.9 + encendida
    onBrillo?.(pulso + encendida * 2.5)
    renderer.render(escena, camara)
  }

  function tick(ahora: number) {
    const dt = Math.min(0.05, (ahora - antes) / 1000)
    antes = ahora
    // resorte poco amortiguado: el octavo de vuelta se pasa un poco y vuelve, como un engranaje que encaja
    const acc = (objetivo - angulo) * 170 - vel * 12
    vel += acc * dt
    angulo += vel * dt
    pulso *= Math.exp(-dt * 3.2)
    dibujar(ahora / 1000)
    const quieto = Math.abs(objetivo - angulo) < 1e-4 && Math.abs(vel) < 1e-4 && pulso < 0.003
    raf = quieto && !completo ? 0 : requestAnimationFrame(tick)
  }

  function arrancar() {
    if (raf) return
    antes = performance.now()
    raf = requestAnimationFrame(tick)
  }

  ajustar()

  return {
    ponerPaso(paso, inmediato = false) {
      // gira en sentido horario visto desde arriba
      objetivo = -Math.min(PASOS, Math.max(0, paso)) * (Math.PI / 4)
      completo = paso >= PASOS
      if (inmediato) {
        angulo = objetivo
        vel = 0
        dibujar(performance.now() / 1000)
        if (completo) arrancar()
        return
      }
      pulso = completo ? 1.6 : 1
      arrancar()
    },
    ajustar,
    destruir() {
      cancelAnimationFrame(raf)
      entorno.dispose()
      renderer.dispose()
      escena.traverse((o) => {
        const m = o as THREE.Mesh
        m.geometry?.dispose()
        const mat = m.material as THREE.Material | THREE.Material[] | undefined
        ;(Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose())
      })
    },
  }
}
