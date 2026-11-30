import {G} from './h.mjs';
import * as QB from '../server/platform/qbankPack.js';
const fam=QB.qbankFamilies(); console.log(fam.length, JSON.stringify(fam[0]).slice(0,300));
const q=QB.qbankEntryQuestion('A12-C3-093',1); console.log(Object.keys(q).join(), q.prompt.slice(0,200), JSON.stringify(q.steps)?.slice(0,500), q._bank, q.subtopic, q.contentId);
