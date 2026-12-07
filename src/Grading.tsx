import {useEffect,useRef,useState} from 'react';
import {Check,ClipboardCheck,Minus,Plus,Sparkles,Trash2,X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {cloud,getRecord,localGet,localKeys,saveRecord} from './storage';
import data from './study-data.json';
import {runAiGrade} from './aiGrade';

export type Mark=''|'right'|'partial'|'wrong';
export type Item={no:string;points:number;mark:Mark;earned?:number;subject:string;ai?:{mark:Exclude<Mark,''>;earned:number;feedback:string}};
export type Grade={items:Item[];history:{at:string;score:number;total:number}[];aiOverall?:string};
type Exam=(typeof data)[number];type Paper=Exam['papers'][number];

export const gradeSubjects=[
 {id:'',label:'과목 미지정'},{id:'pedagogy',label:'정보교과교육론'},{id:'arch',label:'컴퓨터구조'},{id:'os',label:'운영체제'},{id:'db',label:'데이터베이스'},{id:'net',label:'네트워크'},{id:'ds',label:'자료구조'},{id:'algo',label:'알고리즘'},{id:'prog',label:'프로그래밍'},{id:'ai',label:'인공지능'},{id:'theory',label:'이산수학·계산이론'},{id:'edu',label:'교육학'}];
const subjectLabel=(id:string)=>gradeSubjects.find(s=>s.id===id)?.label||'과목 미지정';

export function defaultItems(exam:Exam,paper:Paper):Item[]{
 if(exam.category==='education')return [{no:'내용',points:15,mark:'',subject:'edu'},{no:'구성·표현',points:5,mark:'',subject:'edu'}];
 const isB=/B/.test(paper.label);const count=isB?11:12;const two=isB?2:4;
 return Array.from({length:count},(_,i)=>({no:String(i+1),points:i<two?2:4,mark:'' as Mark,subject:''}));
}
export const earnedOf=(it:Item)=>it.mark==='right'?it.points:it.mark==='partial'?(it.earned??it.points/2):0;
export const gradeKey=(examId:string,paperId:string)=>`grade:${examId}:${paperId}`;
export function parseGrade(text:string|undefined):Grade|null{try{const g=JSON.parse(text||'');return Array.isArray(g?.items)?{items:g.items,history:Array.isArray(g.history)?g.history:[],aiOverall:typeof g.aiOverall==='string'?g.aiOverall:undefined}:null}catch{return null}}
function summary(items:Item[]){const w=items.filter(i=>i.mark==='wrong').map(i=>i.no);const p=items.filter(i=>i.mark==='partial').map(i=>i.no);return [w.length?`틀림 ${w.join('·')}`:'',p.length?`부분 ${p.join('·')}`:''].filter(Boolean).join(' / ')}

export default function Grading({exam,paper,uid,signedIn,onClose}:{exam:Exam;paper:Paper;uid:string;signedIn:boolean;onClose:()=>void}){
 const [aiBusy,setAiBusy]=useState('');const [aiError,setAiError]=useState('');
 const key=gradeKey(exam.id,paper.id);
 const [grade,setGrade]=useState<Grade|null>(null);const [state,setState]=useState('불러오는 중…');const [editing,setEditing]=useState(false);
 const dirty=useRef(false);const latest=useRef<Grade|null>(null);
 useEffect(()=>{let alive=true;setGrade(null);dirty.current=false;setState('불러오는 중…');getRecord(uid,key).then(({record})=>{if(!alive)return;const g=parseGrade(record?.answer)||{items:defaultItems(exam,paper),history:[]};latest.current=g;setGrade(g);setState(record?'저장된 채점을 불러왔어요':'배점은 기본 구성이에요. 실제 시험지와 다르면 ‘문항 편집’에서 고쳐주세요.')}).catch(()=>{if(alive){const g={items:defaultItems(exam,paper),history:[]};latest.current=g;setGrade(g);setState('저장 공간을 열지 못했어요')}});return()=>{alive=false}},[uid,key]);
 async function persist(g:Grade){const s=summary(g.items);try{const synced=await saveRecord(uid,key,{answer:JSON.stringify(g),notes:s,status:s?'review':g.items.every(i=>i.mark)?'done':'new',updated_at:new Date().toISOString()});dirty.current=false;setState(synced?'계정에 저장됨':'이 기기에 저장됨')}catch{setState('동기화 실패 · 이 기기에는 보관됨')}}
 useEffect(()=>{if(!grade||!dirty.current)return;setState('저장 대기 중…');const t=setTimeout(()=>void persist(grade),700);return()=>clearTimeout(t)},[grade]);
 useEffect(()=>()=>{if(dirty.current&&latest.current)void persist(latest.current)},[key]);
 function update(fn:(g:Grade)=>Grade){setGrade(g=>{if(!g)return g;const n=fn(g);latest.current=n;dirty.current=true;return n})}
 const setItem=(i:number,patch:Partial<Item>)=>update(g=>({...g,items:g.items.map((it,j)=>j===i?{...it,...patch}:it)}));
 async function askAi(){if(!grade||aiBusy)return;setAiError('');setAiBusy('준비 중…');try{const r=await runAiGrade(exam,paper,uid,grade.items,setAiBusy);const by=new Map(r.results.map(x=>[x.no,x]));update(g=>({...g,aiOverall:(r.usedReference?'':'모범답안 없이 채점했어요. ')+r.overall,items:g.items.map(it=>{const a=by.get(it.no);return a?{...it,ai:{mark:a.mark,earned:a.earned,feedback:a.feedback}}:it})}))}catch(e:any){setAiError(e?.message||'AI 채점에 실패했어요.')}finally{setAiBusy('')}}
 const applyAi=()=>update(g=>({...g,items:g.items.map(it=>it.ai?{...it,mark:it.ai.mark,earned:it.ai.mark==='partial'?it.ai.earned:undefined}:it)}));
 const markName={right:'맞음',partial:'부분',wrong:'틀림'};
 if(!grade)return <section className="grade-panel"><p className="loading">{state}</p></section>;
 const total=grade.items.reduce((s,i)=>s+i.points,0);const score=grade.items.reduce((s,i)=>s+earnedOf(i),0);const marked=grade.items.filter(i=>i.mark).length;
 const pct=total?Math.round(score/total*100):0;const last=grade.history[grade.history.length-1];
 return <section className="grade-panel" aria-label="자가 채점">
  <div className="panel-heading"><div><p className="eyebrow">자가 채점</p><h2>{exam.title} · {paper.label}</h2></div><Button variant="ghost" onClick={onClose}>닫기</Button></div>
  <div className="grade-score"><div><strong>{Number(score.toFixed(1))}</strong><span> / {total}점</span></div><div className="score-bar" aria-hidden><i style={{width:pct+'%'}}/></div><span className="muted">{marked}/{grade.items.length}문항 채점 · {pct}%{last?` · 지난 기록 ${last.score}/${last.total}`:''}</span></div>
  <div className="grade-tools"><Button variant={editing?'default':'outline'} onClick={()=>setEditing(!editing)}>{editing?'편집 끝내기':'문항 편집'}</Button><Button variant="outline" onClick={()=>update(g=>({...g,items:g.items.map(i=>({...i,mark:'' as Mark,earned:undefined}))}))}>표시 지우기</Button></div>
  <div className="ai-box"><Button variant="outline" className="ai-button" disabled={!!aiBusy||!signedIn} onClick={()=>void askAi()}><Sparkles size={16}/>{aiBusy?'AI 채점 중…':'AI 채점 제안 받기'}</Button>
   {!signedIn&&<p className="muted">AI 채점은 로그인한 뒤 쓸 수 있어요.</p>}{aiBusy&&<p className="muted" role="status">{aiBusy}</p>}{aiError&&<p className="drive-error" role="alert">{aiError}</p>}
   {grade.aiOverall&&<div className="ai-overall"><p>{grade.aiOverall}</p>{grade.items.some(i=>i.ai&&(i.ai.mark!==i.mark||(i.mark==='partial'&&i.ai.earned!==earnedOf(i))))&&<Button size="sm" onClick={applyAi}>AI 제안 모두 적용</Button>}</div>}
  </div>
  <ol className="grade-list">{grade.items.map((it,i)=><li key={i} className={'grade-item '+it.mark}>
   <div className="grade-row"><span className="q-no">{editing?<input aria-label="문항 이름" value={it.no} onChange={e=>setItem(i,{no:e.target.value})}/>:/^\d+$/.test(it.no)?it.no+'번':it.no}</span>
    {editing?<label className="pts-edit"><input type="number" min={0} step={0.5} aria-label={`${it.no} 배점`} value={it.points} onChange={e=>setItem(i,{points:Math.max(0,Number(e.target.value)||0)})}/>점</label>:<span className="pts">{it.points}점</span>}
    <div className="mark-buttons" role="group" aria-label={`${it.no} 채점`}>
     <button type="button" className={it.mark==='right'?'on right':''} aria-pressed={it.mark==='right'} onClick={()=>setItem(i,{mark:it.mark==='right'?'':'right'})}><Check size={15}/>맞음</button>
     <button type="button" className={it.mark==='partial'?'on partial':''} aria-pressed={it.mark==='partial'} onClick={()=>setItem(i,{mark:it.mark==='partial'?'':'partial'})}><Minus size={15}/>부분</button>
     <button type="button" className={it.mark==='wrong'?'on wrong':''} aria-pressed={it.mark==='wrong'} onClick={()=>setItem(i,{mark:it.mark==='wrong'?'':'wrong'})}><X size={15}/>틀림</button>
    </div>
    {editing&&<button type="button" className="icon-btn" aria-label={`${it.no} 삭제`} onClick={()=>update(g=>({...g,items:g.items.filter((_,j)=>j!==i)}))}><Trash2 size={15}/></button>}
   </div>
   {it.ai&&<div className={'ai-suggest '+it.ai.mark}><span><Sparkles size={13}/> AI: {markName[it.ai.mark]} {it.ai.earned}/{it.points}</span>{it.ai.mark!==it.mark&&<button type="button" onClick={()=>setItem(i,{mark:it.ai!.mark,earned:it.ai!.mark==='partial'?it.ai!.earned:undefined})}>적용</button>}<p>{it.ai.feedback}</p></div>}
   {(it.mark==='partial'||exam.category!=='education')&&<div className="grade-sub">
    {it.mark==='partial'&&<label>받은 점수 <input type="number" min={0} max={it.points} step={0.5} value={it.earned??it.points/2} onChange={e=>setItem(i,{earned:Math.min(it.points,Math.max(0,Number(e.target.value)||0))})}/> / {it.points}</label>}
    {exam.category!=='education'&&<select aria-label={`${it.no} 과목`} value={it.subject} onChange={e=>setItem(i,{subject:e.target.value})}>{gradeSubjects.filter(s=>s.id!=='edu').map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select>}
   </div>}
  </li>)}</ol>
  {editing&&<Button variant="outline" className="add-item" onClick={()=>update(g=>({...g,items:[...g.items,{no:String(g.items.length+1),points:exam.category==='education'?5:4,mark:'',subject:exam.category==='education'?'edu':''}]}))}><Plus size={16}/>문항 추가</Button>}
  <Button className="record-score" disabled={!marked} onClick={()=>update(g=>({...g,history:[...g.history,{at:new Date().toISOString(),score:Number(score.toFixed(1)),total}]}))}><ClipboardCheck size={17}/>이번 점수 기록하기</Button>
  <p className="muted small-note">틀림·부분 문항이 있으면 ‘다시 볼 문제지’에 자동으로 들어가요. 과목을 지정하면 과목별 정답률에 반영돼요.</p>
  {grade.history.length>0&&<div className="history-mini"><p className="field-label">회차별 기록</p>{grade.history.slice(-5).reverse().map(h=><div key={h.at} className="hist-row"><span>{new Date(h.at).toLocaleDateString('ko-KR',{month:'numeric',day:'numeric'})}</span><div className="score-bar small"><i style={{width:(h.total?h.score/h.total*100:0)+'%'}}/></div><span>{h.score}/{h.total}</span></div>)}</div>}
  <p className="save-status" role="status">{state}</p>
 </section>;
}

type Row={key:string;grade:Grade};
export async function loadGrades(uid:string,signedIn:boolean):Promise<Row[]>{
 const rows=new Map<string,Grade>();
 const keys=(await localKeys('drafts')).filter(k=>k.startsWith(uid+':grade:'));
 for(const k of keys){const r=await localGet<{answer:string}>('drafts',k);const g=parseGrade(r?.answer);if(g)rows.set(k.slice(uid.length+1),g)}
 if(cloud&&signedIn){const {data:list}=await cloud.from('study_records').select('record_key,answer').eq('user_id',uid).like('record_key','grade:%');for(const r of list||[]){const g=parseGrade(r.answer);if(g)rows.set(r.record_key,g)}}
 return [...rows].map(([key,grade])=>({key,grade}));
}

export function GradeStats({uid,signedIn,onOpen}:{uid:string;signedIn:boolean;onOpen:(key:string)=>void}){
 const [rows,setRows]=useState<Row[]|null>(null);
 useEffect(()=>{loadGrades(uid,signedIn).then(setRows).catch(()=>setRows([]))},[uid,signedIn]);
 if(!rows)return <p>불러오는 중…</p>;
 if(!rows.length)return <p>아직 채점한 시험지가 없어요. 풀이 화면에서 ‘채점하기’를 눌러보세요.</p>;
 const bySubject=new Map<string,{got:number;all:number;n:number}>();
 for(const {grade} of rows)for(const it of grade.items){if(!it.mark)continue;const s=bySubject.get(it.subject)||{got:0,all:0,n:0};s.got+=earnedOf(it);s.all+=it.points;s.n++;bySubject.set(it.subject,s)}
 const subjects=[...bySubject].sort((a,b)=>a[1].got/a[1].all-b[1].got/b[1].all);
 const papers=rows.map(({key,grade})=>{const [,eId,pId]=key.split(':');const e=data.find(e=>e.id===eId);const p=e?.papers.find(p=>p.id===pId);const total=grade.items.reduce((s,i)=>s+i.points,0);const now=grade.items.reduce((s,i)=>s+earnedOf(i),0);return {key,title:`${e?.title||eId} · ${p?.label||pId}`,order:data.findIndex(x=>x.id===eId),grade,total,now}}).sort((a,b)=>a.order-b.order||a.title.localeCompare(b.title));
 return <div className="stats">
  <h3>과목별 정답률</h3>
  <div className="subject-bars">{subjects.map(([id,s])=>{const p=s.all?Math.round(s.got/s.all*100):0;return <div className="sbar" key={id}><span>{subjectLabel(id)}</span><div className="score-bar"><i className={p<50?'low':p<75?'mid':''} style={{width:p+'%'}}/></div><span>{p}% <small>({s.n}문항)</small></span></div>})}</div>
  <p className="muted">채점 표시한 문항 기준 · 낮은 과목부터 보여요. 문항에 과목을 지정하지 않으면 ‘과목 미지정’으로 모여요.</p>
  <h3>회차별 점수</h3>
  <div className="paper-scores">{papers.map(p=><button type="button" key={p.key} className="pscore" onClick={()=>onOpen(p.key)}><strong>{p.title}</strong><span className="muted">현재 {Number(p.now.toFixed(1))}/{p.total}점</span><div className="hist-dots">{p.grade.history.length?p.grade.history.map(h=><span key={h.at} title={new Date(h.at).toLocaleString('ko-KR')}><i style={{height:Math.max(4,(h.total?h.score/h.total:0)*44)+'px'}}/>{h.score}</span>):<span className="muted">기록 없음</span>}</div></button>)}</div>
 </div>;
}
