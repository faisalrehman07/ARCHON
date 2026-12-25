import { Project, Spec, GenResult, User, uid, defaultSpec, Status } from './types'
import { generateLocal, estimateLocal } from './fallback'

// Production: set VITE_API_URL at build time (see .env.example / Dockerfile ARG).
// Dev fallback only when running on localhost via Vite dev server.
const envUrl = (import.meta as any).env?.VITE_API_URL as string | undefined
export const API_URL = envUrl?.replace(/\/$/,'') || (import.meta.env.DEV ? 'http://localhost:8000' : '/api')

let demoMode: boolean|null = null
const listeners = new Set<(d:boolean|null)=>void>()
export const isDemo = ()=>demoMode===true
export function setDemo(d:boolean){ if(demoMode!==d){demoMode=d; listeners.forEach(f=>f(d))} }
export const onDemoChange=(f:(d:boolean|null)=>void)=>{listeners.add(f); return ()=>{listeners.delete(f)}}

const token=()=>localStorage.getItem('archon_token')||''
export const setToken=(t:string)=> t?localStorage.setItem('archon_token',t):localStorage.removeItem('archon_token')

async function req(path:string, opts:RequestInit={}, timeout=3500):Promise<any>{
  const ctrl=new AbortController(); const id=setTimeout(()=>ctrl.abort(),timeout)
  try{
    const r=await fetch(API_URL+path,{...opts,signal:ctrl.signal,headers:{'Content-Type':'application/json',...(token()?{Authorization:`Bearer ${token()}`}:{}),...(opts.headers||{})}})
    if(!r.ok){ const t=await r.text().catch(()=> '')
      const ct0=r.headers.get('content-type')||''
      // Proxy/static-host errors (non-JSON 404, 502/503/504) = backend unreachable -> demo fallback.
      // A real backend returns JSON errors, which are surfaced to the user.
      if(r.status>=502 || (r.status===404 && !ct0.includes('application/json'))){ setDemo(true); throw Object.assign(new Error('offline'),{offline:true}) }
      let msg=t; try{ msg=JSON.parse(t).detail||JSON.parse(t).message||t }catch{}
      throw new Error(typeof msg==='string'&&msg?msg:`Request failed (${r.status})`) }
    const ct=r.headers.get('content-type')||''
    // SPA fallback / static host returning HTML for /api/* means no backend there -> demo mode.
    if(!ct.includes('application/json')){ setDemo(true); throw Object.assign(new Error('offline'),{offline:true}) }
    setDemo(false)
    return r.json()
  }catch(e:any){
    // Network failure / timeout => demo fallback. HTTP errors (with message) rethrow for auth etc. only if server responded.
    if(e?.name==='AbortError' || /fetch|network/i.test(e?.message||'')) { setDemo(true); throw Object.assign(new Error('offline'),{offline:true}) }
    throw e
  } finally { clearTimeout(id) }
}
const isOffline=(e:any)=>!!e?.offline

// ---------- local store ----------
const LP='archon_projects', LU='archon_user'
const loadLocal=():Project[]=>{ try{return JSON.parse(localStorage.getItem(LP)||'[]')}catch{return[]} }
const saveLocal=(p:Project[])=>localStorage.setItem(LP,JSON.stringify(p))
export function audit(projectId:string, action:string){
  const k='archon_audit_'+projectId; const list=(()=>{try{return JSON.parse(localStorage.getItem(k)||'[]')}catch{return[]}})()
  list.unshift({id:uid(),action,at:new Date().toISOString(),by:currentUser()?.email||'demo'})
  localStorage.setItem(k,JSON.stringify(list.slice(0,50)))
}
export const getAudit=(id:string)=>{ try{return JSON.parse(localStorage.getItem('archon_audit_'+id)||'[]')}catch{return[]} }
export const currentUser=():User|null=>{ try{return JSON.parse(localStorage.getItem(LU)||'null')}catch{return null} }
const setUser=(u:User|null)=> u?localStorage.setItem(LU,JSON.stringify(u)):localStorage.removeItem(LU)

export async function auth(mode:'login'|'register', payload:any):Promise<User>{
  try{
    const r=await req(`/auth/${mode}`,{method:'POST',body:JSON.stringify(payload)})
    if(r.token) setToken(r.token)
    const u=r.user||{name:payload.name||payload.email.split('@')[0],email:payload.email}
    setUser(u); return u
  }catch(e:any){
    if(!isOffline(e)) throw e
    const u={name:payload.name||(payload.email==='demo@archon.app'?'Demo Architect':payload.email.split('@')[0]),email:payload.email}
    setToken('demo-token'); setUser(u); return u
  }
}
export async function me():Promise<User|null>{
  if(!token()) return null
  try{ const r=await req('/auth/me'); const u=r.user||r; setUser(u); return u }
  catch(e:any){ return isOffline(e)? currentUser() : null }
}
export function logout(){ setToken(''); setUser(null) }

export async function listProjects():Promise<Project[]>{
  try{ const r=await req('/projects'); return Array.isArray(r)?r:(r.projects||[]) }
  catch(e:any){ if(isOffline(e)) return loadLocal(); throw e }
}
export async function createProject(p:Partial<Project>):Promise<Project>{
  try{ return await req('/projects',{method:'POST',body:JSON.stringify(p)}) }
  catch(e:any){ if(!isOffline(e)) throw e
    const now=new Date().toISOString()
    const proj:Project={id:uid(),name:p.name||'Untitled Project',client_name:p.client_name||'',location:p.location||'',status:(p.status as Status)||'Draft',spec:p.spec||defaultSpec(),created_at:now,updated_at:now,plan:null,result:null}
    saveLocal([proj,...loadLocal()]); audit(proj.id,'Project created (demo mode)'); return proj }
}
export async function updateProject(id:string,p:Partial<Project>):Promise<Project>{
  try{ return await req(`/projects/${id}`,{method:'PUT',body:JSON.stringify(p)}) }
  catch(e:any){ if(!isOffline(e)) throw e
    const list=loadLocal(); const i=list.findIndex(x=>x.id===id)
    if(i<0) throw new Error('Project not found locally')
    list[i]={...list[i],...p,updated_at:new Date().toISOString()}; saveLocal(list); return list[i] }
}
export async function deleteProject(id:string){
  try{ await req(`/projects/${id}`,{method:'DELETE'}) }
  catch(e:any){ if(!isOffline(e)) throw e; saveLocal(loadLocal().filter(x=>x.id!==id)) }
}
export async function duplicateProject(id:string):Promise<Project>{
  try{ return await req(`/projects/${id}/duplicate`,{method:'POST'}) }
  catch(e:any){ if(!isOffline(e)) throw e
    const src=loadLocal().find(x=>x.id===id); if(!src) throw new Error('Not found')
    const now=new Date().toISOString(); const copy={...JSON.parse(JSON.stringify(src)),id:uid(),name:src.name+' (Copy)',created_at:now,updated_at:now}
    saveLocal([copy,...loadLocal()]); return copy }
}
export async function generate(id:string, spec:Spec, variant:'balanced'|'space'|'light'):Promise<GenResult>{
  try{ const r=await req(`/projects/${id}/generate`,{method:'POST',body:JSON.stringify({variant})},12000); return normalizeGen(r,spec) }
  catch(e:any){ if(!isOffline(e)) throw e; return generateLocal(spec,variant) }
}
export async function estimate(spec:Spec, rates?:any){
  try{ const r=await req('/estimate',{method:'POST',body:JSON.stringify({spec,rates})},8000); return r }
  catch(e:any){ if(!isOffline(e)) throw e; return estimateLocal(spec) }
}
export function normalizeGen(r:any, spec:Spec):GenResult{
  const local=generateLocal(spec)
  return {
    plan: r.plan?.floors? r.plan : local.plan,
    feasibility: r.feasibility?.checks? r.feasibility : local.feasibility,
    cost: r.cost?.categories? r.cost : (r.cost? {...local.cost,...r.cost}:local.cost),
    materials: r.materials?.items? r.materials : local.materials,
    recommendations: Array.isArray(r.recommendations)? r.recommendations : local.recommendations,
  }
}
// Versions
export interface Version { id:string; label?:string; created_at:string; result?:GenResult; plan?:any }
export async function listVersions(id:string):Promise<Version[]>{
  try{ const r=await req(`/projects/${id}/versions`); return Array.isArray(r)?r:(r.versions||[]) }
  catch(e:any){ if(isOffline(e)){ try{return JSON.parse(localStorage.getItem('archon_versions_'+id)||'[]')}catch{return[]} } throw e }
}
export function saveLocalVersion(id:string,result:GenResult,label:string){
  const k='archon_versions_'+id; let list:Version[]=[]; try{list=JSON.parse(localStorage.getItem(k)||'[]')}catch{}
  list.unshift({id:uid(),label,created_at:new Date().toISOString(),result}); localStorage.setItem(k,JSON.stringify(list.slice(0,20)))
}
export async function restoreVersion(id:string,vid:string):Promise<any>{
  try{ return await req(`/projects/${id}/versions/${vid}/restore`,{method:'POST'}) }
  catch(e:any){ if(!isOffline(e)) throw e
    const list:Version[]=JSON.parse(localStorage.getItem('archon_versions_'+id)||'[]'); return list.find(v=>v.id===vid) }
}
// Invites & comments
export async function listInvites(id:string){ try{const r=await req(`/projects/${id}/invites`);return Array.isArray(r)?r:r.invites||[]}catch(e:any){if(isOffline(e))return JSON.parse(localStorage.getItem('archon_invites_'+id)||'[]');throw e} }
export async function addInvite(id:string,email:string,role:string){ try{return await req(`/projects/${id}/invites`,{method:'POST',body:JSON.stringify({email,role})})}catch(e:any){if(!isOffline(e))throw e;const k='archon_invites_'+id;const l=JSON.parse(localStorage.getItem(k)||'[]');const inv={id:uid(),email,role,created_at:new Date().toISOString()};l.push(inv);localStorage.setItem(k,JSON.stringify(l));audit(id,`Invited ${email} as ${role}`);return inv} }
export async function listComments(id:string){ try{const r=await req(`/projects/${id}/comments`);return Array.isArray(r)?r:r.comments||[]}catch(e:any){if(isOffline(e))return JSON.parse(localStorage.getItem('archon_comments_'+id)||'[]');throw e} }
export async function addComment(id:string,body:string){ try{return await req(`/projects/${id}/comments`,{method:'POST',body:JSON.stringify({body})})}catch(e:any){if(!isOffline(e))throw e;const k='archon_comments_'+id;const l=JSON.parse(localStorage.getItem(k)||'[]');const c={id:uid(),body,author:currentUser()?.name||'You',created_at:new Date().toISOString()};l.push(c);localStorage.setItem(k,JSON.stringify(l));return c} }
export async function exportPdf(id:string){
  const r=await fetch(`${API_URL}/projects/${id}/export/pdf`,{headers:token()?{Authorization:`Bearer ${token()}`}:{}})
  if(!r.ok) throw new Error('PDF export unavailable — backend offline or not ready. Use SVG/PNG export instead.')
  const blob=await r.blob(); const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=`archon-${id}.pdf`; a.click(); URL.revokeObjectURL(a.href)
}
export function seedSample():Project{
  const spec=defaultSpec(); const result=generateLocal(spec,'balanced'); const now=new Date().toISOString()
  const proj:Project={id:uid(),name:'Sample — Courtyard Family Home (Demo)',client_name:'Demo Client',location:'Bengaluru, Karnataka',status:'Blueprint Generated',spec,created_at:now,updated_at:now,plan:result.plan,result}
  const existing=loadLocal(); if(!existing.find(p=>p.name===proj.name)){ saveLocal([proj,...existing]); audit(proj.id,'Sample demo project created'); saveLocalVersion(proj.id,result,'Balanced concept — sample') }
  return loadLocal().find(p=>p.name===proj.name)||proj
}
