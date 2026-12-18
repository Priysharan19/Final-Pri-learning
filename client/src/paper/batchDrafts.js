// The same sealed, profile-scoped store as photo and ink drafts. Only the
// bounded page rasters, mapping and the student's own reading are retained.
// Never an answer key or grade. No plaintext localStorage and no migration.
import { put, getFresh, del } from '../local/idb.js';
import { INK_DRAFT_STORE, inkDraftProfileId } from '../local/inkDrafts.js';
import { MAX_BATCH_PAGES } from './batchPages.js';
import { MAX_PHOTO_BYTES, dataUrlBytes } from '../ink/photoRaster.js';
const MAX_AGE = 21*86400000;
const idFor = (pid,id) => pid+':paper-batch:'+id;
const attemptOk = id => /^[0-9a-f-]{36}$/.test(String(id || ''));
const partOk = id => /^q\d{1,2}[a-z]?(-[ivx]+)?$/.test(String(id || ''));
const text = value => typeof value==='string' ? value.slice(0,12000) : '';
export function cleanBatchDraft(draft) {
  if (!Array.isArray(draft?.pages) || !draft.pages.length || draft.pages.length>MAX_BATCH_PAGES) return null;
  const pages=[], mapping={}, readings={};
  for (const p of draft.pages) {
    const image=p?.prepared?.dataUrl;
    if (!Number.isInteger(p?.number)||p.number<1||p.number>MAX_BATCH_PAGES||p.id!==String(p.number)||pages.some(x=>x.id===p.id)||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image||'')||dataUrlBytes(image)>MAX_PHOTO_BYTES||!Number.isFinite(p.prepared.width)||!Number.isFinite(p.prepared.height)||p.prepared.width<1||p.prepared.height<1||p.prepared.width>1800||p.prepared.height>1800) return null;
    if(draft.readings?.[p.id]?.kept===true)continue;
    pages.push({id:p.id,number:p.number,prepared:{dataUrl:image,bytes:dataUrlBytes(image),width:p.prepared.width,height:p.prepared.height,quality:Number(p.prepared.quality)||.85}});
    const dest=draft.mapping?.[p.id];
    if(partOk(dest))mapping[p.id]=dest;
    const r=draft.readings?.[p.id];
    if(Array.isArray(r?.reading)&&r.reading.length&&r.reading.length<=80){
      readings[p.id]={reading:r.reading.map(text),text:text(r.text),working:text(r.working)};
    }
  }
  return pages.length?{pages,mapping,readings,confirmed:draft.confirmed===true}:null;
}
export async function readBatchDraft(attemptId,pid=inkDraftProfileId()) {
  if(!attemptOk(attemptId)||!pid||pid==='anon')return null;
  const id=idFor(pid,attemptId);
  const row=await getFresh(INK_DRAFT_STORE,id);
  if(!row||row.kind!=='paper-batch'||row.pid!==pid||row.attemptId!==attemptId)return null;
  if(!row.savedAt||Date.now()-row.savedAt>MAX_AGE){await del(INK_DRAFT_STORE,id);return null;}
  return cleanBatchDraft(row.draft);
}
export async function writeBatchDraft(attemptId,pid,draft) {
  if(!attemptOk(attemptId)||!pid||pid==='anon'||inkDraftProfileId()!==pid)return false;
  const id=idFor(pid,attemptId);
  const value=cleanBatchDraft(draft);
  if(!value)return false;
  await put(INK_DRAFT_STORE,{id,pid,kind:'paper-batch',attemptId,savedAt:Date.now(),draft:value});
  const restored=await readBatchDraft(attemptId,pid);
  return inkDraftProfileId()===pid&&JSON.stringify(restored)===JSON.stringify(value);
}
export async function clearBatchDraft(attemptId,pid) {
  if(!attemptOk(attemptId)||!pid||pid==='anon'||inkDraftProfileId()!==pid)return false;
  const id=idFor(pid,attemptId);
  await del(INK_DRAFT_STORE,id);
  return !(await getFresh(INK_DRAFT_STORE,id));
}
