export type Status = 'Draft'|'Requirements Completed'|'Blueprint Generated'|'Under Review'|'Approved'|'Completed'
export const STATUSES: Status[] = ['Draft','Requirements Completed','Blueprint Generated','Under Review','Approved','Completed']
export interface Spec {
  plot:{length_ft:number;width_ft:number;unit:string;road_direction:string;shape:string;setback_front_ft:number;setback_rear_ft:number;setback_left_ft:number;setback_right_ft:number}
  budget:{amount:number;currency:string;cost_per_sqft:number;floors:number;construction_type:string;quality:string;timeline_months:number;future_expansion:boolean}
  floors:{name:string;rooms:{type:string;count:number}[]}[]
  preferences:{style:string;open_kitchen:boolean;open_plan:boolean;natural_light:boolean;cross_ventilation:boolean;vastu:boolean;indoor_garden:boolean;terrace_garden:boolean;parking:boolean;accessibility:boolean;sustainable:boolean;solar:boolean;rainwater:boolean;dream_house:string}
}
export interface Project { id:string; name:string; client_name:string; location:string; status:Status; spec:Spec; created_at:string; updated_at:string; plan?:Plan|null; result?:GenResult|null }
export interface Opening { wall:string; offset_ft:number; width_ft:number }
export interface Room { id:string; type:string; label:string; x_ft:number; y_ft:number; w_ft:number; l_ft:number; area_sqft:number; doors:Opening[]; windows:Opening[] }
export interface PlanFloor { name:string; width_ft:number; length_ft:number; rooms:Room[]; warnings?:string[] }
export interface Plan { floors:PlanFloor[]; footprint?:number; total_builtup_sqft:number; plot_area_sqft:number; coverage_pct:number; warnings?:string[] }
export interface Feasibility { score:number; checks:{name:string;status:string;message:string}[] }
export interface Cost { categories:{name:string;amount:number}[]; total:number; per_sqft:number; floor_wise:{floor:string;amount:number}[]; budget_utilization_pct:number; contingency?:number; tiers?:Record<string,number> }
export interface Materials { items:{name:string;quantity:number;unit:string}[]; assumptions:string[] }
export interface GenResult { plan:Plan; feasibility:Feasibility; cost:Cost; materials:Materials; recommendations:string[] }
export interface User { id?:string; name:string; email:string }
export const ROOM_TYPES = ['bedroom','master_bedroom','bathroom','attached_bathroom','living','family','kitchen','dining','balcony','utility','study','prayer','guest','store','garage','staircase','lift','theatre','custom']
export const labelOf = (t:string)=> t.replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase())
export const fmtMoney = (n:number|undefined, cur='INR')=>{
  if(n==null||isNaN(n)) return '—'
  try{ return new Intl.NumberFormat(cur==='INR'?'en-IN':'en-US',{style:'currency',currency:cur,maximumFractionDigits:0}).format(n) }
  catch{ return `${cur} ${Math.round(n).toLocaleString()}` }
}
export const uid = ()=> Math.random().toString(36).slice(2,9)+Date.now().toString(36)
export function defaultSpec():Spec{
  return {
    plot:{length_ft:60,width_ft:40,unit:'ft',road_direction:'East',shape:'Rectangular',setback_front_ft:5,setback_rear_ft:3,setback_left_ft:2,setback_right_ft:2},
    budget:{amount:8500000,currency:'INR',cost_per_sqft:2200,floors:2,construction_type:'RCC Framed',quality:'Standard',timeline_months:12,future_expansion:true},
    floors:[
      {name:'Ground Floor',rooms:[{type:'living',count:1},{type:'kitchen',count:1},{type:'dining',count:1},{type:'master_bedroom',count:1},{type:'attached_bathroom',count:1},{type:'bathroom',count:1},{type:'staircase',count:1},{type:'utility',count:1}]},
      {name:'First Floor',rooms:[{type:'bedroom',count:2},{type:'bathroom',count:1},{type:'family',count:1},{type:'balcony',count:1},{type:'study',count:1},{type:'staircase',count:1}]}
    ],
    preferences:{style:'Modern',open_kitchen:true,open_plan:true,natural_light:true,cross_ventilation:true,vastu:false,indoor_garden:false,terrace_garden:true,parking:true,accessibility:false,sustainable:true,solar:true,rainwater:true,dream_house:'A calm, light-filled family home with a double-height living space, shaded balcony and a small terrace garden.'}
  }
}
