import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { api } from '../api.js';
import { useT } from '../i18n/index.js';
import { practiceHref } from '../lib/practiceLinks.js';
import { colourFor, practiceTrack, scopeFor } from './chapters.js';
import { MathText } from '../lib/latex.jsx';
import Glyph from './Glyph.jsx';
import { featureEnabled } from '../platform/features.js';
import { cachedLibraryList, filterResources, typeKey } from '../library/libraryApi.js';

// The Library group exists only where PRI_FEATURE_LIBRARY is on (plan F2).
const LIBRARY_ON = featureEnabled('library');

const PAGE_GLYPH = { '/': 'index', '/practice': 'pen', '/map': 'map', '/progress': 'chart', '/review': 'doc', '/history': 'doc' };

// ⌘K / Ctrl+K anywhere, or the field in the bar: one list for chapters (in
// their colours), pages and actions. Keyboard: ↑ ↓ move, ↵ opens, esc closes;
// focus returns to whatever opened it. A modal dialog, so the page behind is
// inert to assistive tech while it is open.

/** Resources matching the query (title, subject, year, type, tags), saved ones first; at most six. */
export function libraryRows(resources, savedIds, q, t) {
  const text = q.trimStart().startsWith('>') ? '' : q.trim();
  if (!text) return [];
  const typed = resources.map(r => ({ ...r, tags: [...(Array.isArray(r.tags) ? r.tags : []), t(typeKey(r.type)), String(r.year ?? '')] }));
  const found = filterResources(typed, { q: text });
  return [...found.filter(r => savedIds.has(r.id)), ...found.filter(r => !savedIds.has(r.id))].slice(0, 6);
}

export default function CommandBar({ open, onClose, user, pages, actions, returnFocus }) {
  const t = useT();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [chapters, setChapters] = useState([]);
  const [curriculumState, setCurriculumState] = useState('loading');
  const [scripts, setScripts] = useState([]);
  const [resources, setResources] = useState([]);
  const [savedIds, setSavedIds] = useState(() => new Set());
  const input = useRef(null);
  const loc = useLocation();
  // Inside an exam room or the desk the palette only moves around the paper's
  // own controls: no form search, chapters, scripts or library.
  const inExam = /^\/(exam|exams|desk)(\/|$)/.test(loc.pathname);
  // Search by form (UI8): the matcher is loaded on the first open, so it is
  // never in the main chunk. It runs on this device, with no network call.
  const [formLib, setFormLib] = useState(null);
  const [syllabus, setSyllabus] = useState([]);

  useEffect(() => {
    if (!open || inExam) return undefined;
    let live = true;
    import('./formSearch.js').then(m => { if (live) setFormLib(m); }).catch(() => { });
    return () => { live = false; };
  }, [open, inExam]);

  // While the palette is open the page behind is pushed back (UI6): a
  // root attribute the stylesheet reads, cleared on close.
  useEffect(() => {
    // The exam room and the desk never push (their clock never animates).
    if (!open || /^\/(exam|desk)(\/|$)/.test(window.location.pathname)) return undefined;
    const root = document.documentElement;
    root.dataset.pushed = '';
    return () => { delete root.dataset.pushed; };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    setQ(''); setSel(0);
    setChapters([]); setSyllabus([]); setScripts([]); setResources([]); setSavedIds(new Set());
    setCurriculumState('loading');
    const id = requestAnimationFrame(() => input.current?.focus());
    let live = true;
    api.get('/curriculum').then(c => {
      if (!live) return;
      const scope = scopeFor(c, user);
      const rows = scope?.chapters || scope?.subtopics || [];
      setChapters(rows.map((row, i) => ({ row, index: i, colour: colourFor(i) })));
      setSyllabus(rows);
      setCurriculumState('ready');
    }).catch(() => { if (live) setCurriculumState('error'); });
    api.post('/history/list', { page: 0, pageSize: 5 }).then(r => { if (live) setScripts(r?.items || []); }).catch(() => { });
    // Read once when the bar opens, never per keystroke: the list is the
    // edition's published library, kept for the page, and searched below.
    if (LIBRARY_ON) {
      cachedLibraryList(user?.id || '').then(d => { if (live) setResources(Array.isArray(d?.resources) ? d.resources : []); }).catch(() => { });
      api.get('/library/saved').then(d => { if (live) setSavedIds(new Set((d?.items || []).map(i => i.id))); }).catch(() => { });
    }
    // Focus goes back to whatever opened the bar (recorded by the opener,
    // since the field has already taken focus by the time this runs).
    return () => { live = false; cancelAnimationFrame(id); returnFocus?.current?.focus?.(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user?.id, user?.year, user?.pathway, user?.indiaTrack, user?.country, user?.course]);

  const items = useMemo(() => {
    // A leading > narrows the bar to commands (actions) only.
    const commands = q.trimStart().startsWith('>');
    const needle = (commands ? q.trimStart().slice(1) : q).trim().toLowerCase();
    const match = s => !needle || String(s).toLowerCase().includes(needle);
    const track = practiceTrack(user);
    const form = !commands && !inExam && formLib ? formLib.parseForm(q) : null;
    const formRows = form ? formLib.matchTemplates(form, formLib.syllabusIndex(syllabus)).map(r => ({
      id: `fm-${r.chapterId}-${r.point ?? 'c'}`, label: r.topic, glyph: 'pen', content: true, meta: r.chapterName,
      hint: r.count > 1 ? t('inst.cmdFormCount', { n: r.count }) : t('inst.cmdPractise'),
      run: () => nav(practiceHref({ subtopic: r.chapterId, dotpoint: r.point ?? null, track }))
    })) : [];
    const groups = [
      { key: 'forms', label: t('inst.cmdForms'), rows: formRows },
      { key: 'chapters', label: t('inst.cmdChapters'), rows: chapters.filter(c => match(c.row.name)).slice(0, 6).map(c => ({
        id: `ch-${c.row.id}`, label: c.row.name, hint: t('inst.cmdPractise'), colour: c.colour, meta: t('inst.chapterN', { n: c.index + 1 }),
        run: () => nav(practiceHref({ subtopic: c.row.id, track }))
      })) },
      { key: 'scripts', label: t('inst.cmdScripts'), rows: scripts.filter(s => match(`${s.subtopicName} ${s.prompt}`)).slice(0, 4).map(s => ({
        id: `sc-${s.id}`, label: String(s.prompt || '').replace(/\s+/g, ' ').trim() || s.subtopicName, math: !!s.prompt, glyph: 'doc',
        hint: Number.isInteger(s.marksPossible) && !s.repeat ? `${s.marksEarned}/${s.marksPossible}` : '', content: true,
        run: () => nav('/review')
      })) },
      ...(LIBRARY_ON ? [{ key: 'library', label: t('inst.cmdLibrary'), rows: libraryRows(resources, savedIds, q, t).map(r => ({
        id: `lib-${r.id}`, label: r.title, glyph: 'doc', content: true, meta: [r.year, r.subject].filter(Boolean).join(' · '),
        hint: savedIds.has(r.id) ? t('inst.cmdSaved') : t(typeKey(r.type)), run: () => nav(`/library/${r.id}`)
      })) }] : []),
      { key: 'pages', label: t('inst.cmdPages'), rows: pages.filter(p => match(p.label)).map(p => ({ id: `pg-${p.to}`, label: p.label, glyph: PAGE_GLYPH[p.to] || 'doc', run: () => nav(p.to) })) },
      { key: 'actions', label: t('inst.cmdActions'), rows: actions.filter(a => match(a.label)).map(a => ({ id: `ac-${a.id}`, label: a.label, glyph: 'gear', run: a.run })) }
    ];
    return groups.filter(g => g.rows.length && (!commands || g.key === 'actions') && (!inExam || g.key === 'actions' || g.key === 'pages'));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, chapters, scripts, resources, savedIds, pages, actions, nav, t, formLib, syllabus, inExam, user?.indiaTrack, user?.country, user?.course]);

  const flat = items.flatMap(g => g.rows);
  const echo = !inExam && formLib ? formLib.parseForm(q)?.key : null;
  useEffect(() => { setSel(s => Math.min(s, Math.max(0, flat.length - 1))); }, [flat.length]);

  if (!open) return null;

  const choose = row => { onClose(); row.run(); };
  const onKey = e => {
    if (e.key === 'Tab') { e.preventDefault(); input.current?.focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.max(0, Math.min(flat.length - 1, s + 1))); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(0, s - 1)); }
    else if (e.key === 'Enter' && flat[sel]) { e.preventDefault(); choose(flat[sel]); }
  };

  let index = -1;
  return (
    <div className="in-scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }} data-instrument-command>
      <div className="in-pal" role="dialog" aria-modal="true" aria-label={t('inst.cmdLabel')} onKeyDown={onKey}>
        <div className="in-pal-q">
          <Glyph name="search" size={20} />
          {/* autoFocus: keys typed the moment the bar opens land in the field. */}
          <input ref={input} autoFocus value={q} onChange={e => { setQ(e.target.value); setSel(0); }}
            placeholder={t('inst.cmdPlaceholder')} aria-label={t('inst.cmdPlaceholder')}
            role="combobox" aria-expanded="true" aria-controls="in-pal-list"
            aria-activedescendant={flat[sel] ? `in-pal-${flat[sel].id}` : undefined} />
          {echo && <span className="in-pal-form" data-pal-form>{t('inst.cmdFormEcho')} · <b>{echo}</b></span>}
          <span className="in-kbd">esc</span>
        </div>
        <div className="in-pal-list" id="in-pal-list" role="listbox" aria-label={t('inst.cmdLabel')}>
          {!flat.length && <div className="in-pal-empty" role="status">{!inExam && !q.trimStart().startsWith('>') && curriculumState !== 'ready' ? (curriculumState === 'loading' ? t('common.loading') : t('inst.indexError')) : t('inst.cmdNone', { q })}</div>}
          {items.map(g => (
            <div key={g.key} role="group" aria-label={g.label}>
              <p className="in-pal-group" aria-hidden="true">{g.label}</p>
              {g.rows.map(row => {
                index += 1; const mine = index;
                return (
                  <button key={row.id} id={`in-pal-${row.id}`} type="button" role="option" aria-selected={sel === mine}
                    className="in-pal-item" tabIndex={-1} onMouseMove={() => setSel(mine)} onClick={() => choose(row)}
                    style={row.colour ? { '--cc': `var(${row.colour})` } : undefined}>
                    {row.colour ? <i className="in-pal-swatch" aria-hidden="true" /> : row.glyph && <Glyph name={row.glyph} />}
                    <b lang={row.colour || row.content ? 'en' : undefined} className={row.math ? 'is-math' : undefined}>{row.math ? <MathText text={row.label} /> : row.label}</b>
                    {row.meta && <span className="in-pal-meta">· {row.meta}</span>}
                    <span className="in-pal-r">{row.hint && <small>{row.hint}</small>}<span className="in-kbd" aria-hidden="true">↵</span></span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="in-pal-foot" aria-hidden="true">
          <span><span className="in-kbd">↑</span><span className="in-kbd">↓</span>{t('inst.cmdMove')}</span>
          <span><span className="in-kbd">↵</span>{t('inst.cmdOpen')}</span>
          <span><span className="in-kbd">esc</span>{t('inst.cmdClose')}</span>
          <span>{t('inst.cmdPrefixHint')}</span>
        </div>
        {!inExam && <p className="in-pal-honest" data-pal-honest>{t('inst.cmdNotAi')}</p>}
      </div>
    </div>
  );
}
