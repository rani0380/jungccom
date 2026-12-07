import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {cloud,getRecord,localGet} from './storage';
import data from './study-data.json';
import type {Item} from './Grading';

pdfjs.GlobalWorkerOptions.workerSrc=workerUrl;
type Exam=(typeof data)[number];type Paper=Exam['papers'][number];
export type AiResult={no:string;mark:'right'|'partial'|'wrong';earned:number;feedback:string};
const MAX_REF_PAGES=8;

async function renderPages(fileKey:string,pages:number[],what:string){
 const file=await localGet<File>('files',fileKey);
 if(!file)throw new Error(`${what} PDF가 이 기기에 없어요. 먼저 화면에서 ${what}를 한 번 열어주세요.`);
 const doc=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;
 const out:string[]=[];
 for(const n of pages){
  const page=await doc.getPage(n);const base=page.getViewport({scale:1});const viewport=page.getViewport({scale:Math.min(2,1400/base.width)});
  const canvas=document.createElement('canvas');canvas.width=Math.round(viewport.width);canvas.height=Math.round(viewport.height);
  await page.render({canvas,viewport}).promise;
  out.push(canvas.toDataURL('image/jpeg',0.72).split(',')[1]);
 }
 void doc.destroy();
 return out;
}

export function pickReference(exam:Exam){
 const refs=exam.references;
 return refs.find(r=>r.label.includes('모범')||r.label.includes('정답'))||refs.find(r=>r.pages.length<=MAX_REF_PAGES)||null;
}

export async function runAiGrade(exam:Exam,paper:Paper,uid:string,items:Item[],onStep:(s:string)=>void){
 if(!cloud)throw new Error('저장 서비스가 연결되지 않았어요.');
 const {data:session}=await cloud.auth.getSession();
 if(!session.session)throw new Error('AI 채점은 로그인한 뒤 쓸 수 있어요.');
 onStep('내 답안 모으는 중…');
 const answers:string[]=[];
 for(const p of paper.pages){const {record}=await getRecord(uid,`${exam.id}:${paper.id}:${p.page}`);if(record?.answer.trim())answers.push(`[문제지 원본 ${p.page}쪽에 쓴 답안]\n${record.answer.trim()}`)}
 if(!answers.length)throw new Error('이 시험지에 작성한 답안이 없어요. 답안을 먼저 써주세요.');
 onStep('문제지 이미지 준비 중…');
 const qPages=paper.pages.map(p=>p.page);
 const questions=(await renderPages(paper.fileKey,qPages,'문제지')).map((d,i)=>({label:`문제지 ${i+1}쪽`,data:d}));
 const ref=pickReference(exam);let references:{label:string;data:string}[]=[];
 if(ref){onStep('모범답안 이미지 준비 중…');const rp=ref.pages.slice(0,MAX_REF_PAGES).map(p=>p.page);references=(await renderPages(ref.fileKey,rp,'모범답안')).map((d,i)=>({label:`${ref.label} ${i+1}쪽`,data:d}))}
 onStep('Claude가 채점하는 중… (1분 정도 걸려요)');
 const {data:res,error}=await cloud.functions.invoke('ai-grade',{body:{title:`${exam.title} ${paper.label}`,items:items.map(i=>({no:i.no,points:i.points})),answer:answers.join('\n\n'),questions,references}});
 if(error){let msg=error.message;try{const j=await (error as any).context?.json?.();if(j?.error)msg=j.error}catch{}throw new Error(msg)}
 if(res?.error)throw new Error(res.error);
 return {results:(res.results||[]) as AiResult[],overall:String(res.overall||''),usedReference:ref?.label||null};
}
