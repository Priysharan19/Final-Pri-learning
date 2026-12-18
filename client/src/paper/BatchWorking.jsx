// Attach and map locally, then read each explicitly confirmed page. Reuse the
// existing answer-blind reader and per-part original endpoint; never submit
// a sitting here. Kept pages are persisted by the server, not browser state.
import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../App.jsx';
import { useKitText } from '../diagrams/kitText.js';
import { PHOTO_OR_PDF_ACCEPT } from '../ink/photoIntake.js';
import { readPhotoWithCloud } from '../ink/cloudReader.js';
import { unreadablePage } from '../photo/transcript.js';
import { buildImageOriginal } from '../ink/originalWork.js';
import { MathText } from '../lib/latex.jsx';
import { answerToTex } from '../engine/answerTex.js';
import { keepPart } from './paperApi.js';
import { prepareBatch, validBatchMapping, MAX_BATCH_PAGES } from './batchPages.js';
import { writeBatchDraft, clearBatchDraft } from './batchDrafts.js';
import { inkDraftProfileId } from '../local/inkDrafts.js';

const COPY = {
  en: {
    title:'Upload working in batches', lead:'Choose one PDF or up to {n} photos. Assign one page to each unanswered written part. Nothing is sent until you ask to read a page.',
    choose:'Choose PDF or photos', opening:'Opening pages on this device…', page:'Page {n}', part:'Question {n}', select:'Choose a part', mapping:'{n} of {total} pages assigned', begin:'Confirm page mapping', cancel:'Close batch', close:'Return to paper', local:'Unkept pages remain on this device only. Keep each page to save it with the paper.',
    limit:'Choose a non-empty PDF or at most three photos, within 40 MB total.', mixed:'Choose one PDF or photos, not both.', incomplete:'The whole PDF could not be opened within the three-page limit. No pages were sent. Split or replace the file.', unreadable:'The file could not be opened. Choose a clearer file.',
    privacy:'Crop out names, faces and other private information before reading.', read:'Read this page', reading:'Reading page…', failed:'This page could not be read. No mark was recorded. Retry or return to the paper.', final:'Confirm the final answer', all:'Confirm the written answer', working:'Check the working', keep:'Keep this page', keeping:'Keeping…', kept:'Kept with its question', keepFailed:'Keeping could not be confirmed. Retry the same page. It has not been graded.', done:'All mapped pages kept. Return to the paper to review and submit.', discard:'Discard unkept pages and close', locked:'Mapping confirmed. Read and check each page before keeping it.', review:'Check the reading against the preview. Edit it if needed.', unavailable:'No unanswered written parts are available.', saving:'Saving batch on this device…', saved:'Batch saved on this device.', saveFailed:'Batch could not be saved on this device. Keep the original file.', restored:'Recovered the batch on this device. Check the page mapping before proceeding.', readAgain:'Read again', closeFailed:'Could not clear the saved batch. Try again before leaving.'
  },
  hi: {
    title:'हल के पेज एक साथ लगाएँ', lead:'एक PDF या {n} फ़ोटो चुनें। हर पेज को एक अनुत्तरित लिखित भाग से जोड़ें। पढ़ने का अनुरोध करने तक कुछ नहीं भेजा जाएगा।',
    choose:'PDF या फ़ोटो चुनें', opening:'इस डिवाइस पर पेज खुल रहे हैं…', page:'पेज {n}', part:'प्रश्न {n}', select:'भाग चुनें', mapping:'{total} में से {n} पेज जुड़े', begin:'पेजों की पुष्टि करें', cancel:'बंद करें', close:'पेपर पर लौटें', local:'असहेजे पेज केवल इस डिवाइस पर हैं। पेपर में सहेजने के लिए हर पेज रखें।',
    limit:'एक PDF या अधिकतम तीन फ़ोटो चुनें, कुल 40 MB तक।', mixed:'एक PDF या फ़ोटो चुनें, दोनों नहीं।', incomplete:'तीन पेज की सीमा में पूरी PDF नहीं खुली। कोई पेज नहीं भेजा गया। फ़ाइल बदलें।', unreadable:'फ़ाइल नहीं खुली। साफ़ फ़ाइल चुनें।',
    privacy:'पढ़ने से पहले नाम, चेहरे और निजी जानकारी काट दें।', read:'इस पेज को पढ़ें', reading:'पेज पढ़ रहे हैं…', failed:'पेज पढ़ा नहीं जा सका। अंक दर्ज नहीं हुए। फिर कोशिश करें या पेपर पर लौटें।', final:'अंतिम उत्तर की पुष्टि करें', all:'लिखित उत्तर की पुष्टि करें', working:'हल की जाँच करें', keep:'पेज सहेजें', keeping:'सहेज रहे हैं…', kept:'प्रश्न के साथ सहेजा गया', keepFailed:'सहेजने की पुष्टि नहीं हुई। इसी पेज को फिर सहेजें। अंक नहीं दिए गए हैं।', done:'सभी जुड़े पेज सहेजे गए। जाँचने और जमा करने के लिए पेपर पर लौटें।', discard:'असहेजे पेज हटाकर बंद करें', locked:'पेजों की पुष्टि हुई। हर पेज पढ़कर जाँचें और सहेजें।', review:'तस्वीर देखकर पढ़े गए हल की जाँच करें और ज़रूरत हो तो सुधारें।', unavailable:'कोई अनुत्तरित लिखित भाग उपलब्ध नहीं है।', saving:'इस डिवाइस पर सहेज रहे हैं…', saved:'बैच इस डिवाइस पर सहेजा गया।', saveFailed:'बैच इस डिवाइस पर सहेजा नहीं जा सका। मूल फ़ाइल रखें।', restored:'बैच वापस मिला। पेजों की जाँच करें।', readAgain:'फिर पढ़ें', closeFailed:'बैच हटाया नहीं जा सका। जाने से पहले फिर कोशिश करें।'
  }
};
export default function BatchWorking({ attemptId, destinations, initial, onKept, onClose }) {
  const { user } = useApp();
  const tx = useKitText(COPY);
  const allowed=new Set(destinations.map(d=>d.id));
  const [pages,setPages] = useState(initial?.pages || []);
  const [mapping,setMapping] = useState(()=>Object.fromEntries(Object.entries(initial?.mapping||{}).filter(([,id])=>allowed.has(id))));
  // A restored mapping must be explicitly re-confirmed, particularly if
  // another device has answered a previously empty part in the meantime.
  const [confirmed,setConfirmed] = useState(false);
  const [readings,setReadings] = useState(()=>Object.fromEntries(Object.entries(initial?.readings||{}).filter(([id])=>allowed.has(initial?.mapping?.[id]))));
  const [draftStatus,setDraftStatus]=useState(initial?'saved':null);
  const pid=useRef(inkDraftProfileId());
  const writes=useRef(Promise.resolve());
  const revision=useRef(0);
  const closing=useRef(false);
  const [error,setError] = useState(null);
  const [busy,setBusy] = useState(null);
  const lock = useRef(false);
  const live = useRef(true);
  const controller = useRef(null);
  useEffect(() => { live.current = true; return () => { live.current = false; controller.current?.abort(); }; }, []);
  const allKept = pages.length > 0 && pages.every(p => readings[p.id]?.kept);
  useEffect(()=>{
    if(!pages.length||closing.current)return undefined;
    const rev=++revision.current;
    const snapshot={pages,mapping,readings,confirmed};
    setDraftStatus('saving');
    const save=()=>{
      writes.current=writes.current.catch(()=>{}).then(async()=>{
        if(closing.current||rev!==revision.current)return;
        let ok=false;
        try {ok=allKept?await clearBatchDraft(attemptId,pid.current):await writeBatchDraft(attemptId,pid.current,snapshot);}catch{}
        if(live.current&&rev===revision.current)setDraftStatus(ok?(allKept?null:'saved'):'saveFailed');
      });
    };
    const timer=setTimeout(save,250);
    const hide=()=>save();
    window.addEventListener('pagehide',hide);
    return()=>{clearTimeout(timer);window.removeEventListener('pagehide',hide);};
  },[attemptId,pages,mapping,readings,confirmed,allKept]);
  async function close(){
    if(!enter('closing'))return;
    closing.current=true;revision.current++;
    try{
      await writes.current.catch(()=>{});
      if((pages.length||initial)&&!await clearBatchDraft(attemptId,pid.current))throw new Error('clear');
      if(live.current)onClose();
    }catch{closing.current=false;setError('closeFailed');exit();}
  }
  useEffect(() => {
    if (!pages.length || allKept) return undefined;
    const warn = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload',warn);
    return () => window.removeEventListener('beforeunload',warn);
  },[pages,allKept]);
  const enter = key => { if(lock.current) return false; lock.current=true; setBusy(key); return true; };
  const exit = () => { lock.current=false; if(live.current) setBusy(null); };
  const patch = (id,next) => { if(live.current) setReadings(old=>({...old,[id]:{...old[id],...next}})); };
  async function choose(e) {
    const files = Array.from(e.target.files || []);
    e.target.value='';
    if (!files.length || !enter('opening')) return;
    setError(null);
    try { const result=await prepareBatch(files); if(live.current) {setPages(result);setMapping({});setReadings({});setConfirmed(false);} }
    catch(err) { if(live.current) setError(['limit','mixed','incomplete','unreadable'].includes(err?.code)?err.code:'unreadable'); }
    finally { exit(); }
  }
  async function read(p) {
    if(!confirmed || readings[p.id]?.kept || !enter(p.id)) return;
    const dest=destinations.find(d=>d.id===mapping[p.id]);
    if(!dest) { exit();return; }
    patch(p.id,{error:null,reading:null,text:'',working:''});
    controller.current=new AbortController();
    try {
      // Exactly the bytes shown, already bounded by prepareBatch. The usual
      // consent, readiness, rate and server reader checks still run.
      const out=await readPhotoWithCloud(p.prepared.dataUrl,{user,signal:controller.current.signal,prepare:async src=>src===p.prepared.dataUrl?p.prepared:null});
      if(out?.error || out?.reason || unreadablePage(out?.transcription)) { patch(p.id,{error:'failed'});return; }
      const lines=out.transcription.lines.map(l=>String(l.text || '').trim()).filter(Boolean);
      if(!lines.length) { patch(p.id,{error:'failed'});return; }
      patch(p.id,{reading:lines,text:dest.keyed?lines.at(-1):lines.join('\n'),working:dest.keyed?lines.slice(0,-1).join('\n'):''});
    } catch { patch(p.id,{error:'failed'}); } finally { exit(); }
  }
  async function keep(p) {
    const r=readings[p.id], id=mapping[p.id];
    if(!confirmed || !r?.reading || r.kept || !r.text.trim() || !enter(p.id))return;
    patch(p.id,{error:null,keeping:true});
    try {
      const image=p.prepared.dataUrl;
      const original=await buildImageOriginal(image,{origin:'photo',samePicture:true});
      if(!original) throw new Error('original');
      const value={mode:'photo',text:r.text,...(r.working.trim()?{working:r.working}:{})};
      const reply=await keepPart(attemptId,id,{...value,image,original});
      if(reply?.kept!==true || reply.original?.sha256!==original.sha256) throw new Error('unconfirmed');
      if(live.current){ onKept(id,{...value,kept:true,touched:true}); patch(p.id,{kept:true}); }
    } catch { patch(p.id,{error:'keepFailed'}); } finally { patch(p.id,{keeping:false}); exit(); }
  }
  return <section className="pp-batch" aria-labelledby="pp-batch-heading" data-paper-batch>
    <h2 id="pp-batch-heading" className="pp-h2">{tx('title')}</h2>
    <p className="muted">{tx('lead',{n:MAX_BATCH_PAGES})}</p>
    {initial && <p role="status">{tx('restored')}</p>}
    {draftStatus && <p role="status" data-batch-draft={draftStatus}>{tx(draftStatus)}</p>}
    {!destinations.length && <p role="status">{tx('unavailable')}</p>}
    {!confirmed && <label className="pp-batch-file">{tx('choose')}<input type="file" multiple accept={PHOTO_OR_PDF_ACCEPT} disabled={!!busy||!destinations.length} data-batch-file onChange={choose}/></label>}
    {busy==='opening' && <p role="status">{tx('opening')}</p>}
    {error && <p role="alert" data-batch-error>{tx(error)}</p>}
    {!!pages.length && <>
      <p role="status">{confirmed?tx('locked'):tx('mapping',{n:pages.filter(p=>mapping[p.id]).length,total:pages.length})}</p>
      <p className="muted">{tx('privacy')} {tx('local')}</p>
      <div className="pp-batch-grid">{pages.map(p=>{
        const r=readings[p.id], dest=destinations.find(d=>d.id===mapping[p.id]);
        return <article key={p.id} className="pp-batch-page" data-batch-page={p.id}>
          <h3>{tx('page',{n:p.number})}</h3><img src={p.prepared.dataUrl} alt={tx('page',{n:p.number})}/>
          {!confirmed?<label>{tx('select')}<select className="input" data-batch-map={p.id} disabled={!!busy} value={mapping[p.id]||''} onChange={e=>{setMapping(m=>({...m,[p.id]:e.target.value}));setReadings(old=>{const next={...old};delete next[p.id];return next;});}}><option value="">{tx('select')}</option>{destinations.map(d=><option key={d.id} value={d.id} disabled={pages.some(other=>other.id!==p.id && mapping[other.id]===d.id)}>{tx('part',{n:d.label})}</option>)}</select></label>:<>
            <p><strong>{tx('part',{n:dest?.label})}</strong></p>
            {r?.kept?<p role="status" data-batch-kept>{tx('kept')}</p>:<>
              {!r?.reading && <button className="btn btn-ghost" type="button" disabled={!!busy} data-batch-read onClick={()=>read(p)}>{busy===p.id?tx('reading'):tx('read')}</button>}
              {r?.error && <p role="alert" data-batch-read-error>{tx(r.error)}</p>}
              {r?.reading && <>
                <p className="muted">{tx('review')}</p><ol className="pp-read-lines">{r.reading.map((line,i)=><li key={i}><MathText text={answerToTex(line)}/></li>)}</ol>
                {dest?.keyed && <label>{tx('working')}<textarea className="input" rows={3} maxLength={12000} disabled={!!busy} value={r.working} onChange={e=>patch(p.id,{working:e.target.value})}/></label>}
                <label>{tx(dest?.keyed?'final':'all')}<textarea className="input" data-batch-text rows={dest?.keyed?2:4} maxLength={12000} disabled={!!busy} value={r.text} onChange={e=>patch(p.id,{text:e.target.value})}/></label>
                <button className="btn btn-ghost" type="button" disabled={!!busy} onClick={()=>read(p)}>{tx('readAgain')}</button>
                <button className="btn btn-primary" type="button" disabled={!!busy||!r.text.trim()||r.text.length>12000||r.working.length>12000} data-batch-keep onClick={()=>keep(p)}>{r.keeping?tx('keeping'):tx('keep')}</button>
              </>}
            </>}
          </>}
        </article>;
      })}</div>
      {!confirmed && <button type="button" className="btn btn-primary" data-batch-confirm disabled={!!busy||!validBatchMapping(pages,mapping,destinations)} onClick={()=>setConfirmed(true)}>{tx('begin')}</button>}
      {allKept && <p role="status">{tx('done')}</p>}
    </>}
    <button type="button" className="btn btn-ghost" data-batch-close disabled={!!busy} onClick={close}>{allKept?tx('close'):pages.length?tx('discard'):tx('cancel')}</button>
  </section>;
}
