import React, { useEffect, useRef } from 'react';
import { MathText } from '../lib/latex.jsx';
import { useT } from '../i18n/index.js';
import { useKitText } from '../diagrams/kitText.js';
import { CHAPTER_TEXT } from './chapterText.js';
import { inductionCells, binomialWeights } from './chapters.js';

// The Index scope: the chapter's mathematics drawn on a graduated instrument
// face, with a tracer the student can steer and a numeric readout. Decorative
// for marks (it never reads or sets one), but labelled for assistive tech.
//
// Drawn on a canvas so it costs nothing to React; one requestAnimationFrame
// loop while the plate is on screen, none under reduced motion.

const FN = {
  wave: x => Math.sin(x * 1.3) * 1.6,
  cubic: x => (x * x * x - 4 * x) / 3,
  parabola: x => (2 * x * x - 7 * x + 3) / 3,
  exponential: x => Math.exp(x / 2),
  progression: x => Math.floor(x + 6) * 0.45 - 2.4,
  triangle: x => 2.6 - Math.abs(x) * 0.95,
  circle: x => (Math.abs(x) <= 3 ? Math.sqrt(9 - x * x) - 0.6 : NaN),
  coordinate: x => 0.6 * x + 0.4,
  normal: x => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI),
  bars: x => 1.6 * Math.exp(-(x * x) / 4) - 0.6,
  numberLine: x => Math.sin(x * 1.1) * 1.4,
  area: x => (x > -3 && x < 3 ? 2 : -0.2),
  derivative: x => (x * x * x) / 8 - x,
  vectors: x => 0.8 * x,
  lines: x => 3.5 - x * 0.9
};

// The figure's own equation, exactly the curve drawn (an illustration of the
// chapter's mathematics, never a question or a mark).
const EQN = {
  cubic: 'y = \\tfrac{1}{3}(x^3 - 4x)',
  parabola: 'y = \\tfrac{1}{3}(2x^2 - 7x + 3)',
  exponential: 'y = e^{x/2}',
  triangle: 'y = 2.6 - 0.95\\lvert x \\rvert',
  circle: 'y = \\sqrt{9 - x^2} - 0.6',
  coordinate: 'y = 0.6x + 0.4',
  derivative: 'y = \\tfrac{x^3}{8} - x',
  vectors: 'y = 0.8x',
  lines: 'y = 3.5 - 0.9x,\\; y = 0.9x - 1.3',
  unit: 'x^2 + y^2 = 1',
  normal: 'y = \\tfrac{1}{\\sqrt{2\\pi}}e^{-x^2/2}',
  wave: 'y = 1.6\\sin 1.3x',
  numberLine: 'y = 1.4\\sin 1.1x'
};

const css = (el, name) => getComputedStyle(el).getPropertyValue(name).trim();

// These are examples, not generated questions, a proof checker or marks.
function StaticScope({ figure, topicCount }) {
  const t = useT();
  const chapterText = useKitText(CHAPTER_TEXT);
  if (figure === 'overview') return (
    <div className="in-scope in-scope-summary" data-instrument-scope="overview">
      <strong>{t('inst.dotpoints')} · {topicCount}</strong>
      <p>{chapterText('previewOverview')}</p>
    </div>
  );
  const induction = figure === 'induction';
  const caption = chapterText(induction ? 'previewInduction' : 'previewBinomial');
  return (
    <div className="in-scope in-scope-static" data-instrument-scope={figure} role="img" aria-label={caption}>
      {induction ? (
        <svg className="in-example-square" viewBox="0 0 112 112" aria-hidden="true" focusable="false">
          {inductionCells.map(({ x, y, layer }) => <rect key={`${x}:${y}`} x={x * 25 + 6} y={y * 25 + 6} width="23" height="23" rx="1" data-proof-layer={layer} fill="currentColor" fillOpacity={0.14 + layer * 0.16} stroke="currentColor" strokeWidth="0.8" />)}
          {[1, 2, 3, 4].map(n => <text key={n} x={n * 25 - 6} y={n * 25 - 4} textAnchor="middle" fontSize="11" fill="var(--in-tx)">{2 * n - 1}</text>)}
        </svg>
      ) : (
        <svg className="in-example-binomial" viewBox="0 0 320 145" aria-hidden="true" focusable="false">
          <path d="M24 14V120H305" stroke="var(--in-tx-3)" fill="none" />
          {binomialWeights.map((weight, k) => <g key={k} data-binomial-weight={weight}>
            <rect x={34 + k * 38} y={120 - 5 * weight} width="24" height={5 * weight} rx="1" fill="currentColor" opacity=".85" />
            <text x={46 + k * 38} y="137" textAnchor="middle" fontSize="12" fill="var(--in-tx-2)">{k}</text>
          </g>)}
          <text x="5" y="16" fontSize="11" fill="var(--in-tx-2)">P</text><text x="309" y="137" fontSize="11" fill="var(--in-tx-2)">k</text>
        </svg>
      )}
      <div className="in-example-copy" aria-hidden="true">
        <MathText text={induction ? '$1+3+5+7=4^2$' : String.raw`$X\sim\operatorname{Bin}(6,\tfrac12)$`} />
        <small>{caption}</small>
      </div>
    </div>
  );
}

export default function ChapterScope(props) {
  if (['induction', 'binomial', 'overview'].includes(props.figure)) return <StaticScope {...props} />;
  return <CanvasScope {...props} />;
}

function CanvasScope({ figure = 'wave', colourVar = '--in-c1', label, tracerHint = '', probeHint = '' }) {
  const wrap = useRef(null);
  const canvas = useRef(null);
  const readout = useRef(null);
  const probe = useRef(-1);

  useEffect(() => {
    const el = canvas.current;
    const box = wrap.current;
    if (!el || !box) return undefined;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now();
    let frame = 0;

    const esc = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const hint = () => { const text = probe.current >= 0 ? probeHint : tracerHint; return text ? `<span class="in-readout-hint">${esc(text)}</span>` : ''; };
    const draw = now => {
      const dpr = window.devicePixelRatio || 1;
      const w = el.offsetWidth; const h = el.offsetHeight;
      if (!w || !h) return;
      if (el.width !== Math.round(w * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
      const c = el.getContext('2d');
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, w, h);
      const col = css(box, colourVar) || '#888';
      const second = css(box, '--in-c3') || col;
      const edge = css(box, '--in-edge');
      const tick = css(box, '--in-tx-3');
      const ink = css(box, '--in-tx');
      const mono = css(box, '--in-mono') || 'monospace';
      const normal = figure === 'normal';
      const sx = w / 12; const sy = normal ? Math.max(1, h - 32) / 0.5 : h / 8;
      const X = x => w / 2 + x * sx;
      const Y = y => (normal ? h - 22 : h / 2) - y * sy;

      // Graticule.
      c.strokeStyle = edge; c.lineWidth = 1; c.beginPath();
      for (let x = 0; x < w; x += 32) { c.moveTo(Math.round(x) + 0.5, 0); c.lineTo(Math.round(x) + 0.5, h); }
      for (let y = 0; y < h; y += 32) { c.moveTo(0, Math.round(y) + 0.5); c.lineTo(w, Math.round(y) + 0.5); }
      c.stroke();
      // Axes with graduated ticks and figures, like a measuring instrument.
      c.strokeStyle = tick; c.fillStyle = tick; c.font = `10.5px ${mono}`;
      c.beginPath(); c.moveTo(0, Math.round(Y(0)) + 0.5); c.lineTo(w, Math.round(Y(0)) + 0.5); c.moveTo(Math.round(X(0)) + 0.5, 0); c.lineTo(Math.round(X(0)) + 0.5, h); c.stroke();
      for (let v = -6; v <= 6; v++) {
        const x = Math.round(X(v)) + 0.5; const major = v % 2 === 0;
        c.beginPath(); c.moveTo(x, Y(0) - (major ? 5 : 3)); c.lineTo(x, Y(0) + (major ? 5 : 3)); c.stroke();
        if (major && v && Math.abs(v) < 6) c.fillText(String(v), x - 4, Y(0) + 16);
      }
      const yTicks = normal ? [0.1, 0.2, 0.3, 0.4] : [-4, -3, -2, -1, 0, 1, 2, 3, 4];
      for (const v of yTicks) {
        const y = Math.round(Y(v)) + 0.5; const major = normal || v % 2 === 0;
        c.beginPath(); c.moveTo(X(0) - (major ? 5 : 3), y); c.lineTo(X(0) + (major ? 5 : 3), y); c.stroke();
        if (major && v && Math.abs(v) < 4) c.fillText(String(v), X(0) + 8, y + 3);
      }

      const t = (now - start) / 1000;
      const grow = reduce ? 1 : Math.min(1, t / 1.1);
      const curve = (fn, colour) => {
        c.strokeStyle = colour; c.lineWidth = 2.4; c.lineJoin = 'round'; c.beginPath();
        let first = true;
        for (let px = 0; px <= w * grow; px += 2) {
          const y = fn((px - w / 2) / sx);
          if (!Number.isFinite(y)) continue;
          if (first) { c.moveTo(px, Y(y)); first = false; } else c.lineTo(px, Y(y));
        }
        c.stroke();
      };
      const dot = (x, y, r, colour) => { c.fillStyle = colour; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); };

      let readX; let readY;
      if (figure === 'unit') {
        const r = h * 0.34; const a = reduce ? 0.7 : t * 0.7;
        c.strokeStyle = tick; c.beginPath(); c.arc(w / 2, h / 2, r, 0, Math.PI * 2); c.stroke();
        c.strokeStyle = col; c.lineWidth = 2.4; c.beginPath();
        c.moveTo(w / 2, h / 2); c.lineTo(w / 2 + Math.cos(a) * r, h / 2 - Math.sin(a) * r); c.lineTo(w / 2 + Math.cos(a) * r, h / 2); c.closePath(); c.stroke();
        dot(w / 2 + Math.cos(a) * r, h / 2 - Math.sin(a) * r, 4.5, col);
        readout.current && (readout.current.innerHTML = `<span>θ = <b>${Math.round(((a % (Math.PI * 2)) * 180) / Math.PI)}°</b></span><span>sin θ = <b>${Math.sin(a).toFixed(2)}</b></span>`);
      } else {
        const fn = FN[figure] || FN.wave;
        curve(fn, col);
        if (figure === 'lines') {
          const other = x => x * 0.9 - 1.3; curve(other, second);
          if (grow >= 1) { const ix = 4.8 / 1.8; dot(X(ix), Y(fn(ix)), 4.5, ink); }
        }
        if (figure === 'parabola' && grow >= 1) [0.5, 3].forEach(root => dot(X(root), Y(0), 4.5, ink));
        const tr = probe.current >= 0 ? probe.current : (reduce ? 0.64 : 0.5 + 0.42 * Math.sin(t * 0.55));
        const px = tr * w; readX = (px - w / 2) / sx; readY = fn(readX);
        if (Number.isFinite(readY)) {
          c.strokeStyle = edge; c.setLineDash([3, 4]); c.beginPath(); c.moveTo(px, 0); c.lineTo(px, h); c.moveTo(0, Y(readY)); c.lineTo(w, Y(readY)); c.stroke(); c.setLineDash([]);
          dot(px, Y(readY), 5, col);
        }
        readout.current && (readout.current.innerHTML = `<span>x = <b>${readX.toFixed(2)}</b></span><span>y = <b>${Number.isFinite(readY) ? readY.toFixed(normal ? 3 : 2) : '—'}</b></span>${hint()}`);
      }
    };

    // Runs only while the scope is on screen and the tab is visible.
    let visible = true;
    const loop = now => { draw(now); if (!reduce && visible && !document.hidden) frame = requestAnimationFrame(loop); };
    const resume = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(loop); };
    const io = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) resume(); })
      : null;
    io?.observe(box);
    const onVisibility = () => { if (!document.hidden && visible) resume(); };
    document.addEventListener('visibilitychange', onVisibility);
    frame = requestAnimationFrame(loop);
    const move = e => { const r = el.getBoundingClientRect(); probe.current = (e.clientX - r.left) / r.width; if (reduce) draw(performance.now()); };
    const leave = () => { probe.current = -1; if (reduce) draw(performance.now()); };
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerleave', leave);
    const resize = () => reduce && draw(performance.now());
    window.addEventListener('resize', resize);
    return () => { cancelAnimationFrame(frame); io?.disconnect(); document.removeEventListener('visibilitychange', onVisibility); box.removeEventListener('pointermove', move); box.removeEventListener('pointerleave', leave); window.removeEventListener('resize', resize); };
  }, [figure, colourVar, tracerHint, probeHint]);

  return (
    <div className="in-scope" ref={wrap} role="img" aria-label={label} data-instrument-scope={figure}>
      <canvas ref={canvas} aria-hidden="true" />
      <div className="in-readout" ref={readout} aria-hidden="true" />
      {EQN[figure] && <div className="in-eqn" aria-hidden="true"><MathText text={`$${EQN[figure]}$`} /></div>}
    </div>
  );
}
