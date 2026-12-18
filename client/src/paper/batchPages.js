// Local-only batch preflight. The paper's server-issued leaves are the only
// destinations. A page is not an answer, and a mapping never awards a mark.
import { MAX_PDF_INPUT_BYTES, MAX_PDF_PAGES, pdfPageCoverage, renderPdfPages } from '../ink/pdfPage.js';
import { intakeImageFile, isPdfFile } from '../ink/photoIntake.js';
import { preparePhoto, MAX_PHOTO_BYTES } from '../ink/photoRaster.js';
export const MAX_BATCH_PAGES = MAX_PDF_PAGES;
const fileData = file => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ''));
  reader.onerror = reader.onabort = reject;
  reader.readAsDataURL(file);
});
const fail = code => { throw Object.assign(new Error(code), { code }); };

export async function prepareBatch(files, { read = fileData, render = renderPdfPages, intake = intakeImageFile, prepare = preparePhoto } = {}) {
  const list = Array.from(files || []);
  if (!list.length || list.length > MAX_BATCH_PAGES) fail('limit');
  if (list.some(f => !Number.isFinite(f.size) || f.size <= 0) || list.reduce((n, f) => n + f.size, 0) > MAX_PDF_INPUT_BYTES) fail('limit');
  if (list.some(isPdfFile) && (list.length !== 1 || !isPdfFile(list[0]))) fail('mixed');
  let source;
  if (isPdfFile(list[0])) {
    const result = await render(await read(list[0]));
    const coverage = pdfPageCoverage(result);
    if (!coverage.complete || coverage.total > MAX_BATCH_PAGES) fail('incomplete');
    source = result.pages.map(p => ({ dataUrl:p.dataUrl, number:p.page }));
  } else {
    source = [];
    for (const f of list) source.push({ dataUrl:(await intake(f)).dataUrl, number:source.length + 1 });
  }
  const pages = [];
  for (const p of source) {
    const prepared = await prepare(p.dataUrl);
    if (!prepared || !/^data:image\/jpeg;base64,.+/i.test(prepared.dataUrl) || prepared.bytes <= 0 || prepared.bytes > MAX_PHOTO_BYTES) fail('unreadable');
    pages.push(Object.freeze({ id:String(p.number), number:p.number, prepared:Object.freeze(prepared) }));
  }
  return Object.freeze(pages);
}

export function validBatchMapping(pages, mapping, destinations) {
  if (!Array.isArray(pages) || !pages.length || pages.length > MAX_BATCH_PAGES) return false;
  const ids = new Set(pages.map(p => p.id));
  if (ids.size !== pages.length || Object.keys(mapping || {}).length !== pages.length) return false;
  const allowed = new Set(destinations.map(d => d.id));
  const selected = pages.map(p => Object.hasOwn(mapping, p.id) ? mapping[p.id] : null);
  return selected.every(id => allowed.has(id)) && new Set(selected).size === pages.length;
}
