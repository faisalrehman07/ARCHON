import { Spec, Plan, Room, GenResult, labelOf, uid } from './types'

export const TARGET_AREA: Record<string,number> = {
  bedroom:140, master_bedroom:200, bathroom:45, attached_bathroom:50, living:260, family:180,
  kitchen:110, dining:140, balcony:70, utility:55, study:110, prayer:45, guest:140, store:40,
  garage:220, staircase:90, lift:36, theatre:220, custom:120
}
export const SUGGESTED_DIM: Record<string,string> = {
  bedroom:'11′ × 13′', master_bedroom:'13′ × 16′', bathroom:'7′ × 4′', attached_bathroom:'8′ × 4.5′',
  living:'14′ × 18′', family:'12′ × 15′', kitchen:'10′ × 11′', dining:'11′ × 13′', balcony:'10′ × 5′',
  utility:'7′ × 8′', study:'10′ × 11′', prayer:'6′ × 7′', guest:'11′ × 13′', store:'6′ × 7′',
  garage:'11′ × 18′', staircase:'7′ × 13′', lift:'6′ × 6′', theatre:'14′ × 16′', custom:'10′ × 12′'
}

interface Item { type:string; label:string; weight:number }
function slice(items:Item[], x:number,y:number,w:number,l:number, out:Room[], envW:number, envL:number){
  if(!items.length) return
  if(items.length===1){
    const it=items[0]
    const doors=[{wall:'south',offset_ft:Math.max(0.5,Math.min(w-3.5,w/2-1.5)),width_ft:3}]
    const windows:any[]=[]
    if(y<0.01) windows.push({wall:'north',offset_ft:Math.max(0.5,w/2-2),width_ft:Math.min(4,Math.max(2,w-2))})
    if(y+l>envL-0.01) windows.push({wall:'south',offset_ft:Math.max(0.5,w/2-2),width_ft:Math.min(4,Math.max(2,w-2))})
    if(x<0.01) windows.push({wall:'west',offset_ft:Math.max(0.5,l/2-2),width_ft:Math.min(4,Math.max(2,l-2))})
    if(x+w>envW-0.01) windows.push({wall:'east',offset_ft:Math.max(0.5,l/2-2),width_ft:Math.min(4,Math.max(2,l-2))})
    out.push({id:uid(),type:it.type,label:it.label,x_ft:r2(x),y_ft:r2(y),w_ft:r2(w),l_ft:r2(l),area_sqft:Math.round(w*l),doors,windows:windows.slice(0,2)})
    return
  }
  const total=items.reduce((s,i)=>s+i.weight,0)
  let acc=0, split=1
  for(let i=0;i<items.length-1;i++){ acc+=items[i].weight; if(acc>=total/2){split=i+1;break} }
  const a=items.slice(0,split), b=items.slice(split)
  const ratio=a.reduce((s,i)=>s+i.weight,0)/total
  if(w>=l){ const w1=w*ratio; slice(a,x,y,w1,l,out,envW,envL); slice(b,x+w1,y,w-w1,l,out,envW,envL) }
  else { const l1=l*ratio; slice(a,x,y,w,l1,out,envW,envL); slice(b,x,y+l1,w,l-l1,out,envW,envL) }
}
const r2=(n:number)=>Math.round(n*100)/100

export function generateLocal(spec:Spec, variant:'balanced'|'space'|'light'='balanced'):GenResult{
  const envW=Math.max(10, spec.plot.width_ft - spec.plot.setback_left_ft - spec.plot.setback_right_ft)
  const envL=Math.max(10, spec.plot.length_ft - spec.plot.setback_front_ft - spec.plot.setback_rear_ft)
  const floors=spec.floors.map((f,fi)=>{
    let items:Item[]=[]
    f.rooms.forEach(r=>{ for(let i=0;i<r.count;i++) items.push({type:r.type,label: r.count>1?`${labelOf(r.type)} ${i+1}`:labelOf(r.type), weight:TARGET_AREA[r.type]||120}) })
    if(!items.length) items=[{type:'living',label:'Living',weight:260}]
    if(variant==='space') items=items.map(it=>({...it,weight:it.weight*(['living','family','master_bedroom','dining'].includes(it.type)?1.35:0.85)}))
    if(variant==='light'){ items=[...items].sort((a,b)=>((['living','bedroom','master_bedroom','family','study'].includes(b.type)?1:0)-( ['living','bedroom','master_bedroom','family','study'].includes(a.type)?1:0))); items=items.map(it=>({...it,weight:it.weight*(['balcony','living','family'].includes(it.type)?1.25:0.95)})) }
    if(variant==='balanced' && fi===0) items.sort((a,b)=>b.weight-a.weight)
    const rooms:Room[]=[]; slice(items,0,0,envW,envL,rooms,envW,envL)
    const warnings:string[]=[]
    rooms.forEach(r=>{ if(r.area_sqft < (TARGET_AREA[r.type]||100)*0.55) warnings.push(`${r.label} is compact (${r.area_sqft} sq ft) vs suggested ${SUGGESTED_DIM[r.type]||''}.`) })
    return {name:f.name,width_ft:envW,length_ft:envL,rooms,warnings}
  })
  const footprint=envW*envL
  const builtup=footprint*floors.length
  const plotArea=spec.plot.length_ft*spec.plot.width_ft
  const plan:Plan={floors,footprint,total_builtup_sqft:Math.round(builtup),plot_area_sqft:plotArea,coverage_pct:Math.round(footprint/plotArea*1000)/10}
  return {plan, ...estimateLocal(spec, builtup, floors.map(f=>f.name))}
}

export function estimateLocal(spec:Spec, builtupIn?:number, floorNames?:string[]){
  const envW=Math.max(10, spec.plot.width_ft - spec.plot.setback_left_ft - spec.plot.setback_right_ft)
  const envL=Math.max(10, spec.plot.length_ft - spec.plot.setback_front_ft - spec.plot.setback_rear_ft)
  const nf=Math.max(1,spec.floors.length)
  const builtup=builtupIn ?? envW*envL*nf
  const qualityMul = spec.budget.quality==='Premium'?1.35:spec.budget.quality==='Economy'?0.82:1
  const perSqft=Math.round((spec.budget.cost_per_sqft||2200)*qualityMul)
  const subtotal=builtup*perSqft
  const contingency=Math.round(subtotal*0.07)
  const total=Math.round(subtotal+contingency)
  const cats:[string,number][]=[['Structure & RCC',.30],['Masonry & Plaster',.12],['Flooring & Finishes',.13],['Doors, Windows & Glazing',.08],['Electrical',.07],['Plumbing & Sanitary',.07],['Kitchen & Wardrobes',.08],['Painting',.05],['External & Landscape',.04],['Approvals & Contingency',.06]]
  const categories=cats.map(([name,p])=>({name,amount:Math.round(total*p)}))
  const names=floorNames?.length?floorNames:spec.floors.map(f=>f.name)
  const floor_wise=names.map((floor,i)=>({floor,amount:Math.round(total*(i===0?0.55/nf+0.45/names.length:0.9/names.length))}))
  // normalise floor_wise roughly
  const plotArea=spec.plot.length_ft*spec.plot.width_ft
  const coverage=envW*envL/plotArea*100
  const roomCount=spec.floors.reduce((s,f)=>s+f.rooms.reduce((a,r)=>a+r.count,0),0)
  const util=spec.budget.amount? total/spec.budget.amount*100:0
  const checks=[
    {name:'Ground coverage',status:coverage<=65?'pass':coverage<=75?'warn':'fail',message:`${coverage.toFixed(1)}% of plot covered by footprint (typical residential guidance ≤ 65–75%, verify local bye-laws).`},
    {name:'Budget fit',status:util<=100?'pass':util<=115?'warn':'fail',message:`Estimated total is ${util.toFixed(0)}% of stated budget at illustrative rates.`},
    {name:'Room programme',status:roomCount>=5?'pass':'warn',message:`${roomCount} rooms across ${nf} floor(s); average ${(builtup/Math.max(1,roomCount)).toFixed(0)} sq ft per room incl. circulation.`},
    {name:'Setbacks',status:(spec.plot.setback_front_ft>=3&&spec.plot.setback_left_ft>=1.5)?'pass':'warn',message:`Buildable envelope ${envW.toFixed(1)}′ × ${envL.toFixed(1)}′ after setbacks.`},
    {name:'Natural light & ventilation',status:spec.preferences.natural_light&&spec.preferences.cross_ventilation?'pass':'warn',message:spec.preferences.cross_ventilation?'Cross-ventilation requested; keep openings on opposite walls in detailed design.':'Consider cross-ventilation for comfort and lower cooling load.'},
    {name:'Timeline',status:spec.budget.timeline_months>=nf*5?'pass':'warn',message:`${spec.budget.timeline_months} months for ${nf} floor(s) — allow approvals, curing and finishing float.`},
  ]
  const score=Math.max(35,Math.min(97, Math.round(92 - checks.filter(c=>c.status==='warn').length*7 - checks.filter(c=>c.status==='fail').length*16)))
  const materials={items:[
    {name:'Cement',quantity:Math.round(builtup*0.42),unit:'bags'},
    {name:'Steel (TMT)',quantity:Math.round(builtup*3.8),unit:'kg'},
    {name:'Bricks / Blocks',quantity:Math.round(builtup*9),unit:'nos'},
    {name:'Sand',quantity:Math.round(builtup*1.4),unit:'cu ft'},
    {name:'Aggregates',quantity:Math.round(builtup*1.8),unit:'cu ft'},
    {name:'Flooring tiles / stone',quantity:Math.round(builtup*1.08),unit:'sq ft'},
    {name:'Paint (primer + finish)',quantity:Math.round(builtup*0.28),unit:'litres'},
    {name:'Electrical wire & conduit',quantity:Math.round(builtup*2.6),unit:'metres'},
    {name:'Plumbing pipes & fittings',quantity:Math.round(builtup*0.9),unit:'metres'},
    {name:'Doors',quantity:Math.max(4,roomCount),unit:'nos'},
    {name:'Windows / glazing',quantity:Math.round(builtup*0.14),unit:'sq ft'},
  ],assumptions:['Illustrative thumb-rule quantities for preliminary budgeting only.','RCC framed structure, standard spans, no basement, normal soil.','Rates exclude land, approval fees variations and luxury imports unless quality=Premium.','Verify quantities with a licensed structural engineer / QS before procurement.']}
  const recommendations=[
    util>100?'Budget is tight for this programme — reduce built-up area, phase a floor, or move to Economy finishes.':'Budget headroom exists — protect it as contingency rather than adding area late.',
    coverage>65?'Coverage is high; confirm FAR/FSI, setbacks and parking rules with the local authority.':'Coverage leaves usable open space for light, parking and future expansion.',
    spec.preferences.solar?'Reserve a shadow-free terrace zone and conduit path for rooftop solar.':'Consider rooftop solar readiness (structure + conduit) even if panels come later.',
    spec.preferences.vastu?'Vastu preference noted — align kitchen (SE), master (SW) and entrance in the next design iteration with your consultant.':'Orient living/bedrooms for prevailing breeze and shade west-facing glass.',
    'This is a preliminary concept plan — not for construction. Engage a licensed architect/engineer for sanction drawings.',
  ]
  return {
    feasibility:{score,checks},
    cost:{categories,total,per_sqft:perSqft,floor_wise,budget_utilization_pct:Math.round(util*10)/10,contingency,tiers:{Economy:Math.round(total*0.8),Standard:total,Premium:Math.round(total*1.38)}},
    materials,recommendations
  }
}
