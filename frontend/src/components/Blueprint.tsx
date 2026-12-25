import React, { useEffect, useRef, useState } from 'react'
import { PlanFloor, Room, labelOf } from '../types'

export const ROOM_COLORS: Record<string,string> = {
  bedroom:'#DCE8F5', master_bedroom:'#C9DDF2', bathroom:'#CDEAE6', attached_bathroom:'#BFE3DE',
  living:'#FBE8C8', family:'#F6DFC0', kitchen:'#FAD9C1', dining:'#FBE3B9', balcony:'#D8EFD2',
  utility:'#E6E0D8', study:'#E4DCF5', prayer:'#F7E8F0', guest:'#DCE8F5', store:'#E8E4DA',
  garage:'#D9DEE3', staircase:'#EFE6D2', lift:'#E2E2E2', theatre:'#DAD3EC', custom:'#EAF0E6'
}

interface Props { floor:PlanFloor; projectName:string; selectedId:string|null; onSelect:(id:string|null)=>void;
  onMove:(room:Room,x:number,y:number)=>string|null; readOnly?:boolean; roadDirection?:string }

export default function Blueprint({floor,projectName,selectedId,onSelect,onMove,readOnly,roadDirection}:Props){
  const [scale,setScale]=useState(1); const [pan,setPan]=useState({x:0,y:0})
  const drag=useRef<any>(null); const svgRef=useRef<SVGSVGElement>(null)
  const W=floor.width_ft, L=floor.length_ft
  const pad=7, vbW=W+pad*2, vbH=L+pad*2+6

  useEffect(()=>{
    const h=(e:KeyboardEvent)=>{
      if((e.target as HTMLElement)?.tagName==='INPUT'||(e.target as HTMLElement)?.tagName==='TEXTAREA') return
      if(e.key==='+'||e.key==='=') setScale(s=>Math.min(3,s*1.15))
      if(e.key==='-') setScale(s=>Math.max(.5,s/1.15))
      if(e.key==='Escape') onSelect(null)
      if(e.key==='0'){setScale(1);setPan({x:0,y:0})}
    }; window.addEventListener('keydown',h); return ()=>window.removeEventListener('keydown',h)
  },[onSelect])

  const toFt=(e:React.PointerEvent)=>{
    const svg=svgRef.current!; const pt=svg.createSVGPoint(); pt.x=e.clientX; pt.y=e.clientY
    const m=svg.getScreenCTM()?.inverse(); if(!m) return {x:0,y:0}
    const p=pt.matrixTransform(m); return {x:p.x,y:p.y}
  }
  const onPointerDown=(e:React.PointerEvent,room?:Room)=>{
    const p=toFt(e)
    drag.current={roomId:room?.id||null,start:p,orig:room?{x:room.x_ft,y:room.y_ft}:null,panStart:{...pan},moved:false}
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
  }
  const onPointerMove=(e:React.PointerEvent)=>{
    if(!drag.current) return; const p=toFt(e); const d=drag.current
    const dx=(p.x-d.start.x), dy=(p.y-d.start.y)
    if(Math.abs(dx)+Math.abs(dy)>0.15) d.moved=true
    if(d.roomId && !readOnly){
      const room=floor.rooms.find(r=>r.id===d.roomId); if(room) d.pending={x:Math.round((d.orig.x+dx)*2)/2,y:Math.round((d.orig.y+dy)*2)/2}
      // live preview via transform on group
      const g=document.getElementById('room-'+d.roomId); if(g&&d.pending) g.setAttribute('transform',`translate(${d.pending.x-room!.x_ft} ${d.pending.y-room!.y_ft})`)
    } else if(!d.roomId){
      setPan({x:d.panStart.x+dx*scale,y:d.panStart.y+dy*scale})
    }
  }
  const onPointerUp=()=>{
    const d=drag.current; drag.current=null; if(!d) return
    if(d.roomId){
      const g=document.getElementById('room-'+d.roomId); g?.removeAttribute('transform')
      const room=floor.rooms.find(r=>r.id===d.roomId)
      if(room && d.moved && d.pending && !readOnly) onMove(room,d.pending.x,d.pending.y)
      onSelect(d.roomId)
    } else if(!d.moved) onSelect(null)
  }

  const opening=(room:Room,o:any,isDoor:boolean,key:string)=>{
    const t=isDoor?0.55:0.4; let x=room.x_ft,y=room.y_ft,w=o.width_ft,h=t
    if(o.wall==='north'){x+=o.offset_ft;y-=t/2}
    else if(o.wall==='south'){x+=o.offset_ft;y+=room.l_ft-t/2}
    else if(o.wall==='west'){x-=t/2;y+=o.offset_ft;w=t;h=o.width_ft}
    else if(o.wall==='east'){x+=room.w_ft-t/2;y+=o.offset_ft;w=t;h=o.width_ft}
    return <g key={key}><rect x={x} y={y} width={w} height={h} fill={isDoor?'#FFF7E8':'#BFE3F2'} stroke={isDoor?'#B7791F':'#2E7FA8'} strokeWidth={0.09}/>
      {!isDoor && <line x1={x} y1={y+h/2} x2={x+w} y2={y+h/2} stroke="#2E7FA8" strokeWidth={0.06}/>}</g>
  }

  return <div className="bp-wrap">
    <div className="bp-toolbar" role="toolbar" aria-label="Blueprint view controls">
      <button aria-label="Zoom in" onClick={()=>setScale(s=>Math.min(3,s*1.2))}>＋</button>
      <button aria-label="Zoom out" onClick={()=>setScale(s=>Math.max(.5,s/1.2))}>－</button>
      <button onClick={()=>{setScale(1);setPan({x:0,y:0})}}>Fit (0)</button>
      <span className="muted small">{Math.round(scale*100)}% · drag room to move · drag background to pan · scroll to zoom · Esc deselect</span>
    </div>
    <svg ref={svgRef} id="archon-blueprint-svg" className="bp-svg" viewBox={`${-pad} ${-pad} ${vbW} ${vbH}`} role="img" aria-label={`Floor plan for ${floor.name}`}
      onWheel={e=>{e.preventDefault();setScale(s=>Math.max(.5,Math.min(3,s*(e.deltaY<0?1.1:0.9))))}}
      onPointerDown={e=>onPointerDown(e)} onPointerMove={onPointerMove} onPointerUp={onPointerUp}>
      <defs>
        <pattern id="grid" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M1 0H0V1" fill="none" stroke="#D8E2EC" strokeWidth="0.03"/></pattern>
        <pattern id="grid5" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="url(#grid)"/><path d="M5 0H0V5" fill="none" stroke="#B9CBDD" strokeWidth="0.05"/></pattern>
      </defs>
      <g transform={`translate(${pan.x} ${pan.y}) scale(${scale})`}>
        <rect x={-pad} y={-pad} width={vbW} height={vbH} fill="#FDFBF6"/>
        <rect x={-pad} y={-pad} width={vbW} height={vbH} fill="url(#grid5)"/>
        {/* dimension lines */}
        <g stroke="#486581" strokeWidth="0.07" fontFamily="monospace" fontSize="1.05" fill="#243B53">
          <line x1="0" y1="-3" x2={W} y2="-3"/><line x1="0" y1="-3.7" x2="0" y2="-2.3"/><line x1={W} y1="-3.7" x2={W} y2="-2.3"/>
          <text x={W/2} y="-3.6" textAnchor="middle" stroke="none">{W.toFixed(1)}′ (buildable width)</text>
          <line x1="-3" y1="0" x2="-3" y2={L}/><line x1="-3.7" y1="0" x2="-2.3" y2="0"/><line x1="-3.7" y1={L} x2="-2.3" y2={L}/>
          <text x="-3.8" y={L/2} textAnchor="middle" stroke="none" transform={`rotate(-90 -3.8 ${L/2})`}>{L.toFixed(1)}′ (buildable length)</text>
        </g>
        {/* north arrow + road */}
        <g transform={`translate(${W+3.4} -3)`}>
          <circle r="2.1" fill="white" stroke="#243B53" strokeWidth="0.08"/>
          <path d="M0 -1.7 L0.55 0.5 L0 0.05 L-0.55 0.5 Z" fill="#C0392B"/>
          <text y="1.55" textAnchor="middle" fontSize="1" fontWeight="700" fill="#243B53">N</text>
        </g>
        {roadDirection && <text x={W/2} y={L+2.6} textAnchor="middle" fontSize="1.05" fill="#486581" fontFamily="monospace">ROAD · {roadDirection.toUpperCase()} SIDE →</text>}
        {/* rooms */}
        {floor.rooms.map(room=>(
          <g key={room.id} id={'room-'+room.id} onPointerDown={e=>{e.stopPropagation();onPointerDown(e,room)}} style={{cursor:readOnly?'pointer':'grab'}} tabIndex={0}
             role="button" aria-label={`${room.label}, ${room.w_ft} by ${room.l_ft} feet`}
             onKeyDown={e=>{if(e.key==='Enter'||e.key===' ')onSelect(room.id)}}>
            <rect x={room.x_ft} y={room.y_ft} width={room.w_ft} height={room.l_ft}
              fill={ROOM_COLORS[room.type]||'#EEF2F5'} stroke={selectedId===room.id?'#C0392B':'#1B2A3A'} strokeWidth={selectedId===room.id?0.28:0.16}/>
            {room.w_ft>4.5 && room.l_ft>3.2 && <>
              <text x={room.x_ft+room.w_ft/2} y={room.y_ft+room.l_ft/2-0.7} textAnchor="middle" fontSize={Math.min(1.25,Math.max(.75,room.w_ft/9))} fontWeight="700" fill="#1B2A3A">{room.label}</text>
              <text x={room.x_ft+room.w_ft/2} y={room.y_ft+room.l_ft/2+0.55} textAnchor="middle" fontSize="0.82" fill="#486581" fontFamily="monospace">{room.w_ft.toFixed(1)}′ × {room.l_ft.toFixed(1)}′</text>
              <text x={room.x_ft+room.w_ft/2} y={room.y_ft+room.l_ft/2+1.65} textAnchor="middle" fontSize="0.78" fill="#627D98" fontFamily="monospace">{Math.round(room.area_sqft)} sq ft</text>
            </>}
            {(room.doors||[]).map((o,i)=>opening(room,o,true,'d'+i))}
            {(room.windows||[]).map((o,i)=>opening(room,o,false,'w'+i))}
          </g>
        ))}
        <rect x="0" y="0" width={W} height={L} fill="none" stroke="#0B1D2E" strokeWidth="0.42" pointerEvents="none"/>
        {/* scale bar */}
        <g transform={`translate(0 ${L+4.2})`} fontSize="0.85" fontFamily="monospace" fill="#243B53">
          {[0,1,2,3].map(i=><rect key={i} x={i*5} y="0" width="5" height="0.55" fill={i%2?'white':'#243B53'} stroke="#243B53" strokeWidth="0.06"/>)}
          <text x="0" y="1.7">0</text><text x="10" y="1.7">10′</text><text x="20" y="1.7">20′</text>
        </g>
        {/* title block */}
        <g transform={`translate(${Math.max(0,W-19)} ${L+3.4})`} fontFamily="monospace">
          <rect width="19" height="4.6" fill="white" stroke="#243B53" strokeWidth="0.09"/>
          <line x1="0" y1="1.55" x2="19" y2="1.55" stroke="#243B53" strokeWidth="0.06"/>
          <text x="0.6" y="1.15" fontSize="0.95" fontWeight="700" fill="#0B1D2E">ARCHON · {projectName.slice(0,26)}</text>
          <text x="0.6" y="2.75" fontSize="0.82" fill="#486581">{floor.name} · PRELIMINARY CONCEPT — NOT FOR CONSTRUCTION</text>
          <text x="0.6" y="4.0" fontSize="0.82" fill="#486581">Scale: graphic bar · Units: feet · {new Date().toLocaleDateString()}</text>
        </g>
      </g>
    </svg>
    <div className="legend">{Object.entries(ROOM_COLORS).filter(([k])=>floor.rooms.some(r=>r.type===k)).map(([k,c])=>
      <span key={k}><i style={{background:c}}/>{labelOf(k)}</span>)}</div>
  </div>
}

export function exportSvg(name:string){
  const svg=document.getElementById('archon-blueprint-svg'); if(!svg) return
  const blob=new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'})
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name+'.svg'; a.click(); URL.revokeObjectURL(a.href)
}
export function exportPng(name:string){
  const svg=document.getElementById('archon-blueprint-svg'); if(!svg) return
  const str=new XMLSerializer().serializeToString(svg)
  const img=new Image(); const url=URL.createObjectURL(new Blob([str],{type:'image/svg+xml'}))
  img.onload=()=>{ const c=document.createElement('canvas'); c.width=1800; c.height=Math.round(1800*img.height/Math.max(1,img.width))||1400
    const ctx=c.getContext('2d')!; ctx.fillStyle='#FDFBF6'; ctx.fillRect(0,0,c.width,c.height); ctx.drawImage(img,0,0,c.width,c.height)
    const a=document.createElement('a'); a.href=c.toDataURL('image/png'); a.download=name+'.png'; a.click(); URL.revokeObjectURL(url) }
  img.src=url
}
