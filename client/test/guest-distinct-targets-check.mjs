import assert from 'node:assert/strict';
import { askGuestTargets, alternateGuestChoice } from '../src/guest/guestTrial.js';
const t = generator => ({generator,difficulty:2,track:null});
const targets = ['a','a','b','c','d','e'].map(t);
const context = {curriculum:'nsw',form:'choice'};
const none = () => Object.assign(new Error('unavailable'),{reason:'none'});
let called=[];
const refuse = async x=>{called.push(x);throw none();};
await assert.rejects(askGuestTargets(targets,context,refuse),{reason:'none'});
assert.deepEqual(called.map(r=>r.generator),['a','b','c','d']);
assert.ok(called.every(r=>r.difficulty===2&&r.form==='choice'&&r.curriculum==='nsw'));
called=[];
const success=await askGuestTargets(targets,context,async x=>{called.push(x.generator);if(x.generator==='a')throw none();return {remaining:4,sealed:'b-ticket'};});
assert.deepEqual(called,['a','b']);assert.deepEqual(success.target,t('b'));assert.equal(success.remaining,4);
called=[];
await assert.rejects(askGuestTargets(targets,context,async x=>{called.push(x.generator);throw Object.assign(new Error('limit'),{reason:'limit'});}),{reason:'limit'});
assert.deepEqual(called,['a']);
called=[];
await assert.rejects(askGuestTargets(targets,{...context,like:'b-ticket',originalTarget:t('b')},refuse),{reason:'none'});
assert.deepEqual(called.map(x=>[x.generator,x.like]),[['b','b-ticket']]);
called=[];
await assert.rejects(askGuestTargets(targets,{...context,like:'missing-ticket'},refuse),{reason:'none'});
assert.deepEqual(called,[]);
called=[];
await assert.rejects(askGuestTargets([] ,context,refuse),{reason:'none'});assert.deepEqual(called,[]);
console.log('GUEST DISTINCT TARGETS: PASS — retry, ticket binding, no extra calls on quota or unavailable targets.');

// A format search failure is not a proof of absence. The only recovery is an
// explicit alternative of the exact same cell; it must not carry a like ticket.
for (const cell of [
  {year: 9, course: 'cbse', chapter: 'c9-number-systems', difficulty: 2},
  {year: 12, course: 'advanced', chapter: 'y12-integration', difficulty: 3}
]) {
  for (const form of ['typed', 'choice']) {
    const current = {...cell, form};
    const alternative = alternateGuestChoice(current, {...current});
    assert.deepEqual(alternative, {...cell, form: form === 'typed' ? 'choice' : 'typed'});
    assert.equal(current.form, form);
    for (const [key, value] of Object.entries(current)) {
      assert.equal(alternateGuestChoice({...current, [key]: 'changed'}, current), null);
    }
    assert.equal(alternateGuestChoice(current, null), null);
    const written = {...cell, form: 'written'};
    assert.equal(alternateGuestChoice(written, written), null);
    let requests = [];
    const request = async payload => { requests.push(payload); if (payload.form === form) throw none(); return {remaining: 4, sealed: 'fresh-ticket'}; };
    const curriculum = cell.course === 'cbse' ? 'in' : 'nsw';
    const target = {generator: 'a', difficulty: cell.difficulty, track: cell.course === 'cbse' ? 'cbse' : null};
    await assert.rejects(askGuestTargets([target], {curriculum, form}, request), {reason: 'none'});
    assert.equal(requests.length, 1, 'no implicit change of form on refusal');
    const recovered = await askGuestTargets([target], {curriculum, form: alternative.form}, request);
    assert.equal(requests.length, 2);
    assert.equal(requests[1].form, alternative.form);
    assert.equal(requests[1].generator, requests[0].generator);
    assert.equal(requests[1].difficulty, cell.difficulty);
    assert.equal(requests[1].curriculum, curriculum);
    assert.equal(requests[1].like, undefined);
    assert.equal(recovered.remaining, 4);
  }
}
console.log('GUEST FORMAT RECOVERY: PASS — both editions, exact cell, explicit alternative, no implicit request.');
