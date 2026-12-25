import React, { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { Plan } from '../types'
import { ROOM_COLORS } from './Blueprint'

const FINISHES = [
  { name: 'Warm White', color: '#F3EDE2' }, { name: 'Terracotta', color: '#C47B5A' },
  { name: 'Sage', color: '#A8B8A0' }, { name: 'Slate Grey', color: '#8A97A5' },
  { name: 'Sandstone', color: '#D9C29A' }, { name: 'Charcoal', color: '#3C4650' },
]

export default function ThreeD({ plan }: { plan: Plan }) {
  const mount = useRef<HTMLDivElement>(null)
  const [floorMode, setFloorMode] = useState<'all' | number>('all')
  const [wallH, setWallH] = useState(10.5)
  const [finish, setFinish] = useState(FINISHES[0].color)
  const [daylight, setDaylight] = useState(65)
  const stateRef = useRef({ floorMode, wallH, finish, daylight })
  stateRef.current = { floorMode, wallH, finish, daylight }

  useEffect(() => {
    const el = mount.current
    if (!el) return
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#DCE9F2')
    scene.fog = new THREE.Fog('#DCE9F2', 160, 340)
    const camera = new THREE.PerspectiveCamera(45, el.clientWidth / Math.max(1, el.clientHeight), 0.1, 600)
    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setSize(el.clientWidth, el.clientHeight)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    el.appendChild(renderer.domElement)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.maxPolarAngle = Math.PI / 2.05
    const sun = new THREE.DirectionalLight(0xfff2dd, 2.6)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.camera.left = -90; sun.shadow.camera.right = 90
    sun.shadow.camera.top = 90; sun.shadow.camera.bottom = -90
    scene.add(sun)
    scene.add(new THREE.HemisphereLight(0xeaf4ff, 0x8a7a5f, 0.9))

    let rootGroup: THREE.Group | null = null
    const build = () => {
      const { floorMode, wallH, finish, daylight } = stateRef.current
      if (rootGroup) {
        scene.remove(rootGroup)
        rootGroup.traverse((o: any) => { o.geometry?.dispose?.(); o.material?.dispose?.() })
      }
      const g = new THREE.Group()
      rootGroup = g
      const W = plan.floors[0]?.width_ft || 36
      const L = plan.floors[0]?.length_ft || 52
      const ground = new THREE.Mesh(new THREE.BoxGeometry(W + 34, 0.6, L + 34), new THREE.MeshStandardMaterial({ color: '#B7C9A8' }))
      ground.position.set(W / 2, -0.3, L / 2); ground.receiveShadow = true; g.add(ground)
      const driveway = new THREE.Mesh(new THREE.BoxGeometry(11, 0.15, 20), new THREE.MeshStandardMaterial({ color: '#9AA3AB' }))
      driveway.position.set(W / 2, 0.08, L + 7); g.add(driveway)
      const treeSpots: [number, number][] = [[-8, -6], [W + 8, -4], [-7, L + 4], [W + 9, L + 6]]
      treeSpots.forEach(([x, z]) => {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 4), new THREE.MeshStandardMaterial({ color: '#6B4A2F' }))
        trunk.position.set(x, 2, z); trunk.castShadow = true; g.add(trunk)
        const crown = new THREE.Mesh(new THREE.SphereGeometry(3.1, 18, 14), new THREE.MeshStandardMaterial({ color: '#5E8F5A' }))
        crown.position.set(x, 6.4, z); crown.castShadow = true; g.add(crown)
      })
      const wallMat = new THREE.MeshStandardMaterial({ color: finish, roughness: 0.85 })
      const slabMat = new THREE.MeshStandardMaterial({ color: '#E8E1D3', roughness: 0.9 })
      const glassMat = new THREE.MeshStandardMaterial({ color: '#7FC4E8', roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.82 })
      const doorMat = new THREE.MeshStandardMaterial({ color: '#6B4226', roughness: 0.7 })
      const floorsToShow = floorMode === 'all'
        ? plan.floors.map((f, i) => ({ f, i }))
        : [{ f: plan.floors[floorMode as number], i: floorMode as number }].filter(x => x.f)
      floorsToShow.forEach(({ f, i }) => {
        const baseY = i * (wallH + 0.7)
        const slab = new THREE.Mesh(new THREE.BoxGeometry(f.width_ft + 1.2, 0.7, f.length_ft + 1.2), slabMat)
        slab.position.set(f.width_ft / 2, baseY + 0.35, f.length_ft / 2)
        slab.castShadow = true; slab.receiveShadow = true; g.add(slab)
        f.rooms.forEach(room => {
          const t = 0.45
          const h = wallH
          const mkWall = (x: number, z: number, w: number, d: number, mat: any = wallMat, height = h, yOff = 0) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(w, height, d), mat)
            m.position.set(x, baseY + 0.7 + height / 2 + yOff, z)
            m.castShadow = true; m.receiveShadow = true; g.add(m)
            return m
          }
          const fl = new THREE.Mesh(
            new THREE.BoxGeometry(room.w_ft - 0.1, 0.12, room.l_ft - 0.1),
            new THREE.MeshStandardMaterial({ color: ROOM_COLORS[room.type] || '#EEE' }))
          fl.position.set(room.x_ft + room.w_ft / 2, baseY + 0.76, room.y_ft + room.l_ft / 2)
          g.add(fl)
          mkWall(room.x_ft + room.w_ft / 2, room.y_ft, room.w_ft, t)
          mkWall(room.x_ft + room.w_ft / 2, room.y_ft + room.l_ft, room.w_ft, t)
          mkWall(room.x_ft, room.y_ft + room.l_ft / 2, t, room.l_ft)
          mkWall(room.x_ft + room.w_ft, room.y_ft + room.l_ft / 2, t, room.l_ft)
          const wins = room.windows || []
          wins.forEach(o => {
            const wh = Math.min(4.5, h * 0.45)
            if (o.wall === 'north') mkWall(room.x_ft + o.offset_ft + o.width_ft / 2, room.y_ft, o.width_ft, t + 0.12, glassMat, wh, h * 0.28)
            if (o.wall === 'south') mkWall(room.x_ft + o.offset_ft + o.width_ft / 2, room.y_ft + room.l_ft, o.width_ft, t + 0.12, glassMat, wh, h * 0.28)
            if (o.wall === 'west') mkWall(room.x_ft, room.y_ft + o.offset_ft + o.width_ft / 2, t + 0.12, o.width_ft, glassMat, wh, h * 0.28)
            if (o.wall === 'east') mkWall(room.x_ft + room.w_ft, room.y_ft + o.offset_ft + o.width_ft / 2, t + 0.12, o.width_ft, glassMat, wh, h * 0.28)
          })
          const doors = (room.doors || []).slice(0, 1)
          doors.forEach(o => {
            if (o.wall === 'south') mkWall(room.x_ft + o.offset_ft + o.width_ft / 2, room.y_ft + room.l_ft, o.width_ft, t + 0.14, doorMat, 7, 0)
          })
        })
      })
      const topIdx = floorsToShow.length ? Math.max(...floorsToShow.map(x => x.i)) : 0
      const topFloor = plan.floors[topIdx]
      if (topFloor) {
        const roofY = topIdx * (wallH + 0.7) + 0.7 + wallH
        const roof = new THREE.Mesh(
          new THREE.BoxGeometry(topFloor.width_ft + 3, 0.8, topFloor.length_ft + 3),
          new THREE.MeshStandardMaterial({ color: '#4A3B32', roughness: 0.9 }))
        roof.position.set(topFloor.width_ft / 2, roofY + 0.4, topFloor.length_ft / 2)
        roof.castShadow = true; g.add(roof)
        const parapet = new THREE.Mesh(new THREE.BoxGeometry(topFloor.width_ft + 3.4, 1.1, 0.5), wallMat)
        parapet.position.set(topFloor.width_ft / 2, roofY + 1.1, topFloor.length_ft + 1.3)
        g.add(parapet)
        for (let i = 0; i < 3; i++) {
          const panel = new THREE.Mesh(
            new THREE.BoxGeometry(6, 0.25, 9),
            new THREE.MeshStandardMaterial({ color: '#1D3A5F', roughness: 0.3, metalness: 0.4 }))
          panel.position.set(8 + i * 8, roofY + 1.5, 10)
          panel.rotation.x = -0.28; panel.castShadow = true; g.add(panel)
        }
      }
      const ang = (daylight / 100) * Math.PI * 0.85 + 0.15
      sun.position.set(Math.cos(ang) * 110, 30 + Math.sin(ang) * 90, Math.sin(ang) * 70)
      sun.intensity = 1.4 + (daylight / 100) * 1.7
      scene.add(g)
    }
    build()
    const W = plan.floors[0]?.width_ft || 36
    const L = plan.floors[0]?.length_ft || 52
    camera.position.set(W * 2.0, Math.max(W, L) * 1.05, L * 2.1)
    controls.target.set(W / 2, 6, L / 2)
    let raf = 0
    const tick = () => { raf = requestAnimationFrame(tick); controls.update(); renderer.render(scene, camera) }
    tick()
    const ro = new ResizeObserver(() => {
      camera.aspect = el.clientWidth / Math.max(1, el.clientHeight)
      camera.updateProjectionMatrix()
      renderer.setSize(el.clientWidth, el.clientHeight)
    })
    ro.observe(el)
    ;(el as any).__rebuild = build
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); renderer.dispose()
      if (renderer.domElement.parentElement === el) el.removeChild(renderer.domElement)
    }
  }, [plan])

  useEffect(() => { (mount.current as any)?.__rebuild?.() }, [floorMode, wallH, finish, daylight])

  return (
    <div>
      <div className="controls-row">
        <label>Show
          <select aria-label="Floors to show" value={String(floorMode)}
            onChange={e => setFloorMode(e.target.value === 'all' ? 'all' : Number(e.target.value))}>
            <option value="all">All floors</option>
            {plan.floors.map((f, i) => <option key={i} value={i}>{f.name} only</option>)}
          </select>
        </label>
        <label>Wall height {wallH}′
          <input aria-label="Wall height" type="range" min={8} max={14} step={0.5} value={wallH}
            onChange={e => setWallH(Number(e.target.value))} />
        </label>
        <label>Daylight
          <input aria-label="Daylight" type="range" min={0} max={100} value={daylight}
            onChange={e => setDaylight(Number(e.target.value))} />
        </label>
        <span className="swatches" role="group" aria-label="Exterior finish">
          {FINISHES.map(f => (
            <button key={f.color} title={f.name} aria-label={f.name}
              className={finish === f.color ? 'sw active' : 'sw'}
              style={{ background: f.color }} onClick={() => setFinish(f.color)} />
          ))}
        </span>
      </div>
      <div ref={mount} className="three-wrap" role="img"
        aria-label="3D massing preview. Drag to orbit, scroll to zoom." />
      <p className="muted small">Preliminary 3D massing from the current (edited) plan — walls, openings, roof slab &amp; solar hint. Drag to orbit · scroll to zoom · right-drag to pan. Not a photoreal render.</p>
    </div>
  )
}
