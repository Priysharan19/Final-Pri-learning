import {listedSolutions,domainOfPrompt,angleModeOf,equationRelation} from '../client/src/engine/pageProofs3.js';
const mk=prompt=>{const m=angleModeOf(prompt); return {m,dom:(v,deg)=>domainOfPrompt(prompt,v,deg)}};
const P1='Solve $\\sin x = \\tfrac{1}{2}$ for $0^\\circ \\le x \\le 360^\\circ$.';
const P2='Solve $\\sin x = \\tfrac{1}{2}$ for $0 \\le x \\le 2\\pi$.';
const P3='Solve $\\sin x = \\tfrac{1}{2}$ for $0 \\le x \\le 360$.';
const P4='Solve $\\sin x = \\tfrac{1}{2}$ for $0 \\le x \\le 2\\pi$, giving the answer in degrees.';
for (const [P,lines] of [[P1,['x = 30, 150','x = 30°, 150°','x = 0.5236, 2.618','x = π/6, 5π/6','x = 30, 120','x = 30']],[P2,['x = π/6, 5π/6','x = 30, 150','x = 0.5236, 2.618']],[P3,['x = 30, 150']],[P4,['x = 30, 150']]]) {
 const {m,dom}=mk(P); console.log(m, P.slice(24,60)); for (const t of lines) console.log('  ',t,'=>',JSON.stringify(listedSolutions('sin x = 1/2',t,dom,m)));
}
console.log(JSON.stringify(equationRelation('sin x = 1/2','x = 30','deg')), JSON.stringify(equationRelation('sin x = 1/2','sin x = 0.5','deg')), JSON.stringify(equationRelation('sin x = 1/2','sin x = 0.5',null)),JSON.stringify(equationRelation('sin x = 1/2','sin x = 0.5','rad')));
