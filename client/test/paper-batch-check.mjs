import assert from 'node:assert/strict';
import { prepareBatch, validBatchMapping } from '../src/paper/batchPages.js';
const image='data:image/jpeg;base64,YQ==';
const deps={read:async()=> 'data:application/pdf;base64,YQ==',render:async()=>({totalPages:2,pages:[{page:1,dataUrl:image},{page:2,dataUrl:image}]}),intake:async()=>({dataUrl:image}),prepare:async()=>({dataUrl:image,bytes:1,width:10,height:10})};
const pdf={name:'pages.pdf',size:100,type:'application/pdf'};
const photo={name:'page.jpg',size:100,type:'image/jpeg'};
let count=0;
const pages=await prepareBatch([pdf],deps);
assert.deepEqual(pages.map(p=>p.id),['1','2']);count++;
assert.ok(Object.isFrozen(pages)&&Object.isFrozen(pages[0].prepared));count++;
const parts=[{id:'q11a'},{id:'q11b'}];
for(const [map,ok] of [[{},false],[{'1':'q11a'},false],[{'1':'q11a','2':'q11a'},false],[{'1':'q11a','2':'q12a'},false],[{'1':'q11a','2':'q11b'},true],[{'1':'q11b','2':'q11a'},true],[{'1':'q11b','2':'q11a','3':'q11b'},false]]){
 assert.equal(validBatchMapping(pages,map,parts),ok);count++;
}
for(const [files,overrides,code] of [
 [[pdf],{render:async()=>({totalPages:2,pages:[{page:1,dataUrl:image}]})},'incomplete'],
 [[pdf],{render:async()=>({totalPages:2,pages:[{page:1,dataUrl:image},{page:1,dataUrl:image}]})},'incomplete'],
 [[pdf,photo],{},'mixed'],[[],{},'limit'],[[photo,photo,photo,photo],{},'limit'],
 [[{...photo,size:0}],{},'limit'],[[{...pdf,size:50*1024*1024}],{},'limit'],
 [[photo],{prepare:async()=>null},'unreadable']
]){await assert.rejects(prepareBatch(files,{...deps,...overrides}),e=>e.code===code);count++;}
assert.equal((await prepareBatch([photo,photo],deps)).length,2);count++;
console.log('PAPER BATCH PREFLIGHT: PASS '+count+'/'+count);
