import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Project, Spec, GenResult, Room, User, STATUSES, Status, ROOM_TYPES, labelOf, fmtMoney, defaultSpec, uid } from './types'
import * as api from './api'
import { generateLocal, estimateLocal, SUGGESTED_DIM } from './fallback'
import Blueprint, { exportSvg, exportPng } from './components/Blueprint'
const ThreeD = React.lazy(()=>import('./components/ThreeD'))

export class ErrorBoundary extends React.Component<{children:React.ReactNode},{err:Error|null}>{
  state={err:null as Error|null}
  static getDerivedStateFromError(err:Error){return{err}}
  render(){ if(this.state.err) return <div className="container"><div className="card empty" role="alert">
    <h2>Something went wrong in this view</h2><p className="muted">{this.state.err.message}</p>
    <button className="btn" onClick={()=>this.setState({err:null})}>Try again</button></div></div>
    return this.props.children }
}

const STYLES:[string,string,string][]=[
 ['Modern','Clean lines, flat roof, large glass','linear-gradient(135deg,#243B53,#7FB3D5)'],
 ['Contemporary','Warm minimalism, mixed materials','linear-gradient(135deg,#8A6D4B,#D9C29A)'],
 ['Traditional Indian','Courtyard, carved details, pooja space','linear-gradient(135deg,#8E3B2F,#E0A458)'],
 ['Minimalist','Calm whites, hidden storage','linear-gradient(135deg,#E8E4DA,#B9C4D1)'],
 ['Mediterranean','Arches, terracotta, stucco','linear-gradient(135deg,#C47B5A,#F2D8B3)'],
 ['Luxury Villa','Double-height, pool deck, statement stair','linear-gradient(135deg,#1B2A3A,#C98A2B)'],
 ['Duplex','Two-level family living','linear-gradient(135deg,#2E5E4E,#9CC5A5)'],
 ['Bungalow','Single-storey, wide verandah','linear-gradient(135deg,#5B7C4A,#D8E8B0)'],
 ['Kerala Style','Sloped tiled roof, timber, courtyard','linear-gradient(135deg,#6B4226,#B7791F)'],
 ['Scandinavian','Light wood, soft neutrals, hygge','linear-gradient(135deg,#DCE8F5,#F3EDE2)'],
]
function presetSpec(kind:string):Spec{
  const s=defaultSpec()
  if(kind==='compact'){ s.plot={...s.plot,length_ft:30,width_ft:20,setback_front_ft:3,setback_rear_ft:2,setback_left_ft:1.5,setback_right_ft:1.5}
    s.budget={...s.budget,amount:4500000,floors:2,cost_per_sqft:2000}
    s.floors=[{name:'Ground Floor',rooms:[{type:'living',count:1},{type:'kitchen',count:1},{type:'bedroom',count:1},{type:'bathroom',count:1},{type:'staircase',count:1}]},
              {name:'First Floor',rooms:[{type:'master_bedroom',count:1},{type:'attached_bathroom',count:1},{type:'balcony',count:1},{type:'staircase',count:1}]}] }
  if(kind==='3bhk'){ s.plot={...s.plot,length_ft:40,width_ft:30}; s.budget={...s.budget,amount:6500000,floors:2}
    s.floors=[{name:'Ground Floor',rooms:[{type:'living',count:1},{type:'kitchen',count:1},{type:'dining',count:1},{type:'bedroom',count:1},{type:'bathroom',count:1},{type:'staircase',count:1},{type:'utility',count:1}]},
              {name:'First Floor',rooms:[{type:'master_bedroom',count:1},{type:'attached_bathroom',count:1},{type:'bedroom',count:1},{type:'bathroom',count:1},{type:'balcony',count:1},{type:'family',count:1}]}] }
  if(kind==='duplex'){ s.plot={...s.plot,length_ft:60,width_ft:40}; s.budget={...s.budget,amount:11000000,floors:2,cost_per_sqft:2400,quality:'Premium'}; s.preferences={...s.preferences,style:'Duplex'} }
  return s
}
const roleOf=(p:Project|null)=> ((p as any)?.role || (p as any)?.my_role || 'owner') as string

export default function App(){
  const [user,setUser]=useState<User|null>(null); const [booting,setBooting]=useState(true)
  const [demo,setDemo]=useState<boolean|null>(null)
  const [projects,setProjects]=useState<Project[]>([]); const [loading,setLoading]=useState(false); const [loadErr,setLoadErr]=useState('')
  const [view,setView]=useState<'dashboard'|'wizard'|'studio'>('dashboard')
  const [current,setCurrent]=useState<Project|null>(null)
  const [result,setResult]=useState<GenResult|null>(null)
  const [toast,setToast]=useState('')
  const notify=(m:string)=>{setToast(m); setTimeout(()=>setToast(''),4200)}

  useEffect(()=>api.onDemoChange(setDemo),[])
  useEffect(()=>{ api.me().then(u=>{setUser(u); setBooting(false)}).catch(()=>setBooting(false)) },[])
  const load=useCallback(async()=>{
    setLoading(true); setLoadErr('')
    try{ let list=await api.listProjects()
      if(!list.length && api.isDemo()){ api.seedSample(); list=await api.listProjects() }
      setProjects(list)
    }catch(e:any){ setLoadErr(e.message||'Could not load projects') }
    finally{setLoading(false)}
  },[])
  useEffect(()=>{ if(user) load() },[user,load])

  const openProject=async(p:Project)=>{
    setCurrent(p)
    if(p.result?.plan) setResult(p.result)
    else if(p.plan) setResult({plan:p.plan,...estimateLocal(p.spec,p.plan.total_builtup_sqft)})
    else { // generate a concept so studio is never empty
      try{ const r=await api.generate(p.id,p.spec,'balanced'); setResult(r); api.saveLocalVersion(p.id,r,'Balanced concept') }
      catch{ setResult(generateLocal(p.spec)) }
    }
    setView('studio')
  }
  const persistCurrent=async(patch:Partial<Project>,res?:GenResult)=>{
    if(!current) return
    const updated={...current,...patch,...(res?{result:res,plan:res.plan}:{})}
    setCurrent(updated); setProjects(ps=>ps.map(x=>x.id===updated.id?updated:x))
    try{ await api.updateProject(current.id,{...patch,...(api.isDemo()&&res?{result:res,plan:res.plan}:{})} as any) }catch{/* demo already handled / keep local state */}
  }

  if(booting) return <Shell demo={demo}><div className="spinner" aria-label="Loading"/></Shell>
  if(!user) return <Shell demo={demo}><Auth onAuth={(u:User)=>{setUser(u)}} notify={notify}/></Shell>

  return <Shell demo={demo} user={user} onLogout={()=>{api.logout();setUser(null);setCurrent(null);setView('dashboard')}} goHome={()=>setView('dashboard')}>
    {view==='dashboard' && <Dashboard projects={projects} loading={loading} error={loadErr} reload={load} notify={notify}
      onOpen={openProject} onNew={()=>{setCurrent(null);setView('wizard')}}
      onEdit={(p:Project)=>{setCurrent(p);setView('wizard')}}
      setProjects={setProjects}/>}
    {view==='wizard' && <Wizard initial={current} notify={notify} onCancel={()=>setView(current?'studio':'dashboard')}
      onDone={async(p:Project,res:GenResult)=>{ setProjects(ps=>{const i=ps.findIndex(x=>x.id===p.id); return i>=0?ps.map(x=>x.id===p.id?p:x):[p,...ps]}); setCurrent(p); setResult(res); setView('studio') }}/>}
    {view==='studio' && current && result && <Studio project={current} result={result} setResult={setResult} notify={notify}
      persist={persistCurrent} onEditRequirements={()=>setView('wizard')} onBack={()=>{setView('dashboard');load()}}/>}
    {view==='studio' && (!current||!result) && <div className="card empty"><p>No project selected.</p><button className="btn" onClick={()=>setView('dashboard')}>Back to dashboard</button></div>}
    {toast && <div className="toast" role="status">{toast}</div>}
  </Shell>
}

function Shell({children,demo,user,onLogout,goHome}:any){
  return <div>
    <header className="topbar">
      <button onClick={goHome} style={{background:'none',border:0,color:'#fff',textAlign:'left',padding:0}} aria-label="ARCHON home">
        <div className="logo">ARCH<span>ON</span></div><div className="tagline">Intelligent Architectural Planning &amp; Blueprint Studio</div>
      </button>
      <div className="spacer"/>
      {demo===null? <span className="pill">Studio ready</span> : demo? <span className="demo-badge" title="Backend unreachable — data is stored in this browser">● Demo mode · offline data</span>
            : <span className="live-badge">● Connected</span>}
      {user && <><span className="small">{user.name} · {user.email}</span><button className="btn ghost sm" onClick={onLogout}>Sign out</button></>}
    </header>
    <main className="container">{children}</main>
    <footer>ARCHON produces <strong>preliminary concept plans</strong> with illustrative rates — not for construction. Always verify with a licensed architect / engineer and local bye-laws.</footer>
  </div>
}

function Auth({onAuth,notify}:any){
  const [mode,setMode]=useState<'login'|'register'>('login')
  const [name,setName]=useState(''); const [email,setEmail]=useState(''); const [password,setPassword]=useState('')
  const [err,setErr]=useState(''); const [busy,setBusy]=useState(false)
  const submit=async(e:React.FormEvent)=>{ e.preventDefault(); setErr('')
    if(mode==='register'&&name.trim().length<2) return setErr('Please enter your name (at least 2 characters).')
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setErr('Enter a valid email address.')
    if(password.length<6) return setErr('Password must be at least 6 characters.')
    setBusy(true)
    try{ const u=await api.auth(mode,{name,email,password}); onAuth(u); notify(api.isDemo()?'Welcome — demo mode (backend offline, data stays in this browser).':'Welcome to ARCHON.') }
    catch(e:any){ setErr(e.message||'Authentication failed. Check your details and try again.') }
    finally{setBusy(false)}
  }
  return <div className="auth-wrap">
    <section className="auth-side">
      <h1>ARCH<span style={{color:'#E8B34B'}}>ON</span></h1>
      <p style={{color:'#D6E4F0'}}>From plot size and budget to an editable blueprint, 3D massing, cost plan and material list — in one studio.</p>
      <ul><li>✦ Interactive 2D floor plans you can drag &amp; resize</li><li>✦ 3D preview with daylight &amp; finishes</li>
      <li>✦ Cost tiers, feasibility checks &amp; materials</li><li>✦ Versions, comments &amp; collaborator invites</li></ul>
      <p className="small" style={{color:'#9FB3C8'}}>Preliminary concept plans · illustrative rates · not for construction.</p>
    </section>
    <form className="auth-form" onSubmit={submit} noValidate>
      <h2 style={{marginTop:0}}>{mode==='login'?'Sign in to your studio':'Create your studio account'}</h2>
      {mode==='register' && <label>Full name<input value={name} onChange={e=>setName(e.target.value)} autoComplete="name" placeholder="e.g. Faisal Rehman"/></label>}
      <label>Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" placeholder="you@example.com"/></label>
      <label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete={mode==='login'?'current-password':'new-password'} placeholder="At least 6 characters"/></label>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn gold" style={{width:'100%'}} disabled={busy}>{busy?'Please wait…':mode==='login'?'Sign in':'Create account'}</button>
      <div className="card" style={{background:'#FFF8EA'}}>
        <strong>Try the demo instantly</strong>
        <p className="muted small" style={{margin:'6px 0'}}>Demo account: <code>demo@archon.app</code> · any password (6+ chars). A sample project with blueprint, 3D and cost loads automatically.</p>
        <button type="button" className="btn ghost sm" onClick={()=>{setMode('login');setEmail('demo@archon.app');setPassword('demo1234')}}>Fill demo credentials</button>
      </div>
      <p className="small muted">{mode==='login'?'New to ARCHON?':'Already have an account?'}{' '}
        <button type="button" style={{background:'none',border:0,color:'var(--accent2)',fontWeight:700}} onClick={()=>{setMode(mode==='login'?'register':'login');setErr('')}}>
        {mode==='login'?'Create an account':'Sign in'}</button></p>
    </form>
  </div>
}

function Dashboard({projects,loading,error,reload,notify,onOpen,onNew,onEdit,setProjects}:any){
  const [q,setQ]=useState(''); const [status,setStatus]=useState('All'); const [sort,setSort]=useState('recent')
  const filtered=useMemo(()=>{ let l=projects.filter((p:Project)=>(status==='All'||p.status===status)&&
      (p.name+' '+p.client_name+' '+p.location).toLowerCase().includes(q.toLowerCase()))
    if(sort==='name') l=[...l].sort((a,b)=>a.name.localeCompare(b.name))
    else if(sort==='value') l=[...l].sort((a,b)=>(b.result?.cost?.total||b.spec?.budget?.amount||0)-(a.result?.cost?.total||a.spec?.budget?.amount||0))
    else l=[...l].sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at)))
    return l },[projects,q,status,sort])
  const totalValue=projects.reduce((s:number,p:Project)=>s+(p.result?.cost?.total||p.spec?.budget?.amount||0),0)
  const act=async(fn:()=>Promise<any>,msg:string)=>{ try{await fn(); notify(msg); reload()}catch(e:any){notify(e.message||'Action failed')} }
  const loadSample=async()=>{ try{
      if(api.isDemo()){ const p=api.seedSample(); notify('Sample demo project loaded.'); reload(); onOpen(p); return }
      const spec=defaultSpec(); const p=await api.createProject({name:'Sample — Courtyard Family Home (Demo)',client_name:'Demo Client',location:'Bengaluru, Karnataka',status:'Draft',spec})
      notify('Sample project created.'); reload(); onOpen(p)
    }catch(e:any){ // backend went away mid-flight: local seed still demos
      const p=api.seedSample(); notify('Sample demo project loaded (offline).'); reload(); onOpen(p) } }

  return <div>
    <section className="hero"><h1>Design your next home, blueprint-first.</h1>
      <p>Set the plot, budget and rooms — ARCHON drafts an editable concept plan with 3D massing, feasibility, cost tiers and materials. Honest labels throughout: preliminary concepts, illustrative rates.</p>
      <div className="row"><button className="btn gold" onClick={onNew}>＋ New project</button>
      <button className="btn ghost" onClick={loadSample}>Load sample project (demo)</button></div>
    </section>
    <div className="grid stats">
      {[['Total projects',projects.length],['Active',projects.filter((p:Project)=>!['Completed','Approved'].includes(p.status)).length],
        ['Completed',projects.filter((p:Project)=>p.status==='Completed').length],['Drafts',projects.filter((p:Project)=>p.status==='Draft').length],
        ['Total estimated value',fmtMoney(totalValue)]].map(([k,v])=>
        <div className="card stat" key={k as string}><span>{k}</span><b>{v}</b></div>)}
    </div>
    <div className="row" style={{marginBottom:16}}>
      <div style={{flex:'1 1 240px'}}><label>Search projects<input value={q} onChange={e=>setQ(e.target.value)} placeholder="Name, client or location…"/></label></div>
      <div style={{flex:'0 1 220px'}}><label>Status<select value={status} onChange={e=>setStatus(e.target.value)}><option>All</option>{STATUSES.map(s=><option key={s}>{s}</option>)}</select></label></div>
      <div style={{flex:'0 1 200px'}}><label>Sort by<select value={sort} onChange={e=>setSort(e.target.value)}><option value="recent">Recently updated</option><option value="name">Name</option><option value="value">Estimated value</option></select></label></div>
    </div>
    {loading && <div className="spinner" aria-label="Loading projects"/>}
    {error && <div className="card empty" role="alert"><p className="err">{error}</p><button className="btn" onClick={reload}>Retry</button></div>}
    {!loading&&!error&&!filtered.length && <div className="card empty"><h3>No projects yet</h3>
      <p>Start from a preset (20×30 2BHK, 30×40 3BHK, 40×60 duplex) or load the labelled sample.</p>
      <div className="row" style={{justifyContent:'center'}}><button className="btn gold" onClick={onNew}>Create project</button>
      <button className="btn ghost" onClick={loadSample}>Load sample (demo)</button></div></div>}
    <div className="grid projects">{filtered.map((p:Project)=>{ const viewer=roleOf(p)==='viewer'; return (
      <article className="card proj" key={p.id}>
        <div className="row between"><span className="pill gold">{p.spec?.preferences?.style||'Concept'}</span><span className="pill">{p.status}</span></div>
        <h3 style={{marginTop:10}}>{p.name}</h3>
        <p className="muted small" style={{margin:'2px 0'}}>{p.client_name||'—'} · {p.location||'Location TBD'}{viewer?' · Viewer (read-only)':''}</p>
        <p className="small">{p.spec?.plot?`${p.spec.plot.width_ft}′ × ${p.spec.plot.length_ft}′ plot · ${p.spec.floors?.length||1} floor(s)`:''}<br/>
        Budget {fmtMoney(p.spec?.budget?.amount,p.spec?.budget?.currency)} · Est. {fmtMoney(p.result?.cost?.total,p.spec?.budget?.currency)}</p>
        <p className="muted small">Updated {p.updated_at?new Date(p.updated_at).toLocaleDateString():'—'}</p>
        <label className="small">Status<select aria-label={`Status for ${p.name}`} value={p.status} disabled={viewer}
          onChange={e=>act(async()=>{ await api.updateProject(p.id,{status:e.target.value as Status}); api.audit(p.id,`Status → ${e.target.value}`)},'Status updated.')}>
          {STATUSES.map(s=><option key={s}>{s}</option>)}</select></label>
        <div className="row" style={{marginTop:12}}>
          <button className="btn sm" onClick={()=>onOpen(p)}>Open studio</button>
          <button className="btn ghost sm" disabled={viewer} onClick={()=>onEdit(p)}>Requirements</button>
          <button className="btn ghost sm" disabled={viewer} onClick={()=>act(()=>api.duplicateProject(p.id),'Project duplicated.')}>Duplicate</button>
          <button className="btn danger sm" disabled={viewer} onClick={()=>{if(confirm(`Delete “${p.name}”? This cannot be undone.`)) act(()=>api.deleteProject(p.id),'Project deleted.')}}>Delete</button>
        </div>
      </article>)})}
    </div>
  </div>
}

function Num({label,value,onChange,min,step,suffix,error}:any){
  return <label>{label}{suffix?` (${suffix})`:''}
    <input type="number" value={value} min={min} step={step||'any'} aria-invalid={!!error}
      onChange={e=>onChange(Number(e.target.value))}/>
    {error && <span className="field-err">{error}</span>}</label>
}
function Toggle({label,desc,value,onChange}:any){
  return <div className="toggle-row"><div><strong>{label}</strong>{desc&&<div className="muted small">{desc}</div>}</div>
    <button type="button" role="switch" aria-checked={value} aria-label={label} className={'switch'+(value?' on':'')} onClick={()=>onChange(!value)}/></div>
}

function Wizard({initial,notify,onCancel,onDone}:any){
  const [step,setStep]=useState(0)
  const [name,setName]=useState(initial?.name||'')
  const [client,setClient]=useState(initial?.client_name||'')
  const [location,setLocation]=useState(initial?.location||'')
  const [spec,setSpec]=useState<Spec>(initial?.spec?JSON.parse(JSON.stringify(initial.spec)):defaultSpec())
  const [errors,setErrors]=useState<Record<string,string>>({})
  const [liveEst,setLiveEst]=useState<any>(null); const [busy,setBusy]=useState(false)
  const viewer=roleOf(initial)==='viewer'
  const set=(path:string,v:any)=>setSpec((s:Spec)=>{const c=JSON.parse(JSON.stringify(s));const ks=path.split('.');let o=c;ks.slice(0,-1).forEach(k=>o=o[k]);o[ks[ks.length-1]]=v;return c})
  const plotArea=spec.plot.length_ft*spec.plot.width_ft
  const envW=spec.plot.width_ft-spec.plot.setback_left_ft-spec.plot.setback_right_ft
  const envL=spec.plot.length_ft-spec.plot.setback_front_ft-spec.plot.setback_rear_ft

  useEffect(()=>{ if(step!==1) return; const id=setTimeout(async()=>{
    try{ setLiveEst(await api.estimate(spec)) }catch{ setLiveEst(estimateLocal(spec)) }
  },450); return ()=>clearTimeout(id) },[spec,step])

  const validate=(s:number)=>{
    const e:Record<string,string>={}
    if(s===0){ if(name.trim().length<3)e.name='Give the project a name (3+ characters).'
      if(!(spec.plot.length_ft>=15))e.length='Plot length should be at least 15 ft.'
      if(!(spec.plot.width_ft>=12))e.width='Plot width should be at least 12 ft.'
      if(envW<10||envL<10)e.setback='Setbacks leave under 10 ft buildable — reduce setbacks or enlarge plot.' }
    if(s===1){ if(!(spec.budget.amount>0))e.amount='Enter a budget above zero.'
      if(!(spec.budget.cost_per_sqft>=800))e.rate='Illustrative rate looks too low — use ₹800+/sq ft or your local rate.'
      if(!(spec.budget.timeline_months>=3))e.timeline='Timeline should be at least 3 months.' }
    if(s===2){ const total=spec.floors.reduce((a,f)=>a+f.rooms.reduce((x,r)=>x+r.count,0),0)
      if(total<3)e.rooms='Add at least 3 rooms across floors.' }
    setErrors(e); return !Object.keys(e).length
  }
  const next=()=>{ if(validate(step)) setStep(Math.min(3,step+1)); else notify('Please fix the highlighted fields.') }
  const applyPreset=(kind:string,label:string)=>{ setSpec(presetSpec(kind)); if(!name) setName(label); notify(`Preset applied: ${label}. Adjust anything before generating.`) }

  const saveGenerate=async()=>{
    if(viewer) return notify('Viewer role is read-only.')
    if(!validate(0)||!validate(1)||!validate(2)) return notify('Please fix validation errors first.')
    setBusy(true)
    try{
      let p:Project
      const payload={name:name.trim(),client_name:client,location,status:'Requirements Completed' as Status,spec}
      if(initial?.id){ p={...initial,...payload}; await api.updateProject(initial.id,payload).catch(()=>{}) }
      else p=await api.createProject(payload)
      const res=await api.generate(p.id,spec,'balanced')
      api.saveLocalVersion(p.id,res,'Balanced concept'); api.audit(p.id,'Blueprint generated (balanced)')
      const done={...p,status:'Blueprint Generated' as Status,result:res,plan:res.plan}
      await api.updateProject(p.id,{status:'Blueprint Generated',...(api.isDemo()?{result:res,plan:res.plan}:{})} as any).catch(()=>{})
      notify(api.isDemo()?'Concept generated in demo mode — explore blueprint, 3D and cost.':'Concept generated.')
      onDone(done,res)
    }catch(e:any){ notify(e.message||'Could not generate. Your inputs are kept — try again.') }
    finally{setBusy(false)}
  }

  const steps=['Project & Plot','Budget & Construction','Rooms per Floor','Preferences']
  return <div>
    <div className="row between"><div><h1 style={{margin:'0 0 4px'}}>{initial?'Edit requirements':'New project'}</h1>
      <p className="muted" style={{margin:0}}>Four short steps. Sensible defaults are pre-filled — change only what matters.</p></div>
      <button className="btn ghost" onClick={onCancel}>← Back</button></div>
    {viewer && <p className="err" role="alert">You have viewer access to this project — fields are read-only.</p>}
    <div className="steps" style={{marginTop:18}}>{steps.map((s,i)=>
      <button key={s} className={'step'+(i===step?' active':i<step?' done':'')} onClick={()=>{if(i<step||validate(step))setStep(i)}}>{i+1}. {s}</button>)}</div>
    <fieldset disabled={viewer} style={{border:0,padding:0,margin:0}}>
    {step===0 && <section className="card">
      <h2>Start from a smart preset</h2>
      <div className="grid" style={{gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',marginBottom:20}}>
        <button className="preset" onClick={()=>applyPreset('compact','Compact 2BHK — 20×30')}><strong>20′ × 30′ · Compact 2BHK</strong><br/><span className="muted small">Tight urban plot, 2 floors, budget-first.</span></button>
        <button className="preset" onClick={()=>applyPreset('3bhk','Family 3BHK — 30×40')}><strong>30′ × 40′ · Family 3BHK</strong><br/><span className="muted small">Most popular Indian plot, living + dining + 3 beds.</span></button>
        <button className="preset" onClick={()=>applyPreset('duplex','4BHK Duplex — 40×60')}><strong>40′ × 60′ · 4BHK Duplex</strong><br/><span className="muted small">Premium duplex with family lounge &amp; terrace garden.</span></button>
      </div>
      <div className="form-grid">
        <label>Project name *<input value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Sharma Residence"/>
          {errors.name&&<span className="field-err">{errors.name}</span>}</label>
        <label>Client name<input value={client} onChange={e=>setClient(e.target.value)} placeholder="Client / family name"/></label>
        <label>Location<input value={location} onChange={e=>setLocation(e.target.value)} placeholder="City, state"/></label>
      </div>
      <h3>Plot</h3>
      <div className="form-grid">
        <Num label="Plot length" suffix="ft" value={spec.plot.length_ft} onChange={(v:number)=>set('plot.length_ft',v)} error={errors.length}/>
        <Num label="Plot width" suffix="ft" value={spec.plot.width_ft} onChange={(v:number)=>set('plot.width_ft',v)} error={errors.width}/>
        <label>Road direction<select value={spec.plot.road_direction} onChange={e=>set('plot.road_direction',e.target.value)}>
          {['North','East','South','West'].map(d=><option key={d}>{d}</option>)}</select></label>
        <label>Plot shape<select value={spec.plot.shape} onChange={e=>set('plot.shape',e.target.value)}>
          {['Rectangular','Square','L-shaped','Custom'].map(d=><option key={d}>{d}</option>)}</select></label>
        <Num label="Setback — front" suffix="ft" value={spec.plot.setback_front_ft} onChange={(v:number)=>set('plot.setback_front_ft',v)}/>
        <Num label="Setback — rear" suffix="ft" value={spec.plot.setback_rear_ft} onChange={(v:number)=>set('plot.setback_rear_ft',v)}/>
        <Num label="Setback — left" suffix="ft" value={spec.plot.setback_left_ft} onChange={(v:number)=>set('plot.setback_left_ft',v)}/>
        <Num label="Setback — right" suffix="ft" value={spec.plot.setback_right_ft} onChange={(v:number)=>set('plot.setback_right_ft',v)}/>
      </div>
      {errors.setback&&<p className="err">{errors.setback}</p>}
      <div className="card" style={{background:'#EFF6FB',marginTop:16}}>
        <strong>Plot area:</strong> {plotArea.toLocaleString()} sq ft ({(plotArea/435.6).toFixed(2)} cents) ·
        <strong> Buildable envelope:</strong> {envW.toFixed(1)}′ × {envL.toFixed(1)}′ = {Math.max(0,envW*envL).toLocaleString()} sq ft ·
        <strong> Coverage:</strong> {plotArea?Math.round(envW*envL/plotArea*100):0}%
        <div className="muted small">Verify setbacks, FAR/FSI and coverage against your local bye-laws before sanction.</div>
      </div>
    </section>}
    {step===1 && <section className="card"><h2>Budget &amp; construction</h2>
      <div className="form-grid">
        <Num label="Total budget" value={spec.budget.amount} onChange={(v:number)=>set('budget.amount',v)} error={errors.amount}/>
        <label>Currency<select value={spec.budget.currency} onChange={e=>set('budget.currency',e.target.value)}>
          {['INR','AED','USD','EUR','GBP'].map(c=><option key={c}>{c}</option>)}</select></label>
        <Num label="Illustrative rate" suffix={`${spec.budget.currency}/sq ft`} value={spec.budget.cost_per_sqft} onChange={(v:number)=>set('budget.cost_per_sqft',v)} error={errors.rate}/>
        <Num label="Floors planned" value={spec.budget.floors} min={1} onChange={(v:number)=>set('budget.floors',Math.max(1,Math.min(6,v||1)))}/>
        <label>Construction type<select value={spec.budget.construction_type} onChange={e=>set('budget.construction_type',e.target.value)}>
          {[['RCC','RCC Framed'],['Load Bearing','Load Bearing'],['Steel','Steel Frame'],['Other','Other (Precast / Timber / Hybrid)']].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <label>Quality tier<select value={spec.budget.quality} onChange={e=>set('budget.quality',e.target.value)}>
          {['Economy','Standard','Premium'].map(c=><option key={c}>{c}</option>)}</select></label>
        <Num label="Timeline" suffix="months" value={spec.budget.timeline_months} onChange={(v:number)=>set('budget.timeline_months',v)} error={errors.timeline}/>
      </div>
      <Toggle label="Future expansion" desc="Design structure so another floor can be added later." value={spec.budget.future_expansion} onChange={(v:boolean)=>set('budget.future_expansion',v)}/>
      <div className="card" style={{background:'#FFF8EA',marginTop:14}} aria-live="polite">
        <strong>Live feasibility</strong> <span className="muted small">(illustrative rates, updates as you type)</span>
        {liveEst? <div className="row" style={{marginTop:8,gap:26}}>
          <span>Score <b className="score-ring" style={{fontSize:'1.6rem'}}>{liveEst.feasibility?.score ?? '—'}</b>/100</span>
          <span>Estimated total <b>{fmtMoney(liveEst.cost?.total,spec.budget.currency)}</b></span>
          <span>Budget use <b>{liveEst.cost?.budget_utilization_pct ?? '—'}%</b></span>
          <span className={liveEst.cost?.total<=spec.budget.amount?'ok':'err'}>{liveEst.cost?.total<=spec.budget.amount?'Within budget ✓':'Over budget — trim area or tier'}</span>
        </div> : <p className="muted">Estimating…</p>}
      </div>
    </section>}
    {step===2 && <section className="card"><h2>Rooms per floor</h2>
      {errors.rooms&&<p className="err">{errors.rooms}</p>}
      {spec.floors.map((f,fi)=><div key={fi} style={{marginBottom:22}}>
        <div className="row between"><h3 style={{margin:0}}>{f.name}</h3>
          {spec.floors.length>1&&<button className="btn danger sm" onClick={()=>setSpec(s=>({...s,floors:s.floors.filter((_,i)=>i!==fi)}))}>Remove floor</button>}</div>
        {ROOM_TYPES.map(t=>{ const entry=f.rooms.find(r=>r.type===t); const count=entry?.count||0
          const setCount=(c:number)=>setSpec((s:Spec)=>{const cp=JSON.parse(JSON.stringify(s));const rooms=cp.floors[fi].rooms.filter((r:any)=>r.type!==t)
            if(c>0)rooms.push({type:t,count:c}); cp.floors[fi].rooms=rooms; return cp})
          return <div className="room-row" key={t}><span><strong>{labelOf(t)}</strong><br/><span className="muted small">Suggested {SUGGESTED_DIM[t]}</span></span>
            <span className="muted small">{count?`${count} × ${labelOf(t)}`:''}</span>
            <span className="stepper"><button aria-label={`Remove ${labelOf(t)} from ${f.name}`} onClick={()=>setCount(Math.max(0,count-1))}>−</button>
            <b aria-label={`${labelOf(t)} count`}>{count}</b>
            <button aria-label={`Add ${labelOf(t)} to ${f.name}`} onClick={()=>setCount(Math.min(8,count+1))}>＋</button></span></div>})}
      </div>)}
      {spec.floors.length<6&&<button className="btn ghost" onClick={()=>setSpec(s=>({...s,floors:[...s.floors,{name:['Ground Floor','First Floor','Second Floor','Third Floor','Fourth Floor','Fifth Floor'][s.floors.length]||`Floor ${s.floors.length+1}`,rooms:[{type:'bedroom',count:1},{type:'bathroom',count:1}]}]}))}>＋ Add floor</button>}
    </section>}
    {step===3 && <section className="card"><h2>Style &amp; preferences</h2>
      <div className="style-grid">{STYLES.map(([nameS,desc,grad])=>
        <button key={nameS} type="button" className={'style-card'+(spec.preferences.style===nameS?' active':'')} aria-pressed={spec.preferences.style===nameS}
          onClick={()=>set('preferences.style',nameS)}><div className="swatch" style={{background:grad}}/><strong>{nameS}</strong><div className="muted small">{desc}</div></button>)}</div>
      <div style={{marginTop:14}}>
        {([['open_kitchen','Open kitchen','Kitchen flows into dining / living'],['open_plan','Open plan living','Fewer walls, shared family space'],
           ['natural_light','Natural light first','Larger windows, light wells'],['cross_ventilation','Cross-ventilation','Openings on opposite walls'],
           ['vastu','Vastu-aware','Kitchen SE, master SW, entrance guidance'],['indoor_garden','Indoor garden','Courtyard / planter inside'],
           ['terrace_garden','Terrace garden','Green terrace with seating'],['parking','Parking','Car porch / garage space'],
           ['accessibility','Accessibility','Step-free entry, wider doors, grab bars'],['sustainable','Sustainable materials','Low-carbon, local materials'],
           ['solar','Rooftop solar','Panels + inverter space'],['rainwater','Rainwater harvesting','Recharge pit / storage']] as [string,string,string][]).map(([k,l,d])=>
          <Toggle key={k} label={l} desc={d} value={(spec.preferences as any)[k]} onChange={(v:boolean)=>set('preferences.'+k,v)}/>)}
      </div>
      <label style={{marginTop:16}}>Describe your dream house
        <textarea rows={4} value={spec.preferences.dream_house} onChange={e=>set('preferences.dream_house',e.target.value)}
          placeholder="e.g. A calm, light-filled home with a double-height living room, shaded balcony for evening tea, and a small pooja near the entrance…"/></label>
    </section>}
    </fieldset>
    <div className="row between" style={{marginTop:18}}>
      <button className="btn ghost" disabled={step===0} onClick={()=>setStep(step-1)}>← Previous</button>
      {step<3? <button className="btn" onClick={next}>Continue →</button>
        : <button className="btn gold" disabled={busy||viewer} onClick={saveGenerate}>{busy?'Generating blueprint…':'✦ Save & generate blueprint'}</button>}
    </div>
  </div>
}

function Studio({project,result,setResult,notify,persist,onEditRequirements,onBack}:any){
  const [tab,setTab]=useState<'blueprint'|'3d'|'cost'|'collab'|'history'>('blueprint')
  const [floorIdx,setFloorIdx]=useState(0)
  const [selectedId,setSelectedId]=useState<string|null>(null)
  const [variant,setVariant]=useState<'balanced'|'space'|'light'>('balanced')
  const [comparing,setComparing]=useState(false)
  const [busy,setBusy]=useState(false)
  const viewer=roleOf(project)==='viewer'
  const plan=result.plan; const floor=plan.floors[Math.min(floorIdx,plan.floors.length-1)]
  const selected:Room|null=floor?.rooms.find((r:Room)=>r.id===selectedId)||null
  const cur=project.spec?.budget?.currency||'INR'

  const applyResult=(res:GenResult,label:string)=>{ setResult(res); setSelectedId(null); setFloorIdx(0)
    api.saveLocalVersion(project.id,res,label); api.audit(project.id,label); persist({status:'Blueprint Generated'},res) }
  const regenerate=async(v:'balanced'|'space'|'light')=>{
    if(viewer) return notify('Viewer role is read-only — generation disabled.')
    setBusy(true); setVariant(v)
    try{ const res=await api.generate(project.id,project.spec,v); applyResult(res,`Regenerated — ${v} concept`); notify(`${labelOf(v)} concept generated.`) }
    catch(e:any){ notify(e.message||'Generation failed — current plan kept.') } finally{setBusy(false)} }
  const variants=useMemo(()=>comparing?(['balanced','space','light'] as const).map(v=>({v,res:generateLocal(project.spec,v)})):null,[comparing,project.spec])

  const validateRoom=(cand:Room,rooms:Room[])=>{
    if(cand.w_ft<3||cand.l_ft<3) return 'Rooms need at least 3′ × 3′.'
    if(cand.x_ft<0||cand.y_ft<0||cand.x_ft+cand.w_ft>floor.width_ft+0.01||cand.y_ft+cand.l_ft>floor.length_ft+0.01)
      return 'That would go outside the buildable envelope — reverted.'
    const hit=rooms.find(r=>r.id!==cand.id && cand.x_ft<r.x_ft+r.w_ft-0.01 && cand.x_ft+cand.w_ft>r.x_ft+0.01 && cand.y_ft<r.y_ft+r.l_ft-0.01 && cand.y_ft+cand.l_ft>r.y_ft+0.01)
    if(hit) return `Overlaps ${hit.label} — reverted. Move/resize into free space.`
    return null
  }
  const updateRooms=(rooms:Room[],msg:string)=>{
    const floors=plan.floors.map((f:any,i:number)=>i===floorIdx?{...f,rooms}:f)
    const newPlan={...plan,floors,total_builtup_sqft:Math.round(floors.reduce((s:number,f:any)=>s+f.rooms.reduce((a:number,r:Room)=>a+r.w_ft*r.l_ft,0),0))}
    const res={...result,plan:newPlan}; setResult(res); persist({},res); api.audit(project.id,msg); notify(msg)
  }
  const moveRoom=(room:Room,x:number,y:number)=>{
    const cand={...room,x_ft:x,y_ft:y}; const err=validateRoom(cand,floor.rooms)
    if(err){ notify(err); return err }
    updateRooms(floor.rooms.map((r:Room)=>r.id===room.id?cand:r),`Moved ${room.label} to ${x}′, ${y}′.`); return null
  }
  const editSelected=(patch:Partial<Room>)=>{
    if(!selected) return
    const cand={...selected,...patch}; cand.area_sqft=Math.round(cand.w_ft*cand.l_ft)
    const err=validateRoom(cand,floor.rooms); if(err){ notify(err); return }
    updateRooms(floor.rooms.map((r:Room)=>r.id===selected.id?cand:r),`Updated ${cand.label} (${cand.w_ft}′ × ${cand.l_ft}′).`)
  }
  const addRoom=(type:string)=>{
    // find a free 8x8-ish spot scanning grid
    for(let y=0;y<=floor.length_ft-6;y+=2) for(let x=0;x<=floor.width_ft-6;x+=2){
      const cand:Room={id:uid(),type,label:labelOf(type),x_ft:x,y_ft:y,w_ft:6,l_ft:6,area_sqft:36,doors:[{wall:'south',offset_ft:1.5,width_ft:3}],windows:[]}
      if(!validateRoom(cand,floor.rooms)){ updateRooms([...floor.rooms,cand],`Added ${cand.label} — drag it into place.`); setSelectedId(cand.id); return }
    }
    notify('No free 6′ × 6′ space on this floor — shrink or remove a room first.')
  }

  return <div>
    <div className="row between">
      <div><button className="btn ghost sm" onClick={onBack}>← Projects</button>
        <h1 style={{margin:'8px 0 2px'}}>{project.name}</h1>
        <p className="muted" style={{margin:0}}>{project.client_name} · {project.location} · <span className="pill">{project.status}</span>
        {viewer&&<> · <span className="pill gold">Viewer — read-only</span></>}
        {' '}· Built-up <b>{plan.total_builtup_sqft?.toLocaleString()} sq ft</b> · Coverage <b>{plan.coverage_pct}%</b> · Est. <b>{fmtMoney(result.cost?.total,cur)}</b></p></div>
      <button className="btn ghost" disabled={viewer} onClick={onEditRequirements}>Edit requirements</button>
    </div>
    <div className="tabs" role="tablist" aria-label="Studio sections">
      {([['blueprint','▦ Blueprint'],['3d','⬢ 3D Preview'],['cost','₹ Cost & Materials'],['collab','👥 Collaboration'],['history','◷ Versions & Audit']] as const).map(([k,l])=>
        <button key={k} role="tab" aria-selected={tab===k} className={'tab'+(tab===k?' active':'')} onClick={()=>setTab(k)}>{l}</button>)}
    </div>

    {tab==='blueprint' && <div>
      <div className="row" style={{marginBottom:12}}>
        {plan.floors.map((f:any,i:number)=><button key={i} className={'tab'+(i===floorIdx?' active':'')} onClick={()=>{setFloorIdx(i);setSelectedId(null)}}>{f.name}</button>)}
        <span className="spacer" style={{flex:1}}/>
        {(['balanced','space','light'] as const).map(v=>
          <button key={v} className={'btn sm '+(variant===v?'gold':'ghost')} disabled={busy||viewer} onClick={()=>regenerate(v)}>
            {v==='balanced'?'Balanced':v==='space'?'More Space':'More Light'}</button>)}
        <button className="btn ghost sm" onClick={()=>setComparing(c=>!c)}>{comparing?'Hide compare':'Compare 3 concepts'}</button>
      </div>
      {comparing&&variants&&<div className="grid" style={{gridTemplateColumns:'repeat(auto-fit,minmax(230px,1fr))',marginBottom:14}}>
        {variants.map(({v,res})=><div key={v} className={'variant'+(variant===v?' active':'')}>
          <strong>{v==='balanced'?'Balanced':v==='space'?'More Space':'More Light'}</strong>
          <p className="small muted">{v==='balanced'?'Even room sizes, safest default.':v==='space'?'Bigger living & master, compact services.':'Living/beds pushed to light & breeze.'}</p>
          <p className="small">Built-up <b>{res.plan.total_builtup_sqft.toLocaleString()} sq ft</b><br/>
          Rooms <b>{res.plan.floors.reduce((s,f)=>s+f.rooms.length,0)}</b> · Feasibility <b>{res.feasibility.score}/100</b><br/>
          Est. <b>{fmtMoney(res.cost.total,cur)}</b></p>
          <button className="btn sm" disabled={viewer||busy} onClick={()=>regenerate(v)}>Apply this concept</button>
        </div>)}
      </div>}
      {(floor.warnings?.length||plan.warnings?.length)?<div className="card" style={{background:'#FFF8EA',marginBottom:12}} role="alert">
        <strong>⚠ Design warnings</strong><ul style={{margin:'6px 0'}}>{[...(plan.warnings||[]),...(floor.warnings||[])].map((w:string,i:number)=><li key={i}>{w}</li>)}</ul></div>:null}
      <div className="studio-grid">
        <Blueprint floor={floor} projectName={project.name} selectedId={selectedId} onSelect={setSelectedId}
          onMove={moveRoom} readOnly={viewer} roadDirection={project.spec?.plot?.road_direction}/>
        <aside className="card">
          <h3 style={{marginTop:0}}>Room inspector</h3>
          {selected? <div>
            <label>Label<input value={selected.label} disabled={viewer} onChange={e=>editSelected({label:e.target.value})}/></label>
            <p className="muted small">{labelOf(selected.type)} · suggested {SUGGESTED_DIM[selected.type]||'—'} · {Math.round(selected.area_sqft)} sq ft · at {selected.x_ft}′, {selected.y_ft}′</p>
            <div className="form-grid" style={{gridTemplateColumns:'1fr 1fr'}}>
              <Num label="Width" suffix="ft" value={selected.w_ft} onChange={(v:number)=>editSelected({w_ft:v})}/>
              <Num label="Length" suffix="ft" value={selected.l_ft} onChange={(v:number)=>editSelected({l_ft:v})}/>
              <Num label="X position" suffix="ft" value={selected.x_ft} onChange={(v:number)=>editSelected({x_ft:v})}/>
              <Num label="Y position" suffix="ft" value={selected.y_ft} onChange={(v:number)=>editSelected({y_ft:v})}/>
            </div>
            <p className="muted small">Edits validate against the envelope and neighbouring rooms; invalid edits revert with a message. You can also drag the room on the plan.</p>
            <button className="btn danger sm" disabled={viewer} onClick={()=>{updateRooms(floor.rooms.filter((r:Room)=>r.id!==selected.id),`Removed ${selected.label}.`);setSelectedId(null)}}>Remove room</button>
          </div> : <p className="muted">Select a room on the plan to rename, resize or move it. Keyboard: <b>+ / −</b> zoom, <b>0</b> fit, <b>Esc</b> deselect.</p>}
          <hr style={{borderColor:'#EEF1F5'}}/>
          <h4>Add a room</h4>
          <AddRoom disabled={viewer} onAdd={addRoom}/>
          <hr style={{borderColor:'#EEF1F5'}}/>
          <h4>Export</h4>
          <div className="row">
            <button className="btn ghost sm" onClick={()=>exportSvg(project.name.replace(/\W+/g,'-')+'-'+floor.name.replace(/\W+/g,'-'))}>SVG</button>
            <button className="btn ghost sm" onClick={()=>exportPng(project.name.replace(/\W+/g,'-')+'-'+floor.name.replace(/\W+/g,'-'))}>PNG</button>
            <button className="btn ghost sm" onClick={async()=>{try{await api.exportPdf(project.id);notify('PDF downloaded.')}catch(e:any){notify(e.message)}}}>PDF (backend)</button>
          </div>
          <p className="muted small">Exports are preliminary concept drawings — not for construction.</p>
        </aside>
      </div>
    </div>}
    {tab==='3d' && <div className="card"><h2 style={{marginTop:0}}>3D massing preview</h2><React.Suspense fallback={<div className="spinner" aria-label="Loading 3D"/>}><ThreeD plan={plan}/></React.Suspense></div>}
    {tab==='cost' && <CostPanel project={project} result={result} setResult={setResult} notify={notify} viewer={viewer}/>}
    {tab==='collab' && <Collab project={project} notify={notify} viewer={viewer}/>}
    {tab==='history' && <History project={project} notify={notify} viewer={viewer}
      onRestore={(res:GenResult)=>{setResult(res);persist({},res);setTab('blueprint');notify('Version restored.')}}/>}
  </div>
}
function AddRoom({onAdd,disabled}:any){
  const [t,setT]=useState('bedroom')
  return <div className="row"><div style={{flex:1}}><label>Room type<select value={t} onChange={e=>setT(e.target.value)} disabled={disabled}>
    {ROOM_TYPES.map(x=><option key={x} value={x}>{labelOf(x)}</option>)}</select></label></div>
    <button className="btn sm" disabled={disabled} onClick={()=>onAdd(t)}>＋ Add</button></div>
}

function CostPanel({project,result,setResult,notify,viewer}:any){
  const cur=project.spec?.budget?.currency||'INR'
  const [rate,setRate]=useState(project.spec?.budget?.cost_per_sqft||2200)
  const [mult,setMult]=useState(1); const [busy,setBusy]=useState(false)
  const cost=result.cost||{}; const cats=cost.categories||[]
  const max=Math.max(1,...cats.map((c:any)=>c.amount||0))
  const rerun=async()=>{
    if(viewer) return notify('Viewer role is read-only.')
    if(!(rate>=500)) return notify('Rate looks too low — enter at least 500 per sq ft.')
    setBusy(true)
    const spec=JSON.parse(JSON.stringify(project.spec)); spec.budget.cost_per_sqft=Math.round(rate*mult)
    try{ const est=await api.estimate(spec,{cost_per_sqft:spec.budget.cost_per_sqft})
      setResult({...result,feasibility:est.feasibility||result.feasibility,cost:est.cost||result.cost,
        materials:est.materials||result.materials,recommendations:est.recommendations||result.recommendations})
      api.audit(project.id,`Estimate re-run at ${spec.budget.cost_per_sqft}/sq ft`); notify('Estimate updated with your rates (illustrative).')
    }catch(e:any){ notify(e.message||'Estimate failed.') } finally{setBusy(false)} }
  return <div className="grid" style={{gridTemplateColumns:'repeat(auto-fit,minmax(340px,1fr))',alignItems:'start'}}>
    <section className="card"><h2 style={{marginTop:0}}>Cost plan <span className="muted small">(illustrative rates)</span></h2>
      <p>Total <b style={{fontSize:'1.5rem'}}>{fmtMoney(cost.total,cur)}</b> · {fmtMoney(cost.per_sqft,cur)}/sq ft
      {cost.contingency?<> · contingency {fmtMoney(cost.contingency,cur)}</>:null}</p>
      <label>Budget utilisation — {cost.budget_utilization_pct ?? '—'}% of {fmtMoney(project.spec?.budget?.amount,cur)}</label>
      <div className="gauge" role="img" aria-label={`Budget utilisation ${cost.budget_utilization_pct||0} percent`}>
        <i style={{width:Math.min(100,cost.budget_utilization_pct||0)+'%'}}/></div>
      <h3>By category</h3>
      {cats.length?cats.map((c:any)=><div className="bar-row" key={c.name||c.label||c.key}><span>{c.name||c.label||c.key}</span>
        <span className="bar"><i style={{width:(c.amount/max*100)+'%'}}/></span><b>{fmtMoney(c.amount,cur)}</b></div>)
        :<p className="muted">No category breakdown returned.</p>}
      {cost.floor_wise?.length?<><h3>Floor-wise</h3><table><tbody>
        {cost.floor_wise.map((f:any,i:number)=><tr key={i}><td>{f.floor}</td><td><b>{fmtMoney(f.amount,cur)}</b></td></tr>)}</tbody></table></>:null}
      {cost.tiers&&<><h3>Finish tiers</h3><div className="grid" style={{gridTemplateColumns:'repeat(3,1fr)'}}>
        {Object.entries(cost.tiers).map(([k,v]:any)=><div className="variant" key={k}><strong>{k}</strong><br/>{fmtMoney(v,cur)}</div>)}</div></>}
      <h3>Adjust rates &amp; re-estimate</h3>
      <div className="form-grid" style={{gridTemplateColumns:'1fr 1fr'}}>
        <Num label="Base rate" suffix={`${cur}/sq ft`} value={rate} onChange={setRate}/>
        <Num label="Multiplier" suffix="×" value={mult} step={0.05} onChange={setMult}/>
      </div>
      <button className="btn" style={{marginTop:12}} disabled={busy||viewer} onClick={rerun}>{busy?'Estimating…':'Re-run estimate'}</button>
    </section>
    <section className="card"><h2 style={{marginTop:0}}>Feasibility <span className="score-ring">{result.feasibility?.score ?? '—'}</span><span className="muted">/100</span></h2>
      {(result.feasibility?.checks||[]).map((c:any,i:number)=><div className="check" key={i}>
        <span className={'dot '+c.status}>{c.status==='pass'?'✓':c.status==='warn'?'!':'✕'}</span>
        <div><strong>{c.name}</strong><div className="muted small">{c.message}</div></div></div>)}
      <h3>Recommendations</h3><ul>{(result.recommendations||[]).map((r:string,i:number)=><li key={i} style={{marginBottom:7}}>{r}</li>)}</ul>
    </section>
    <section className="card"><h2 style={{marginTop:0}}>Materials <span className="muted small">(thumb-rule quantities)</span></h2>
      {result.materials?.items?.length?<table><thead><tr><th>Material</th><th>Quantity</th><th>Unit</th></tr></thead><tbody>
        {result.materials.items.map((m:any,i:number)=><tr key={i}><td>{m.name||m.label||m.key}</td><td><b>{Number(m.quantity).toLocaleString()}</b></td><td>{m.unit}</td></tr>)}
        </tbody></table>:<p className="muted">No materials returned.</p>}
      <h3>Assumptions</h3><ul className="muted small">{(result.materials?.assumptions||[]).map((a:string,i:number)=><li key={i}>{a}</li>)}</ul>
    </section>
  </div>
}

function Collab({project,notify,viewer}:any){
  const [invites,setInvites]=useState<any[]>([]); const [comments,setComments]=useState<any[]>([])
  const [email,setEmail]=useState(''); const [role,setRole]=useState('editor'); const [body,setBody]=useState('')
  const [loading,setLoading]=useState(true); const [err,setErr]=useState('')
  const load=useCallback(async()=>{ setLoading(true); setErr('')
    try{ setInvites(await api.listInvites(project.id)); setComments(await api.listComments(project.id)) }
    catch(e:any){ setErr(e.message||'Could not load collaboration data.') } finally{setLoading(false)} },[project.id])
  useEffect(()=>{load()},[load])
  return <div className="grid" style={{gridTemplateColumns:'repeat(auto-fit,minmax(320px,1fr))',alignItems:'start'}}>
    <section className="card"><h2 style={{marginTop:0}}>Invite collaborators</h2>
      <p className="muted small">Viewers get a read-only studio (edit / generate / delete disabled). Editors can modify the concept.</p>
      <div className="form-grid" style={{gridTemplateColumns:'1.6fr 1fr'}}>
        <label>Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="architect@studio.com"/></label>
        <label>Role<select value={role} onChange={e=>setRole(e.target.value)}><option value="viewer">Viewer</option><option value="editor">Editor</option><option value="owner">Owner</option></select></label>
      </div>
      <button className="btn" style={{marginTop:12}} disabled={viewer} onClick={async()=>{
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return notify('Enter a valid email to invite.')
        try{ await api.addInvite(project.id,email,role); setEmail(''); notify(`Invited ${email} as ${role}.`); load() }
        catch(e:any){ notify(e.message||'Invite failed.') }}}>Send invite</button>
      {loading?<div className="spinner"/>:err?<p className="err">{err} <button className="btn ghost sm" onClick={load}>Retry</button></p>:
        invites.length?<table style={{marginTop:14}}><tbody>{invites.map((i:any,x:number)=>
          <tr key={i.id||x}><td>{i.email}</td><td><span className="pill">{i.role}</span></td></tr>)}</tbody></table>
        :<p className="muted">No invites yet.</p>}
    </section>
    <section className="card"><h2 style={{marginTop:0}}>Comments</h2>
      {loading?<div className="spinner"/>:comments.length?comments.map((c:any,x:number)=>
        <div className="comment" key={c.id||x}><strong>{c.author||c.user_name||'Collaborator'}</strong>{' '}
          <span className="muted small">{c.created_at?new Date(c.created_at).toLocaleString():''}</span><div>{c.body}</div></div>)
        :<p className="muted">No comments yet — start the conversation about this concept.</p>}
      <label style={{marginTop:12}}>Add a comment<textarea rows={3} value={body} onChange={e=>setBody(e.target.value)} placeholder="e.g. Can we widen the balcony and shift the pooja near the entrance?"/></label>
      <button className="btn" style={{marginTop:10}} onClick={async()=>{
        if(body.trim().length<2) return notify('Write a comment first.')
        try{ await api.addComment(project.id,body.trim()); setBody(''); load() }catch(e:any){ notify(e.message||'Comment failed.') }}}>Post comment</button>
    </section>
  </div>
}

function History({project,notify,viewer,onRestore}:any){
  const [versions,setVersions]=useState<any[]>([]); const [loading,setLoading]=useState(true); const [err,setErr]=useState('')
  const audit=api.getAudit(project.id)
  const load=useCallback(async()=>{ setLoading(true); setErr('')
    try{ setVersions(await api.listVersions(project.id)) }catch(e:any){ setErr(e.message||'Could not load versions.') }
    finally{setLoading(false)} },[project.id])
  useEffect(()=>{load()},[load])
  return <div className="grid" style={{gridTemplateColumns:'repeat(auto-fit,minmax(320px,1fr))',alignItems:'start'}}>
    <section className="card"><h2 style={{marginTop:0}}>Version history</h2>
      {loading?<div className="spinner"/>:err?<p className="err">{err} <button className="btn ghost sm" onClick={load}>Retry</button></p>:
       versions.length?versions.map((v:any)=><div className="comment" key={v.id}>
        <strong>{v.label||'Concept version'}</strong><div className="muted small">{v.created_at?new Date(v.created_at).toLocaleString():''}
        {v.result?.plan?` · ${v.result.plan.total_builtup_sqft?.toLocaleString()} sq ft · ${fmtMoney(v.result.cost?.total)}`:''}</div>
        <button className="btn ghost sm" disabled={viewer} style={{marginTop:6}} onClick={async()=>{
          try{ const r=await api.restoreVersion(project.id,v.id)
            const res=r?.result||r?.plan? (r.result||{plan:r.plan,...estimateLocal(project.spec)}): v.result
            if(res?.plan) onRestore(res); else notify('That version has no restorable plan payload.')
          }catch(e:any){ notify(e.message||'Restore failed.') }}}>Restore this version</button></div>)
       :<p className="muted">No saved versions yet — generate a concept and it will appear here.</p>}
    </section>
    <section className="card"><h2 style={{marginTop:0}}>Audit trail</h2>
      <p className="muted small">Local activity log for this workspace (server audit shown when the backend provides it).</p>
      {audit.length?audit.map((a:any)=><div className="comment" key={a.id}><div>{a.action}</div>
        <div className="muted small">{new Date(a.at).toLocaleString()} · {a.by}</div></div>)
        :<p className="muted">No activity recorded yet.</p>}
    </section>
  </div>
}
