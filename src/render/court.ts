import * as T from 'three'
import { Random } from '../core/math'
import { pillars } from '../world/layout'
import { block, solid } from './model'
export class Court {
  columns: T.Group[] = []
  constructor(scene: T.Object3D) {
    const rng = new Random(817),
      box = new T.BoxGeometry(),
      dummy = new T.Object3D(),
      color = new T.Color()
    const masonry: {
      x: number
      y: number
      z: number
      w: number
      h: number
      d: number
      r: number
      c: number
    }[] = []
    function brick(
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      r: number,
      c: number,
    ) {
      masonry.push({ x, y, z, w, h, d, r, c })
    }
    const stone = [0x656c68, 0x6b726e, 0x737874, 0x606964, 0x767972]
    const pick = () => stone[Math.floor(rng.next() * stone.length)]
    const pavement = [0x86867a, 0x818176, 0x8a897c, 0x89897d, 0x828479, 0x88887c]
    const floor = solid(new T.CylinderGeometry(47, 47, 0.3, 96), 0x64675f)
    floor.position.y = -0.24
    floor.receiveShadow = true
    scene.add(floor)
    for (let row = -22; row <= 22; row++)
      for (let col = -12; col <= 12; col++) {
        const x = (col + (row % 2) * 0.5) * 4,
          z = row * 2
        if (Math.hypot(x, z) < 45.5)
          brick(x, -0.067, z, 3.985, 0.12, 1.987, 0, pavement[Math.floor(rng.next() * 6)])
      }
    for (let i = 0; i < 80; i++) {
      if (i === 0 || i === 1 || i === 79) continue
      const a = (i * Math.PI) / 40,
        x = Math.sin(a) * 45,
        z = Math.cos(a) * 45
      const h = 5 + (i % 9 === 0 ? 1.3 : 0)
      brick(x, h / 2, z, 3.61, h, 2, a, pick())
      brick(x, h + 0.15, z, 3.57, 0.32, 2.28, a, 0x535d59)
      brick(x, h + 0.68, z, 1.6, 1.12, 1.8, a, pick())
      for (let course = 0; course < 4; course++) {
        const rad = 43.95,
          shift = ((course % 2) - 0.5) * 0.46
        for (const dx of [-0.85, 0.85])
          brick(
            Math.sin(a) * rad + Math.cos(a) * (dx + shift),
            0.48 + course * 1.07,
            Math.cos(a) * rad - Math.sin(a) * (dx + shift),
            1.65,
            0.99,
            0.26,
            a,
            pick(),
          )
      }
      if (i % 5 === 0) brick(x * 0.967, 2.1, z * 0.967, 0.86, 4.4, 1.4, a, pick())
    }
    // A breached gatehouse rises above the curtain wall.
    for (const x of [-9, 9]) {
      brick(x, 4.6, 40, 6.4, 9.2, 6, 0, 0x59635f)
      brick(x, 9.3, 40, 7, 0.5, 6.6, 0, pick())
      for (const s of [-2.2, 0, 2.2]) brick(x + s, 10.1, 37.7, 1.4, 1.4, 1.2, 0, pick())
      brick(x, 6.1, 36.88, 1.6, 5.3, 0.13, 0, 0x7e4032)
      brick(x, 8.85, 36.75, 2.2, 0.2, 0.25, 0, 0x463e35)
    }
    brick(0, 7.3, 40, 14, 1.2, 4, 0, pick())
    for (const side of [-1, 1])
      for (let i = 0; i < 5; i++) {
        brick(side * (5.05 + i * 0.24), 0.6 + i * 1.18, 37.35, 1.25, 1.12, 1.55, side * 0.025, pick())
        brick(side * (1.12 + i * 0.78), 2.8 + (i % 2) * 0.18, 40, 0.63, 5.4, 0.33, side * 0.08, 0x4f4d40)
      }
    for (let i = 0; i < 64; i++) {
      const a = (i * Math.PI) / 32,
        r = 9.2
      brick(Math.sin(a) * r, 0.002, Math.cos(a) * r, 0.82, 0.016, 0.075, a, 0x6b6e62)
    }
    for (let i = 0; i < 68; i++) {
      const a = rng.next() * 6.28,
        r = 30 + rng.next() * 13
      brick(
        Math.sin(a) * r,
        0.2,
        Math.cos(a) * r,
        0.5 + rng.next(),
        0.4 + rng.next() * 0.5,
        0.6 + rng.next(),
        a,
        pick(),
      )
    }
    const batch = new T.InstancedMesh(
      box,
      new T.MeshStandardMaterial({ roughness: 1, flatShading: true }),
      masonry.length,
    )
    masonry.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z)
      dummy.rotation.y = b.r
      dummy.scale.set(b.w, b.h, b.d)
      dummy.updateMatrix()
      batch.setMatrixAt(i, dummy.matrix)
      batch.setColorAt(i, color.setHex(b.c))
    })
    batch.receiveShadow = true
    scene.add(batch)
    // One merged instance batch per stone course, with per-pillar visibility.
    for (const p of pillars) {
      const g = new T.Group()
      g.position.set(p.x, 0, p.z)
      g.rotation.y = rng.next() * 0.3
      const base = block(2.15, 0.4, 2.15, 0x636b65)
      base.position.y = 0.2
      g.add(base)
      const shaft = solid(new T.CylinderGeometry(0.76, 0.95, 4.6, 8), 0x90948a)
      shaft.position.y = 2.62
      g.add(shaft)
      for (const y of [0.56, 4.75, 5.1]) {
        const band = block(1.92, 0.28, 1.92, 0x636c65)
        band.position.y = y
        g.add(band)
      }
      scene.add(g)
      this.columns.push(g)
    }
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12,
        r = 80 + rng.next() * 30
      const h = 10 + rng.next() * 22,
        peak = solid(new T.ConeGeometry(20 + rng.next() * 18, h, 5), 0x646f6c)
      peak.position.set(Math.sin(a) * r, h * 0.28, Math.cos(a) * r)
      scene.add(peak)
    }
  }
}
