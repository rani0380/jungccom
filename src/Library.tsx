import {useEffect,useMemo,useRef,useState} from 'react';
import {Check,ChevronLeft,ChevronRight,FolderOpen,Link2,RotateCcw,Search,X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import PdfViewer from './PdfViewer';
import lib from './library-data.json';
import {driveEnabled,loadGoogle,savedToken,signIn} from './drive';
import {cloud,localGet,localKeys,localPut,saveRecord,getRecord,RecordData} from './storage';

type Item=(typeof lib.items)[number];
type Status=RecordData['status'];
const statusLabel:Record<Status,string>={new:'시작 전',review:'다시 보기',done:'완료'};
const subjectLabel=Object.fromEntries(lib.subjects.map(s=>[s.id,s.label]));
const typeLabel=Object.fromEntries(lib.types.map(t=>[t.id,t.label]));
const keyOf=(it:Item)=>'lib:'+it.id;
const fresh=():RecordData=>({answer:'',notes:'',status:'new',updated_at:new Date().toISOString()});

export default function Library({user}:{user:any}){
 const uid=user?.id||'guest';
 const [subject,setSubject]=useState('all');const [type,setType]=useState('all');const [query,setQuery]=useState('');
 const [onlyReview,setOnlyReview]=useState(false);const [onlyMissing,setOnlyMissing]=useState(false);
 const [linked,setLinked]=useState<Set<string>>(new Set());const [statuses,setStatuses]=useState<Record<string,Status>>({});
 const [importMsg,setImportMsg]=useState('');const [open,setOpen]=useState<Item|null>(null);
 const [driveOn,setDriveOn]=useState(()=>!!savedToken());
 useEffect(()=>{void loadGoogle().catch(()=>{})},[]);
 const multi=useRef<HTMLInputElement>(null);const folder=useRef<HTMLInputElement>(null);

 const refreshLinked=()=>localKeys('files').then(k=>setLinked(new Set(k))).catch(()=>{});
 useEffect(()=>{refreshLinked()},[]);
 useEffect(()=>{let alive=true;(async()=>{
  const map:Record<string,{status:Status;updated_at:string}>={};
  await Promise.all(lib.items.map(async it=>{const d=await localGet<RecordData>('drafts',uid+':'+keyOf(it)).catch(()=>undefined);if(d)map[it.id]=d}));
  if(cloud&&user){const {data}=await cloud.from('study_records').select('record_key,status,updated_at').eq('user_id',user.id).like('record_key','lib:%');
   for(const r of data||[]){const id=r.record_key.slice(4);if(!map[id]||r.updated_at>map[id].updated_at)map[id]=r}}
  if(alive)setStatuses(Object.fromEntries(Object.entries(map).map(([k,v])=>[k,v.status])));
 })();return()=>{alive=false}},[uid]);

 async function importFiles(list:FileList|null){
  if(!list?.length)return;const byName=new Map<string,Item>(lib.items.flatMap(it=>[[it.fileName,it],...((it as any).origName?[[(it as any).origName,it]]:[])] as [string,Item][]));let ok=0,skip=0,fail=0;
  setImportMsg('연결하는 중…');
  for(const f of Array.from(list)){if(!f.name.toLowerCase().endsWith('.pdf'))continue;if(!byName.has(f.name)){skip++;continue}
   try{await localPut('files',byName.get(f.name)!.fileName,f);ok++}catch{fail++}}
  await refreshLinked();
  setImportMsg(`${ok}개 연결됨`+(skip?` · 목록에 없는 PDF ${skip}개는 건너뜀`:'')+(fail?` · ${fail}개는 저장 공간 부족으로 실패`:''));
 }

 const q=query.trim().toLowerCase();
 const filtered=useMemo(()=>lib.items.filter(it=>(subject==='all'||it.subject===subject)&&(type==='all'||it.type===type)
  &&(!q||it.title.toLowerCase().includes(q)||it.fileName.toLowerCase().includes(q))
  &&(!onlyReview||statuses[it.id]==='review')&&(!onlyMissing||!linked.has(it.fileName))),[subject,type,q,onlyReview,onlyMissing,statuses,linked]);
 const groups=useMemo(()=>{const g:Record<string,Item[]>={};for(const it of filtered)(g[it.subject]??=[]).push(it);return lib.subjects.filter(s=>g[s.id]).map(s=>({...s,items:g[s.id]}))},[filtered]);
 const count=(sid:string)=>lib.items.filter(it=>it.subject===sid).length;
 const doneCount=lib.items.filter(it=>statuses[it.id]==='done').length;
 const linkedCount=lib.items.filter(it=>linked.has(it.fileName)).length;

 if(open)return <LibraryViewer item={open} uid={uid} onClose={()=>setOpen(null)} onStatus={s=>setStatuses(m=>({...m,[open.id]:s}))} onImport={refreshLinked}/>;

 return <div className="library">
  <div className="lib-summary">
   <div><strong>{lib.items.length}</strong><span>전체 자료</span></div>
   <div><strong>{linkedCount}</strong><span>이 기기에 연결됨</span></div>
   <div><strong>{doneCount}</strong><span>완료</span></div>
   <div className="lib-import">
    <input ref={multi} type="file" multiple accept="application/pdf,.pdf" className="sr-only" aria-label="PDF 여러 개 선택" onChange={e=>{void importFiles(e.target.files);e.target.value=''}}/>
    <input ref={folder} type="file" multiple className="sr-only" aria-label="폴더 선택" {...{webkitdirectory:''} as any} onChange={e=>{void importFiles(e.target.files);e.target.value=''}}/>
    {driveEnabled&&<Button variant={driveOn?'secondary':'default'} onClick={()=>signIn().then(()=>{setDriveOn(true);setImportMsg('구글 드라이브에 연결됐어요. 자료를 누르면 드라이브에서 자동으로 열려요.')},e=>setImportMsg(e.message))}><Link2 size={16}/>{driveOn?'구글 드라이브 연결됨':'구글 드라이브 연결'}</Button>}
    <Button variant={driveEnabled?'outline':'default'} onClick={()=>folder.current?.click()}><FolderOpen size={16}/>임용 폴더 한 번에 연결</Button>
    <Button variant="outline" onClick={()=>multi.current?.click()}><Link2 size={16}/>PDF 골라서 연결</Button>
    <p className="muted" role="status">{importMsg||'파일 이름으로 목록과 자동 매칭해요. PDF는 이 브라우저에만 보관돼요.'}</p>
   </div>
  </div>

  <div className="lib-filters">
   <div className="chip-row" role="group" aria-label="과목">
    <button className={'chip '+(subject==='all'?'on':'')} onClick={()=>setSubject('all')}>전체 {lib.items.length}</button>
    {lib.subjects.map(s=><button key={s.id} className={'chip '+(subject===s.id?'on':'')} onClick={()=>setSubject(s.id)}>{s.label} {count(s.id)}</button>)}
   </div>
   <div className="chip-row" role="group" aria-label="유형">
    <button className={'chip small '+(type==='all'?'on':'')} onClick={()=>setType('all')}>모든 유형</button>
    {lib.types.map(t=><button key={t.id} className={'chip small '+(type===t.id?'on':'')} onClick={()=>setType(t.id)}>{t.label}</button>)}
   </div>
   <div className="lib-search">
    <Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="자료 이름 검색 (예: 6차, 정규화, 평가)" aria-label="자료 검색"/>
    {query&&<button className="icon-btn" aria-label="검색어 지우기" onClick={()=>setQuery('')}><X size={15}/></button>}
    <label><input type="checkbox" checked={onlyReview} onChange={e=>setOnlyReview(e.target.checked)}/>다시 보기만</label>
    <label><input type="checkbox" checked={onlyMissing} onChange={e=>setOnlyMissing(e.target.checked)}/>미연결만</label>
   </div>
  </div>

  {groups.length===0&&<p className="lib-empty">조건에 맞는 자료가 없어요.</p>}
  {groups.map(g=><section key={g.id} className="lib-group">
   <h2>{g.label} <span>{g.items.length}</span></h2>
   <ul>{g.items.map(it=>{const st=statuses[it.id]||'new';const has=linked.has(it.fileName);return <li key={it.id}>
    <button className="lib-item" onClick={()=>setOpen(it)}>
     <span className={'type-tag t-'+it.type}>{typeLabel[it.type]}</span>
     <span className="lib-title">{it.title}</span>
     <span className="lib-meta">{it.pages?`${it.pages}쪽`:'쪽수 확인 불가'} · {it.mb}MB{it.scanned?' · 스캔본':''}</span>
     <span className={'link-dot '+(has?'on':'')} title={has?'이 기기에 연결됨':'아직 연결 안 됨'}>{has?'연결됨':'미연결'}</span>
     <span className={'status-pill '+st}>{statusLabel[st]}</span>
    </button>
   </li>})}</ul>
  </section>)}
 </div>;
}

function LibraryViewer({item,uid,onClose,onStatus,onImport}:{item:Item;uid:string;onClose:()=>void;onStatus:(s:Status)=>void;onImport:()=>void}){
 const pageKey='lib-page:'+item.id;
 const [page,setPage]=useState(()=>Number(localStorage.getItem(pageKey))||1);const [total,setTotal]=useState(item.pages||0);const [version,setVersion]=useState(0);
 const [record,setRecord]=useState<RecordData>(fresh);const [loaded,setLoaded]=useState(false);const [msg,setMsg]=useState('');const [pageInput,setPageInput]=useState(String(page));
 const latest=useRef(record);const dirty=useRef(false);
 useEffect(()=>{getRecord(uid,keyOf(item)).then(({record:r})=>{const v=r||fresh();latest.current=v;setRecord(v);setLoaded(true)}).catch(()=>setLoaded(true))},[uid,item.id]);
 useEffect(()=>{localStorage.setItem(pageKey,String(page));setPageInput(String(page))},[page]);
 async function persist(patch:Partial<RecordData>){const next={...latest.current,...patch,updated_at:new Date().toISOString()};latest.current=next;setRecord(next);
  try{const synced=await saveRecord(uid,keyOf(item),next);dirty.current=false;setMsg(synced?'계정에 저장됨':'이 기기에 저장됨');if(patch.status)onStatus(patch.status)}catch{setMsg('저장 실패 · 잠시 후 다시 시도해 주세요')}}
 useEffect(()=>()=>{if(dirty.current)void saveRecord(uid,keyOf(item),latest.current).catch(()=>{})},[]);
 const go=(n:number)=>setPage(Math.min(Math.max(1,n),total||n));
 return <div className="lib-viewer">
  <div className="lib-viewer-head">
   <Button variant="ghost" onClick={onClose}><ChevronLeft size={17}/>자료실</Button>
   <div><p className="eyebrow">{subjectLabel[item.subject]} · {typeLabel[item.type]}</p><h2>{item.title}</h2></div>
  </div>
  <div className="workbench">
   <section className="paper-panel">
    <div className="page-jump">
     <Button variant="outline" disabled={page<=1} onClick={()=>go(page-1)} aria-label="이전 쪽"><ChevronLeft size={16}/></Button>
     <form onSubmit={e=>{e.preventDefault();go(Number(pageInput)||1)}}><input inputMode="numeric" value={pageInput} onChange={e=>setPageInput(e.target.value.replace(/\D/g,''))} aria-label="쪽 번호"/> / {total||'?'}쪽</form>
     <Button variant="outline" disabled={!!total&&page>=total} onClick={()=>go(page+1)} aria-label="다음 쪽"><ChevronRight size={16}/></Button>
     <span className="muted">마지막으로 본 쪽을 기억해요</span>
    </div>
    <PdfViewer fileKey={item.fileName} name={item.fileName} page={page} version={version} onImport={()=>{setVersion(v=>v+1);onImport()}} onPages={setTotal}/>
   </section>
   <section className="answer-panel">
    <div className="answer-title"><div><p className="eyebrow">학습 기록</p><h2>진도와 메모</h2></div><span className={'status-pill '+record.status}>{statusLabel[record.status]}</span></div>
    <div className="review-buttons">
     <Button disabled={!loaded} variant={record.status==='review'?'default':'outline'} onClick={()=>void persist({status:record.status==='review'?'new':'review'})}><RotateCcw size={16}/>다시 보기</Button>
     <Button disabled={!loaded} variant={record.status==='done'?'default':'outline'} onClick={()=>void persist({status:record.status==='done'?'new':'done'})}><Check size={16}/>완료</Button>
    </div>
    <label htmlFor="lib-notes" className="field-label">헷갈린 개념 · 기억할 것</label>
    <textarea id="lib-notes" className="notes-input" disabled={!loaded} maxLength={20000} value={record.notes} onChange={e=>{dirty.current=true;latest.current={...latest.current,notes:e.target.value};setRecord(latest.current);setMsg('저장 대기 중…')}} onBlur={()=>{if(dirty.current)void persist({})}} placeholder={`예) ${page}쪽: 틀린 이유 한 줄`}/>
    <p className="save-status" role="status">{msg}</p>
    <dl className="lib-info"><dt>원본 파일</dt><dd>{item.fileName}</dd><dt>원래 폴더</dt><dd>{item.folder||'임용 폴더 최상위'}</dd></dl>
   </section>
  </div>
 </div>;
}
