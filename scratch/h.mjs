process.env.NODE_ENV='test'; process.env.PRI_EDITION='prithagoras';
import path from 'node:path'; import {pathToFileURL} from 'node:url';
const ROOT=process.cwd(); const imp=p=>import(pathToFileURL(path.join(ROOT,p)).href);
await imp('server/test/support/hermetic.mjs');
export const G=await imp('client/src/engine/generators/index.js');
export const MO=await imp('server/platform/markerOps.js');
const QB=await imp('server/platform/qbankPack.js');
const {editionMarkingPolicy}=await imp('server/platform/editionMarking.js');
const {bankPolicy,sealForEdition}=await imp('server/platform/editionBanks.js');
const {interpretAfterStepCheck,reportWithInterpretation}=await imp('server/platform/lineInterpreter/overlay.js');
const {adoptProved}=await imp('client/src/engine/provedLines.js');
export {sealForEdition,bankPolicy};
await G.loadAllBanks();
await QB.ensureQbank({PRI_EDITION:'prithagoras'},{strict:false});
export async function mark(q,working,answer){
  const policy=editionMarkingPolicy(process.env);
  const run=MO.MARKER_OPS.practice({q,answer,working,evidenceIfWrong:true,policy},()=>{});
  const ev=run.evidence; let report=ev.stepReport;
  const li=await interpretAfterStepCheck({question:q,working,stepReport:report,env:process.env});
  report=reportWithInterpretation({stepReport:report,lineInterpretation:li,working});
  if(ev.shownReport) report=report?adoptProved(report,ev.shownReport):ev.shownReport;
  return {report,ev,run};
}
const {buildAnnotatedWorking}=await imp('client/src/components/annotatedWorkingModel.js');
const {buildMarkedPage}=await imp('client/src/components/markedPageModel.js');
const T=await imp('client/src/components/markedPageTeacher.js');
export async function markPage(q,lines,answer,{interp=true}={}){
  const policy=editionMarkingPolicy(process.env);
  const run=MO.MARKER_OPS.practice({q,answer,working:lines.join('\n'),evidenceIfWrong:true,policy},()=>{});
  const ev=run.evidence; let report=ev.stepReport;
  if(interp){ const li=await interpretAfterStepCheck({question:q,working:lines.join('\n'),stepReport:report,env:process.env}); report=reportWithInterpretation({stepReport:report,lineInterpretation:li,working:lines.join('\n')}); }
  if(ev.shownReport) report=report?adoptProved(report,ev.shownReport):ev.shownReport;
  const page=buildMarkedPage({model:buildAnnotatedWorking({lines,stepReport:report,page:true})});
  const marks=page?T.buildTeacherMarks({page}):[];
  return {run,report,page,marks,tally:page?T.tallyOf(page):null};
}
