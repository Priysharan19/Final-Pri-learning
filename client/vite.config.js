import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyDeploymentPrecedence, resolveReleaseIdentity } from '../release/release-identity.mjs';
import { LANGUAGES, DEFAULT_LANGUAGE } from './src/i18n/languages.js';
import { STUDENT_INTERFACE, STUDENT_INTERFACES, INTERFACE_SKIN, INTERFACE_SKINS } from './interface.config.mjs';
import { editionOf, resolveEdition } from './edition.config.mjs';
import { WEB_FILES, brandFile, brandIndexHtml, webManifest } from './brand/edition-brand.mjs';
import { editionRecordModule } from './src/platform/edition-record.js';

// ─────────────────────────────────────────────────────────────────────────────
// Chunking
// react and katex come out as their own chunks so a redeploy of app code does
// not re-download them, and the ink weights get a stable file name of their own.
// Naming is all that last rule does — what keeps the weights off the initial
// load is the `await import()` in ink/nn.js, since a chunk on the far side of a
// static import is fetched every bit as eagerly as one that was never split.
//
// The other two ink rules exist to stop the shell reaching ink-engine by
// accident, which costs 102 kB of recogniser on a cold open. Both are modules
// the shell and the recogniser share, and left unnamed the bundler is free to
// settle them inside ink-engine, where one small import from the shell pulls the
// whole chunk in behind them: ink/personal.js, the profile's handwriting memory;
// and the __vitePreload helper, which every chunk holding an import() needs —
// the shell for the question banks, ink-engine for the weights. A chunk each
// costs two small requests and keeps those edges from existing.
//
// These are `codeSplitting` groups rather than a `manualChunks` function
// because that function is no longer the whole story under Vite 8's Rolldown
// bundler. The two rules it could not express were exactly the two above:
// ink/personal.js came back merged into ink-engine regardless, and the preload
// helper is an internal module the function is never called for at all. Both
// silently stopped working, and both put the recogniser back in the shell's own
// preload list — 102 kB paid on every cold open by every student, most of a
// second on the connection this app has to work on.
//
// `includeDependenciesRecursively: false` is what keeps the helper out. Left on,
// a group swallows the whole dependency graph of everything it claims, so the
// ink-engine group took the helper — which nn.js needs for its import() of the
// weights and the shell needs for its import() of the banks — down with it, and
// the shell's need for it became a static edge into 102 kB of recogniser. With
// it off, a module two groups both depend on stays in a chunk of its own.
//
// The build now fails rather than shipping that mistake again: the precache
// plugin below rejects any on-demand file the built index.html turns out to
// reference.
//
// The year and stream question banks are deliberately absent here: they are
// reached only through import() in engine/generators/index.js, and naming them
// would pull the helpers they share with the shell in after them.
// chunkSizeWarningLimit is left at its default: the 798 kB of ink weights really
// are over it, and raising the bar past them would only hide that.
// ─────────────────────────────────────────────────────────────────────────────

// Every language other than English is a chunk of its own and stays out of
// the install, by the argument made at the ON_DEMAND rule below. Both are
// derived from the registration table, so adding a language is a catalogue and
// one entry in i18n/languages.js — never a third edit here that could be
// forgotten and quietly put a whole language back into every install.
const TRANSLATED = LANGUAGES.filter(l => l.id !== DEFAULT_LANGUAGE);
const TRANSLATION_CHUNKS = TRANSLATED.map(l => ({
  name: `i18n-${l.id}`,
  test: new RegExp(`/src/i18n/strings\\.${l.id}\\.js$`),
  priority: 40
}));
const TRANSLATION_ON_DEMAND = TRANSLATED.map(l => [
  new RegExp(`(^|/)i18n-${l.id}-[^/]*\\.js$`),
  `${l.english} string catalogue`
]);

// Exported so client/test/i18n-check.mjs can assert against the rules the
// build actually uses, rather than a second copy that would drift.
export const CHUNK_GROUPS = [
  // Higher priority than the vendor rules so a src/ path is never claimed by
  // one of them first.
  { name: 'ink-model', test: /\/src\/ink\/model-data\.js$/, priority: 40 },
  { name: 'ink-personal', test: /\/src\/ink\/personal\.js$/, priority: 40 },
  { name: 'ink-engine', test: /\/src\/ink\/(recognizer|nn|rerank|rerank-data|classes|raster|features|templates|aug)\.js$/, priority: 40 },
  // The Hindi catalogue and the NCERT term glossary get names of their own for
  // the same reason the ink weights do: so the service worker can recognise
  // them by name and leave them out of the install, and so the i18n contract
  // suite can assert that it did. Only the data is split — i18n/index.js stays
  // in the entry, because the runtime has to be there to decide a language.
  // One group per registered language (see TRANSLATION_CHUNKS below), so a
  // language added to i18n/languages.js is split and named without an edit here.
  ...TRANSLATION_CHUNKS,
  { name: 'i18n-terms', test: /\/src\/i18n\/ncertTerms\.js$/, priority: 40 },
  // The NCERT syllabus layers — chapter lists, dot points and coverage split
  // out of the Class 7–9 production banks so the curriculum spine can read them
  // at boot without the generators and teaching content behind them. They are
  // small and always wanted together, so they share one chunk rather than
  // costing the boot path five requests.
  { name: 'ncert-syllabus', test: /\/src\/engine\/ncert\/[a-z0-9-]+-syllabus\.js$/, priority: 40 },
  // The Exam Desk and the exam shell it is built on (plan F4b): one chunk with
  // a name of its own, so the service worker can leave it out of the install
  // (see ON_DEMAND) and the budget check can prove it did.
  { name: 'exam-desk', test: /\/src\/(?:desk\/[^?]*|examShell\/(?!(?:ConfirmSheet|ShortcutsSheet|useAnnounce|useExamShortcuts)\.|shortcuts\.css)[^?]*|engine\/desk(?:Clock|Import)\.js)$/, priority: 40 },
  // The HSC 2027 priorities (Prithagoras): the view and the NESA paper metadata
  // behind it, in one named chunk so the install can leave it out (ON_DEMAND).
  { name: 'hsc-priorities', test: /\/src\/(?:hsc\/|engine\/hsc\/)[^?]*$/, priority: 40 },
  { name: 'vendor-react', test: /\/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//, priority: 30 },
  { name: 'vendor-katex', test: /\/node_modules\/katex\//, priority: 30 }
];

// ─────────────────────────────────────────────────────────────────────────────
// Precache
// public/sw.js ships with an empty manifest; this fills it in from what the
// build actually emitted. The version is a digest of those files' contents, so
// it moves on every build that changes anything and a redeploy lands in a cache
// of its own. Legacy .woff/.ttf duplicates of the .woff2 faces are left to the
// runtime cache.
//
// Every emitted file lands in exactly one of three places, and the build fails
// if one lands in none — a new chunk cannot quietly fall out of offline cover.
//
//   BOOT     the install writes these before it reports done. It is the set the
//            built index.html actually references plus the icons, the manifest
//            and the faces the first screen paints in — nothing else. Install
//            used to mean the whole build, and on a 700 kbps line that install
//            competed with the very page load it was meant to protect: the
//            phone downloaded 3.7 MB before the profile screen was usable.
//   WARM     everything else a student needs with the network off. The app asks
//            for it by message once it is on screen and idle, so it costs the
//            first paint nothing and is in the cache seconds later.
//   ON_DEMAND  fetched only when something genuinely asks, then kept by the
//            ordinary /assets/ runtime rule. A student who never uses the
//            feature never pays for it; one who uses it once has it offline.
//
// Every ON_DEMAND rule below carries the reason it is safe, because "not
// installed" is a promise to a student on a train with no signal and each one
// has to be argued rather than assumed.
// ─────────────────────────────────────────────────────────────────────────────

// Exported so client/test/install-budget-check.mjs can hold the build to these
// exact rules rather than to a second copy of them that would drift.
// The student interface comes from the one setting, client/interface.config.mjs
// (V1 decision D7), never from a build variable: web, iOS and Android all run
// this build and so all ship the same interface. It changes what is warmed:
// see the instrument rules in ON_DEMAND and BOOT_FONTS.
if (!STUDENT_INTERFACES.includes(STUDENT_INTERFACE)) throw new Error(`client/interface.config.mjs: unknown STUDENT_INTERFACE ${JSON.stringify(STUDENT_INTERFACE)}`);
if (!INTERFACE_SKINS.includes(INTERFACE_SKIN)) throw new Error(`client/interface.config.mjs: unknown INTERFACE_SKIN ${JSON.stringify(INTERFACE_SKIN)}`);
export const INSTRUMENT_BUILD = STUDENT_INTERFACE === 'instrument';
// PRI_FEATURE_INSTRUMENT used to choose the interface per build. It is retired:
// a build variable left set on Railway or a laptop changes nothing, and the
// build says so rather than silently disagreeing with what it was asked for.
if (process.env.PRI_FEATURE_INSTRUMENT !== undefined && process.env.PRI_FEATURE_INSTRUMENT !== (INSTRUMENT_BUILD ? '1' : '0')) {
  console.warn(`[pri] PRI_FEATURE_INSTRUMENT=${process.env.PRI_FEATURE_INSTRUMENT} is ignored: the student interface is set in client/interface.config.mjs (${STUDENT_INTERFACE}).`);
}

export const PRECACHE_SKIP = /(^|\/)sw\.js$|(^|\/)release\.json$|(^|\/)share\.png$|(^|\/)features\.json$|(^|\/)\.DS_Store$|\.map$|\.woff$|\.ttf$/;

export const ON_DEMAND = [
  // ~2.7 MB of renderer and worker, for the student who attaches a scanned PDF.
  // Opening a PDF offline having never opened one before is the one case this
  // shows, and pdfPage.js reports that case by name.
  [/(^|\/)pdf(\.worker)?-[^/]*\.(js|mjs)$/, 'PDF renderer'],

  // ~3 MB of libheif (asm.js, LGPL-3.0, unmodified) that turns an iPhone's HEIC
  // photo into pixels on browsers that cannot open one. Fetched only when a
  // HEIC file is chosen on such a browser (ink/photoIntake.js); Safari never
  // asks. Choosing a HEIC for the first time with no signal is the one case
  // this shows, and photoIntake names it ("decoder-unavailable") and leaves
  // the file chosen, so the student can try again when connected.
  [/(^|\/)heicDecoder-[^/]*\.js$/, 'HEIC photo converter'],

  // The handwriting recogniser and its 799 kB of weights — a third of the old
  // install, for the one input mode a phone without a stylus is least likely to
  // use. It is already behind an import(), so nothing on the first screen wants
  // it; a student who opens the write tab once online has it from then on, and
  // QuestionCard names the first-use-offline case rather than blaming the
  // device. offlineWarm.js pulls it in the background on an unmetered link, so
  // in practice a stylus user has it before they ask.
  [/(^|\/)(ink-model|ink-engine|ink-personal|model-data|recognizer|InkAnswer|NativeInkCanvas|feedbackGeometry|InkPhysicalEvidenceSession)-[^/]*\.(js|css)$/, 'handwriting recogniser'],
  // (the .css is the handwriting surface's own styles, split from theme.css)

  // The shared resource library's page (ADR-0002 plan F1, PRI_FEATURE_LIBRARY):
  // behind import() in App.jsx, and online-only — every resource it lists comes
  // from GET /v1/resources and opens on its publisher's site — so a copy kept
  // for offline would only ever draw "needs a connection". Off in a production
  // build, where the chunk is never reached at all.
  // (libraryApi: the library's calls, a chunk of their own now that the Exam
  // Desk reads a paper through them too.)
  [/(^|\/)(Library|libraryApi)-[^/]*\.(js|css)$/, 'resource library (online-only)'],

  // Annotated working (QuestionCard's lazy AnnotatedWorking chunk, with the
  // step-justification engine): drawn only for an attempt the server has just
  // marked, and marking is online-only (ADR-0001 amendment 2026-10-10), so the
  // chunk is always requested over a live connection and cached from then on.
  // A chunk that cannot load leaves the plain step report in its place.
  [/(^|\/)AnnotatedWorking-[^/]*\.(js|css)$/, 'annotated working (shown only after online marking)'],

  // The course choice for an account on a year or course the edition no longer offers (owner decision, 19 Nov 2026):
  // App.jsx renders it only for such an account, so a build whose edition offers everything never fetches it.
  [/(^|\/)(OfferedCourse|NotOffered)-[^/]*\.(js|css)$/, 'course choice, and the calm page for a link to a course the edition does not offer'],
  // The public landing and its plain pages (landing/): signed-out web routes
  // behind import() in App.jsx, for a visitor who has not installed anything
  // yet. A signed-in student never opens them, and an offline copy would serve
  // nobody, so they are fetched when visited and never warmed.
  [/(^|\/)(Landing|PublicInfo)-[^/]*\.(js|css)$/, 'public landing (signed out, online)'],

  // The Exam Desk (ADR-0002 §8 plan F4b, PRI_FEATURE_EXAM_DESK): the desk's
  // pages, the shared exam shell they are built on and the desk's pure clock
  // and import reader, in one named chunk behind import() in App.jsx and
  // Library.jsx. Starting an attempt needs the server and every paper is a
  // library resource, so a first visit offline could only say "needs a
  // connection"; a student who has opened the desk once has the chunk from the
  // runtime cache, and their attempt from the desk's own device cache. Off in
  // a production build, where the chunk is never reached. When the marked exam
  // room moves onto the shell (plan F4c) the shell leaves this chunk and is
  // warmed with the room.
  [/(^|\/)(exam-desk|Desk(Page|Import|Entry)|deskCache)-[^/]*\.(js|css)$/, 'exam desk (started online)'],

  // The HSC 2027 priorities (Prithagoras): the view and its NESA paper
  // metadata, behind import() in pages/ProgressLegacy.jsx and local/backend.js
  // (a paper weighted by the priorities). Only an NSW Year 11–12 student ever
  // reaches it, so an Indian install would carry it for nothing; the paper it
  // weights is issued by the server, so that half needs a connection anyway.
  // A student who has opened the view once has it from the runtime cache; the
  // one case lost is opening it for the very first time offline.
  [/(^|\/)(hsc-priorities|HscPriorities)-[^/]*\.(js|css)$/, 'HSC priorities (Prithagoras)'],

  // The live step coach's practice route (F1, #826): behind import() in
  // local/backend.js, reached only when the server has the coach on for this
  // account, so it costs the first visit nothing.
  [/(^|\/)stepCoach-[^/]*\.js$/, 'live step coach'],

  // Inter ships one file per script. Latin is the only one an Indian student
  // reading English maths paints from; the browser fetches a subset only when a
  // glyph inside its unicode-range appears, so precaching Cyrillic, Greek and
  // Vietnamese bought 85 kB of nothing. Inter has no Devanagari face at all, so
  // Hindi already falls back to the system font and is unaffected. The one
  // visible case — a name typed in an accented Latin script, offline, before
  // that subset was ever fetched — renders in the fallback face.
  [/(^|\/)inter-(?!latin-wght-normal)[a-z-]+-wght-normal-[^/]*\.woff2$/, 'Inter script subset'],

  // KaTeX ships sixteen faces. The app's maths reaches for Main, Math, AMS
  // (\mathbb) and the Size faces; Fraktur, Script, Caligraphic, Typewriter and
  // SansSerif are for notation no generator in this repo emits. As with Inter,
  // a face is fetched only if something asks to paint in it.
  [/(^|\/)KaTeX_(Fraktur|Script|Caligraphic|Typewriter|SansSerif)-[^/]*\.woff2$/, 'unused KaTeX face'],

  // Six years of question banks, of which a student practises from one year and
  // the revision year below it. api.js already loads exactly that set through
  // warmScope() the moment a profile signs in — the same code that serves the
  // questions decides what to fetch, so there is no second table here to drift
  // out of step with the generator registry. The runtime rule keeps what it
  // pulled, so the student is offline-ready for their own year and carries none
  // of the other five.
  // india-class11 and india-class12 joined this list late: they are the
  // NCERT-native banks authored to replace the borrowed Australian ones, and
  // they are question banks for one class each, exactly like the rest of this
  // rule. Without naming them they fell through to the warm set, so a Class 10
  // student was fetching 90 kB of Class 11 and 12 questions in the background.
  // multipart is the HSC Section II bank: structured papers that only the
  // legacy NSW exam route (`POST /exams` in local/backend.js) composes, behind
  // the import() that route already holds, and never reached by a CBSE or JEE
  // paper (local/indiaExamBackend.js). The NSW track sits behind the
  // EXTENDED_TRACKS flag, so without naming it every Indian student warmed
  // 16 kB of Australian exam questions; a profile that holds the NSW course has
  // it from its first paper on, and backend.js already charges an unreachable
  // fetch to that one paper rather than every paper after it.
  // The Class 7 and Class 8 hardest-level (D3) forms are the same case: each
  // is one class's bank in the registry (generators/index.js), and warmScope()
  // loads it at sign-in for that class through the generator-to-bank map, so a
  // Class 7 or 8 student is offline-ready for it and nobody else warms ~157 kB.
  [/(^|\/)(year(7|8|9|10|11|12)|streams-(standard|ext)|multipart|india-(algebra|calculus|class10|class11|class12|class7-hardest|class7-part2-hardest|class8-hardest|coordinate|foundation|junior-overlay|olympiad|senior|native-helpers))-[^/]*\.js$/, 'question bank for another year'],

  // The source-audited NCERT Class 7–9 production banks: each class's
  // generators, topper notes, worked examples and answer audits. They used to
  // ride in the install because the curriculum spine imported its chapter list
  // from the same modules; that list now lives in the small ncert-syllabus
  // chunk, and these are reached only through the india-junior question bank
  // and the chapter shells in Practice.jsx. That bank is exactly what api.js
  // warmScope() loads at sign-in for a Class 7, 8 or 9 profile, and its static
  // imports pull these in with it, so the students who practise from them are
  // offline-ready for them; a Class 10–12 profile carries none of them.
  // Practice.jsx mounts a chapter shell only for its own chapters and renders
  // nothing, never a crash, if one cannot be fetched.
  [/(^|\/)class(7|8|9)-[a-z0-9-]+-production-[^/]*\.js$/, 'NCERT Class 7–9 production bank'],

  // The Instrument interface (client/interface.config.mjs) pays for itself by
  // not warming what it leaves unpainted or reaches only by an explicit visit.
  // (The branch below for a build without it is kept only so the rules stay
  // correct if the setting ever names another interface; no build makes one.)
  //   · Inter. Once instrument.css has loaded, every interface token (--font,
  //     --font-display) is remapped to Instrument Sans. Before that, the boot
  //     theme.css still names 'Inter Variable', so the moment between first
  //     paint and instrument.css arriving paints in Inter where it is cached,
  //     and in the system fallback face on an offline first open where it is
  //     not. That is a brief flash of the fallback face, not missing text.
  //     Instrument Sans takes Inter's place in the install (BOOT_FONTS below);
  //     Inter is still declared, so a browser that asks for it fetches it and
  //     keeps it.
  //   · Instrument Sans's Latin Extended subset, by the Inter script-subset
  //     argument above: fetched only when a glyph in its range appears.
  // The Map, the Report (ReportHead with the Progress page under it) and
  // Scripts (the History page, at /review) are NOT on demand: they are three
  // of the interface's six tabs, and a student who opened the app online and
  // then lost the connection expects a tab to open (issue #658). They ride in
  // the warm pass like every other tab, and install-budget-check.mjs
  // --instrument holds them there against the unchanged ceiling.
  ...(INSTRUMENT_BUILD ? [
    [/(^|\/)inter-latin-wght-normal-[^/]*\.woff2$/, 'Inter (the instrument build paints in Instrument Sans)'],
    [/(^|\/)instrument-sans-(?!latin-wght-normal)[a-z-]+-wght-normal-[^/]*\.woff2$/, 'Instrument Sans script subset']
  ] : [
    [/(^|\/)(InstrumentBar|IndexPage|MapPage|ReportHead|SignInScenes|CommandBar|ledger|instrument|instrument-sans-[a-z-]+)-[^/]*\.(js|css|woff2)$/, 'v1.1 instrument interface (flag off in this build)']
  ]),

  // The previous-year archive is reached only by a student who asks for past
  // papers, which are online-only and behind a switch. Its records, schema,
  // cited sources and coverage manifest are all behind an import(); the shell
  // carries only pyq/pyqIndex.js (ids and rungs). Warming the rest spent kB on
  // the majority who never open one, and grew with every transcribed paper —
  // install-budget-check.mjs holds the archive at 0 bytes of the measure.
  [/(^|\/)(pyqArchive|pyqCoverage|pyqSources|pyqSchema|records-[a-z0-9-]+)-[^/]*\.js$/, 'previous-year question archive'],

  // A translation catalogue is the same argument in miniature. Every install
  // would otherwise carry every language: an English reader paying to download
  // Hindi, and a Hindi reader paying for every language added after. It is
  // fetched the moment the language is switched and cached from then on, so a
  // student who reads Hindi has it offline from their first switch onwards.
  // The one case this shows is switching language while offline having never
  // done it: the strings do not arrive, the app stays in English, and the
  // choice is remembered so the next connected boot lands in Hindi — which
  // i18n/index.js spells out where setLanguage swallows the failure.
  ...TRANSLATION_ON_DEMAND,

  // The NCERT term glossary is reached only when the term bridge is switched
  // on, and is worth nothing to the install of a student who never does.
  [/(^|\/)i18n-terms-[^/]*\.js$/, 'NCERT term glossary'],

  // The Hindi legal notices, by the same argument as the Hindi catalogue: an
  // English reader should not carry 37 kB of Devanagari they will never open.
  // Legal.jsx reaches them by import() only when the page is read in Hindi,
  // and if they cannot be fetched it shows the English — the text that
  // governs — and says so, which legal-pages-check.mjs holds it to.
  [/(^|\/)legalHindi-[^/]*\.js$/, 'Hindi legal notices'],

  // The third-party licence notices, generated from the dependency licences
  // (tools/third-party-notices.mjs) and reached by import() from Legal.jsx
  // only when /third-party-notices is opened. Licence prose nobody reads
  // twice has no place in anyone's install.
  [/(^|\/)thirdPartyNotices-[^/]*\.js$/, 'third-party licence notices'],

  // Staff-only screens. ADR-0001 makes the product online-first, and these are
  // the screens a student never opens, so nothing a student does offline
  // depends on them and no student should pay to download them:
  //   · Teach — the teacher workspace. App.jsx renders it only through
  //     teacherOnly(), which redirects every other role before the lazy route
  //     is ever rendered, and only TEACHER_NAV links to it. A teacher's first
  //     open fetches it and the runtime rule keeps it from then on.
  //   · TeacherWorkspace — a teacher's class board, papers and review queue
  //     (client/src/classroom/). ClassroomPanel imports it lazily and draws it
  //     only for a signed-in account whose role is teacher; a student's
  //     inbox uses StudentClassroom, which stays in the install.
  //   · StaffOperationsPanel — the content-operations and admin console.
  //     Settings.jsx asks for it only once the signed-in cloud account reports
  //     a support or admin role, and the server authorises every call it makes
  //     regardless.
  [/(^|\/)(Teach|TeacherWorkspace|StaffOperationsPanel|MfaPanel)-[^/]*\.js$/, 'staff-only screen'],

  // The placement check: its page, the adaptive engine and the Pri-authored
  // prerequisite graph. A student opens it once after onboarding and perhaps
  // again for a retake, so it is fetched on that first open (the page and the
  // engine are both behind import()) and kept by the runtime rule from then on.
  // ADR-0001 makes the product online-first, and the one case this shows — a
  // first open with no connection — is reported by api.js as a chapter that has
  // not been downloaded yet; practice, which needs none of it, is unaffected.
  // The instrument build is the exception for the prerequisite graph itself:
  // its Map (MapPage.jsx) imports engine/prerequisites.js statically to draw
  // each chapter's strand and "needs" line, so in that build the graph is part
  // of a warmed tab, not of the placement check. Leaving it on demand there
  // made the Map crash on a first visit offline ("Failed to fetch dynamically
  // imported module"). install-budget-check.mjs --instrument now holds every
  // file a tab chunk statically imports to the install or the warm pass.
  [INSTRUMENT_BUILD
    ? /(^|\/)(Placement|placement|prerequisiteSkillsHi)-[^/]*\.js$/
    : /(^|\/)(Placement|placement|prerequisites|prerequisiteSkillsHi)-[^/]*\.js$/, 'placement check'],

  // Reviewed JEE past-paper shards (tools/jee-question-department/pack.py).
  // Only a JEE student opening a chapter that has reviewed past papers ever
  // asks for one, and only for that chapter's part; generators/index.js reaches
  // them by import() from jee-pyq-runtime.js. Exactly the placement argument:
  // fetched on first open, kept by the runtime rule, and a first open with no
  // connection is reported as a chapter not yet downloaded.
  [/(^|\/)jee-pyq-[a-z-]+-\d\d-[^/]*\.js$/, 'reviewed JEE past-paper shard'],

  // Chapter notes: the Notes page and one chunk of original revision notes per
  // class (notes/notesIndex.js), about 60 kB each. They are reached only by
  // import() when a student opens Notes, so a student who never does pays
  // nothing; the runtime /assets/ rule keeps whatever was opened, so a chapter
  // read once online is there offline from then on. The one case this shows,
  // opening Notes for the first time with no connection, Notes.jsx reports by
  // name and offers a retry; practice, which needs none of it, is unaffected.
  // The Prithagoras edition's NSW notes page and its Stage data chunks are the same
  // idea (pages/NswNotes.jsx, notes/nsw/): opened on demand, never installed.
  // Every notes data chunk is in this rule, not only the base class and stage files: a
  // class's notes load as one Promise.all of its base, supplements, figure waves and
  // Experience 3 layer (notesIndex.js), so warming the supplements without the base buys
  // nothing offline. The same holds for the NSW course bands (notes-nsw-ext1-a, …), the
  // NSW Experience 3 layers and the Olympiad topic notes, and for the loaders themselves.
  // The diagram kit rides inside the notes page chunk (NotesParts.jsx, nsw/NswParts.jsx).
  // The handwriting face of the teacher-marked page (Prithagoras): marking is online-only, so a page that shows it is already online; it is
  // fetched when the first marked page opens, then kept by the runtime cache, and is not carried in the install.
  // The marking layer of the teacher-marked page (Prithagoras, components/teacherLayer.js): needed only to look at a page just marked, which takes a connection.
  [/(^|\/)teacherLayer-[^/]*\.(js|css)$/, 'teacher-marked page layer: fetched with the first marked page'],
  [/(^|\/)patrick-hand-[^/]*\.woff2$/, 'Patrick Hand, the annotation face of the marked page: fetched with the first marked page'],
  [/(^|\/)cmu-serif-[^/]*\.woff2$/, 'CMU Serif, the notes reading face (both editions): fetched with a chapter, then kept like the chapter itself'],
  [/(^|\/)(Notes|NswNotes|notesIndex|nswNotesIndex|notes-[a-z0-9]+(-[a-z0-9]+)*)-[A-Za-z0-9_-]{8}\.(js|css)$/, 'chapter notes'],

  // "Practise this": photograph a question and practise its skill. The page
  // cannot do anything without a connection — reading the photo is a server
  // call — so installing it would only carry code that is useless offline. A
  // first open with no connection shows the route's ordinary chunk-load
  // failure; practice itself needs none of it.
  [/(^|\/)(PractisePhoto|questionPhoto)-[^/]*\.js$/, '"Practise this" photo page']
];

// The faces the first screens genuinely paint in: the Latin Inter subset for
// every word of UI, and the KaTeX faces a rendered question uses. The rest of
// KaTeX's faces are ON_DEMAND above; these are the ones a student meets in
// their first minute, so they belong in the install with the shell.
// In the instrument build the interface face is Instrument Sans, not Inter.
const BOOT_FONTS = new RegExp(`(^|/)(${INSTRUMENT_BUILD ? 'instrument-sans-latin-wght-normal' : 'inter-latin-wght-normal'}|KaTeX_(Main|Math|AMS|Size\\d)-[A-Za-z]+)-[^/]*\\.woff2$`);

// On-demand, but worth having in advance where the bytes are cheap — a browser
// that reports an unmetered 4G link, or a shell reading them off an app bundle.
// offlineWarm.js decides and the worker only obeys, because the decision needs
// facts (Data Saver, effective connection type, whether this is the native
// shell) that live on the page and not in a worker.
const OPTIONAL_WARM = /(^|\/)(ink-model|ink-engine|ink-personal|model-data|recognizer|InkAnswer|NativeInkCanvas|feedbackGeometry)-[^/]*\.js$/;

const onDemandReason = (file) => ON_DEMAND.find(([re]) => re.test(file))?.[1] || null;

function filesIn(dir, base = '') {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...filesIn(join(dir, entry.name), rel));
    else out.push(rel);
  }
  return out;
}

/**
 * What the built shell asks for before it can render anything: its entry
 * script, every modulepreload beside it, and the stylesheets, icon and manifest
 * in its head. Read out of the emitted HTML rather than listed here, so a
 * chunking change moves the boot set with it instead of silently leaving a file
 * the first paint blocks on out of the install.
 */
function referencedByShell(html) {
  const out = new Set();
  for (const m of html.matchAll(/(?:src|href)="(\/[^"]+)"/g)) out.add(m[1].slice(1));
  return out;
}

function precache() {
  let outDir = '';
  let swSource = '';
  return {
    name: 'pri-precache',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
      swSource = resolve(config.publicDir, 'sw.js');
    },
    // `writeBundle` is the correct lifecycle point: output has definitely been
    // written, while `closeBundle` can also run during a failed build before
    // `dist/` exists and mask the real error with an ENOENT from this plugin.
    writeBundle() {
      const files = filesIn(outDir).filter(f => !PRECACHE_SKIP.test(f)).sort();
      const shellRefs = referencedByShell(readFileSync(join(outDir, 'index.html'), 'utf8'));

      const boot = [];
      const warm = [];
      const optional = [];
      for (const f of files) {
        if (onDemandReason(f)) { if (OPTIONAL_WARM.test(f)) optional.push(f); continue; }
        if (f === 'index.html' || shellRefs.has(f) || BOOT_FONTS.test(f)) boot.push(f);
        else warm.push(f);
      }

      // A file the shell blocks on must never be left to the warm pass: the
      // install would report success on a cache that cannot render the app.
      for (const f of shellRefs) {
        if (files.includes(f) && onDemandReason(f)) {
          this.error(`${f} is referenced by index.html but matched the "${onDemandReason(f)}" on-demand rule — the first paint would block on a file the install does not carry`);
        }
      }

      const digest = createHash('sha256');
      for (const f of files) {
        digest.update(f).update(createHash('sha256').update(readFileSync(join(outDir, f))).digest());
      }
      const version = `pri-${digest.digest('hex').slice(0, 12)}`;
      const original = readFileSync(swSource, 'utf8');
      const filled = original
        .replace(/^const VERSION = .*$/m, `const VERSION = '${version}';`)
        .replace(/^const PRECACHE = .*$/m, `const PRECACHE = ${JSON.stringify(['/', ...boot.map(f => `/${f}`)])};`)
        .replace(/^const WARM = .*$/m, `const WARM = ${JSON.stringify(warm.map(f => `/${f}`))};`)
        .replace(/^const OPTIONAL = .*$/m, `const OPTIONAL = ${JSON.stringify(optional.map(f => `/${f}`))};`);
      if (filled === original) this.error('sw.js has no VERSION/PRECACHE/WARM/OPTIONAL lines to fill — the precache would be empty');
      writeFileSync(join(outDir, 'sw.js'), filled);
    }
  };
}

function releaseIdentityManifest(identity) {
  return {
    name: 'pri-release-identity',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'release.json',
        source: `${JSON.stringify(identity, null, 2)}\n`
      });
    }
  };
}

// The edition's brand (plan E4, docs/brand/editions-decision.md): index.html's
// %PRI_…% placeholders, manifest.webmanifest, the favicon, the splash and the
// app icons all come from the edition this build resolved (PRI_EDITION), from
// client/brand/<edition>/, and the build carries no other edition's files.
// The app reads its own name, cut and wordmark from the edition record
// (editionRecordPlugin below, plan E2), which carries them for this edition
// alone, so no bundle holds the other edition's name, accent or wordmark.
// The assets are emitted in generateBundle, before pri-precache's writeBundle
// lists dist/, so the service worker installs them. The development server
// serves the same files from the same place.
const BRAND_TYPES = { '.svg': 'image/svg+xml', '.png': 'image/png' };
export function editionBrand(edition) {
  const manifest = `${JSON.stringify(webManifest(edition), null, 2)}\n`;
  return {
    name: 'pri-edition-brand',
    transformIndexHtml: { order: 'pre', handler: html => brandIndexHtml(html, edition) },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: manifest });
      for (const rel of WEB_FILES) this.emitFile({ type: 'asset', fileName: rel, source: readFileSync(brandFile(edition, rel)) });
      // The share image an edition's og:image names (index.html, edition-brand.mjs); only an edition with a `share` record has one.
      const share = editionOf(edition).identity.share;
      if (share) this.emitFile({ type: 'asset', fileName: share.image, source: readFileSync(brandFile(edition, share.image)) });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url || '').split('?')[0].slice(1);
        if (path === 'manifest.webmanifest') {
          res.setHeader('Content-Type', 'application/manifest+json');
          return res.end(manifest);
        }
        if (!WEB_FILES.includes(path) && path !== editionOf(edition).identity.share?.image) return next();
        res.setHeader('Content-Type', BRAND_TYPES[path.slice(path.lastIndexOf('.'))]);
        return res.end(readFileSync(brandFile(edition, path)));
      });
    }
  };
}

// An edition ships only the languages it offers (client/edition.config.mjs
// `languages`). Prithagoras offers English only, so its build carries no Hindi
// catalogue and no Hindi legal notices: those modules load as an empty stub
// and the 460 kB catalogue and its sibling are never emitted, installed or
// warmed. Nothing in such a build can select Hindi: i18n/languages.js is
// transformed so every switch lists only the offered languages and any stored,
// synced or typed value is clamped to them. A build that offers the
// language is untouched, byte for byte.
// The module files a registered language owns, by the repository's naming:
// its string catalogue (strings.<id>.js) and its legal notices (legal<English
// name>.js, where it has them). Derived from the registration table, so the
// build config names no language by hand.
const languageModules = l => [`strings.${l.id}.js`, `legal${l.english}.js`];
export function unofferedLanguageModules(edition, languages = LANGUAGES) {
  const offered = editionOf(edition).languages;
  return languages.filter(l => l.load && !offered.includes(l.id)).flatMap(l => languageModules(l).map(f => `src/i18n/${f}`));
}
/**
 * i18n/languages.js as an edition that offers fewer languages sees it: the
 * switch list (LANGUAGES) and cleanLanguage cover only the offered ones, so a
 * stored, synced or typed value naming another is English, while isLanguage
 * and the table behind it still know every registered language (the edition
 * table is validated against them). Every export keeps its place, so the
 * chunks that import them are unchanged. Each edit must find its text exactly
 * once or the build stops, so a change to languages.js cannot quietly turn the
 * clamp off.
 */
export function clampLanguagesSource(code, offered) {
  const ids = JSON.stringify([...offered]);
  const edits = [
    ['export const LANGUAGES = [', 'const REGISTERED_LANGUAGES = ['],
    ['\n];\n', `\n];\nexport const LANGUAGES = REGISTERED_LANGUAGES.filter(l => ${ids}.includes(l.id));\n`],
    ['const BY_ID = new Map(LANGUAGES.map(', 'const BY_ID = new Map(REGISTERED_LANGUAGES.map('],
    ['export const cleanLanguage = raw => (isLanguage(raw) ? raw : DEFAULT_LANGUAGE);', `export const cleanLanguage = raw => (isLanguage(raw) && ${ids}.includes(raw) ? raw : DEFAULT_LANGUAGE);`]
  ];
  let out = code;
  for (const [from, to] of edits) {
    if (!out.includes(from)) throw new Error(`i18n/languages.js changed: cannot clamp languages to the edition (missing ${JSON.stringify(from.slice(0, 50))})`);
    out = out.replace(from, () => to);
  }
  return out;
}
export function editionLanguages(edition) {
  const dropped = unofferedLanguageModules(edition);
  const offered = editionOf(edition).languages;
  return {
    name: 'pri-edition-languages',
    enforce: 'pre',
    load(id) {
      const clean = id.split('?')[0].replace(/\\/g, '/');
      if (dropped.some(rel => clean.endsWith(`/${rel}`))) return 'export default {};\n';
      // The en-AU wording belongs to the Prithagoras edition alone (i18n/strings.au.js, read by i18n/core.js behind an
      // EDITION_ID check the bundler cannot fold away). Any other edition loads it empty, so its core chunk carries none of
      // it; the object used to ride along harmlessly until it named the edition ("Prithagoras stores the student's name").
      if (edition !== 'prithagoras' && clean.endsWith('/src/i18n/strings.au.js')) return 'export const AU_STRINGS = Object.freeze({});\nexport const AU_EXTRA_STRINGS = Object.freeze({});\nexport const AU_FINAL_ANSWER_NOTE = Object.freeze({});\nexport const AU_STATED_VALUES = Object.freeze({});\n';
      return null;
    },
    transform(code, id) {
      if (!dropped.length || !id.split('?')[0].replace(/\\/g, '/').endsWith('/src/i18n/languages.js')) return null;
      return { code: clampLanguagesSource(code, offered), map: null };
    }
  };
}

// The app's own edition record (plan E2). client/src/platform/edition-record.js
// is the one module that reads the edition table; a build or dev server loads
// this edition's record in its place, so a bundle knows its own edition's
// defaults (course, languages, locale, currency) and nothing of the other's.
// A real build passes mustLoad: if the replacement never happened (the module
// moved, or its path stopped matching), the bundle would carry the default
// edition's record and the whole table while features.json named this
// edition, so the build stops instead.
export const EDITION_RECORD_MODULE = fileURLToPath(new URL('./src/platform/edition-record.js', import.meta.url));
export function editionRecordPlugin(edition, { mustLoad = false } = {}) {
  let replaced = false;
  return {
    name: 'pri-edition-record',
    load(id) {
      if (id.split('?')[0] !== EDITION_RECORD_MODULE) return null;
      replaced = true;
      return editionRecordModule(edition);
    },
    buildEnd(error) {
      if (mustLoad && !error && !replaced) this.error(`pri-edition-record: ${EDITION_RECORD_MODULE} was never loaded, so this build does not carry the ${edition} record`);
    }
  };
}

// The legal notices of the edition (plan: Prithagoras notices). The app's legal
// page (src/pages/Legal.jsx) imports the Indian notices, written for the DPDP Act
// and naming a Grievance Officer. A Prithagoras build must never carry them, so
// for that edition this plugin points each of the page's imports at the
// Australian notices in docs/legal/au/ (privacy, terms, refund policy, contact,
// and their own review-status.json) and replaces the Hindi notices with an empty
// set. A build then checks every file it is about to write for the Indian
// notices' own words and stops if it finds one: the guarantee is checked on the
// output, not assumed from the wiring. Priyabhata builds are untouched.
export const LEGAL_PAGE_MODULE = fileURLToPath(new URL('./src/pages/Legal.jsx', import.meta.url));
const LEGAL_DOCS = fileURLToPath(new URL('../docs/legal/', import.meta.url));
const NO_HINDI_LEGAL = '\0pri-legal-hindi-none';
export const INDIA_LEGAL_WORDS = /DPDP|Digital Personal Data Protection|Data Protection Board|Grievance Officer|grievance officer/;
export const AU_LEGAL_FILES = Object.freeze(['privacy.md', 'terms.md', 'refund-policy.md', 'contact.md', 'review-status.json']);
export function legalRedirect(edition, source, importer) {
  if (edition !== 'prithagoras' || String(importer || '').split('?')[0] !== LEGAL_PAGE_MODULE) return null;
  const doc = /docs\/legal\/(privacy|terms|refund-policy)\.md\?raw$/.exec(source);
  if (doc) return `${LEGAL_DOCS}au/${doc[1]}.md?raw`;
  if (/docs\/legal\/grievance\.md\?raw$/.test(source)) return `${LEGAL_DOCS}au/contact.md?raw`;
  if (/docs\/legal\/review-status\.json$/.test(source)) return `${LEGAL_DOCS}au/review-status.json`;
  if (/i18n\/legalHindi\.js$/.test(source)) return NO_HINDI_LEGAL;
  return null;
}
export function editionLegalPlugin(edition) {
  return {
    name: 'pri-edition-legal',
    enforce: 'pre',
    buildStart() {
      if (edition !== 'prithagoras') return;
      for (const file of AU_LEGAL_FILES) {
        try { readFileSync(`${LEGAL_DOCS}au/${file}`); } catch { this.error(`pri-edition-legal: docs/legal/au/${file} is missing, so the Prithagoras build has no notice to serve`); }
      }
    },
    resolveId(source, importer) { return legalRedirect(edition, source, importer); },
    load(id) { return id === NO_HINDI_LEGAL ? 'export default {};' : null; },
    generateBundle(_options, bundle) {
      if (edition !== 'prithagoras') return;
      for (const [name, item] of Object.entries(bundle)) {
        const text = item.type === 'chunk' ? item.code : typeof item.source === 'string' ? item.source : Buffer.from(item.source || '').toString('utf8');
        const hit = INDIA_LEGAL_WORDS.exec(text);
        if (hit) this.error(`pri-edition-legal: the Prithagoras build would ship "${hit[0]}" in ${name}: the Indian notices must not reach this edition`);
      }
    }
  };
}

// Build-time feature flags (client/src/platform/features.js). A production
// build is OFF unless its environment says PRI_FEATURE_<NAME>=1; development
// (`vite` serve) is ON. Test harnesses that build set the variable themselves.
export const FEATURE_FLAGS = Object.freeze(['PLACEMENT', 'TUTOR']);
// The FEATURE_FLAGS a shipping build may turn on at an owner's GO, by building
// with PRI_FEATURE_<NAME>=1. The generated iPad bundles must then carry exactly
// what that build asked for: on only when the release environment says =1, off
// otherwise. Every other FEATURE_FLAG is still required off. TUTOR: the owner
// decides at GO (premium plan F11); the server keeps its own PRI_FEATURE_TUTOR.
export const SHIPPABLE_FEATURE_FLAGS = Object.freeze(['TUTOR']);
// Flags built and recorded in features.json like the ones above, but not yet
// asserted off in the generated iPad bundles (client/test/ios-bundle-features-
// check.mjs, run by the CI build job right after `npm run sync:ios`). Move a
// name into FEATURE_FLAGS once every build that ships is made with it off.
//   EXTENDED_TRACKS — the Olympiad track and the Teacher role in onboarding,
//   classroom panels for students (src/platform/features.js).
//   EXAM_HANDWRITING — handwriting as an input in TIMED exams (the exam room's
//   "Write by hand"). Off: a paper offers Type only, so no path can leave
//   unread handwriting on a paper. On: the frozen-page / pending / Retry
//   checking flow of server/platform/exams.js applies.
// The interface is not a flag any more: `instrument` is recorded beside the
// flags (features.json, __PRI_FEATURE_INSTRUMENT__) so the bundles can be held
// to it, but its value comes from client/interface.config.mjs in every build and
// on the development server alike.
export const PENDING_FEATURE_FLAGS = Object.freeze(['EXTENDED_TRACKS', 'EXAM_HANDWRITING', 'PAST_PAPERS', 'PARENT_REPORT', 'LIBRARY', 'EXAM_DESK', 'EXPORTS', 'NSW_EXAMS', 'SYLLABUS_BOARD', 'TUTOR_POLICY']);
//   PAST_PAPERS — previous-year questions (src/engine/pastPapers.js). Opt-in
//   everywhere, the dev server included: off until a rights opinion exists
//   (decision D23). The server reads PRI_PAST_PAPERS=1 for the same switch.
//   PARENT_REPORT — the parent weekly report's screens ("For parents" and the
//   emailed confirm/stop page). Off until counsel has reviewed email about
//   minors (owner default D22); the server is off too unless PRI_PARENT_REPORT=on.
//   LIBRARY — the shared resource library's page (/library, ADR-0002 plan F1).
//   Off in a production build: a new student surface outside the frozen V1
//   scope ships dark until the owner turns it on. The read-only server routes
//   (/v1/resources) answer whatever the flag says.
//   EXAM_DESK — the Exam Desk's screens (/desk/:attemptId, /desk/import, and
//   "Practise at the desk" on a library paper; ADR-0002 §8 plan F4b). Off in a
//   production build until the owner's GO; it needs LIBRARY too. The server's
//   /v1/desk routes answer a signed-in student whatever the flag says.
//   EXPORTS — "Export" and "Print or save as PDF" on the Exam Desk and the
//   Progress page (plan F5). Off in a production build; files are made on the
//   device, so no server route is behind it.
//   NSW_EXAMS — Prithagoras's HSC-style timed papers on the Exams page (plan
//   G4). Off in a production build; the server has its own switch
//   (PRI_NSW_EXAMS=on), also off by default.
//   SYLLABUS_BOARD — the syllabus board, priorities and paper readiness on the
//   Progress page (both editions). Off in a production build: the Prithagoras
//   board names NSW outcome codes and focus areas to students, and whether that
//   needs NESA permission is an open question (research §5.7). The owner turned
//   it on for a Prithagoras build on 18 Nov 2026 (featureStates); it stays off for Priyabhata.
//   TUTOR_POLICY — the tutor policy's "smallest next step" panel above the hint
//   ladder (src/engine/tutorPolicy.js, src/components/HelpPlan.jsx). Opt-in
//   everywhere, the dev server included: turning it on is an owner decision,
//   and the server answers 404 too unless PRI_FEATURE_TUTOR_POLICY=1.
const OPT_IN_FLAGS = new Set(['PAST_PAPERS', 'TUTOR_POLICY']);
const flagKey = name => name.toLowerCase().replace(/_([a-z])/g, (_, c) => c.toUpperCase());
export function featureStates(command, env = process.env) {
  // Owner decision 18 Nov 2026: the syllabus board is ON in a Prithagoras build (NESA outcome codes beside our own
  // descriptions; the wording guard in hsc-priorities-check.mjs holds the text). PRI_FEATURE_SYLLABUS_BOARD=0 still
  // switches it off; a Priyabhata build keeps it off until it is turned on explicitly.
  const defaultOn = name => name === 'SYLLABUS_BOARD' && resolveEdition(env) === 'prithagoras' && env.PRI_FEATURE_SYLLABUS_BOARD !== '0';
  const on = name => (command === 'build' || OPT_IN_FLAGS.has(name) ? env[`PRI_FEATURE_${name}`] === '1' || defaultOn(name) : env[`PRI_FEATURE_${name}`] !== '0');
  // The regional edition (client/edition.config.mjs, ADR-0002) this build
  // serves: PRI_EDITION, unset = Priyabhata. An unknown value stops the build.
  return { ...Object.fromEntries([...FEATURE_FLAGS, ...PENDING_FEATURE_FLAGS].map(name => [flagKey(name), on(name)])), instrument: INSTRUMENT_BUILD, skin: INTERFACE_SKIN, edition: resolveEdition(env) };
}
export function featureDefines(command, env = process.env) {
  const states = featureStates(command, env);
  return {
    __PRI_FEATURE_PLACEMENT__: JSON.stringify(states.placement),
    __PRI_FEATURE_EXTENDED_TRACKS__: JSON.stringify(states.extendedTracks),
    __PRI_FEATURE_EXAM_HANDWRITING__: JSON.stringify(states.examHandwriting),
    __PRI_FEATURE_INSTRUMENT__: JSON.stringify(states.instrument),
    __PRI_FEATURE_PAST_PAPERS__: JSON.stringify(states.pastPapers),
    __PRI_FEATURE_PARENT_REPORT__: JSON.stringify(states.parentReport),
    __PRI_FEATURE_LIBRARY__: JSON.stringify(states.library),
    __PRI_FEATURE_EXAM_DESK__: JSON.stringify(states.examDesk),
    __PRI_FEATURE_EXPORTS__: JSON.stringify(states.exports),
    __PRI_FEATURE_NSW_EXAMS__: JSON.stringify(states.nswExams),
    __PRI_FEATURE_SYLLABUS_BOARD__: JSON.stringify(states.syllabusBoard),
    __PRI_FEATURE_TUTOR_POLICY__: JSON.stringify(states.tutorPolicy),
    __PRI_INTERFACE_SKIN__: JSON.stringify(states.skin),
    __PRI_EDITION__: JSON.stringify(states.edition),
    // Which notes page this build carries: a literal, so the other edition's page and its whole notes data are
    // dead code and are not emitted (App.jsx; client/test/nsw-notes-no-india-check.mjs).
    __PRI_NOTES_PAGE__: JSON.stringify(states.edition === 'prithagoras' ? 'nsw' : 'india'),
    // Rapid Fire and Match (owner decision, 19 Nov 2026: hidden in Prithagoras): a literal, so a build without them
    // holds neither page, nor their chunks, in the install (App.jsx).
    // True only in a Prithagoras build: a literal, so Priyabhata's build holds neither the not-found page nor
    // anything it alone needs, and Prithagoras's holds none of India's NCERT Class 8 and 9 sections (App.jsx, pages/Practice.jsx).
    __PRI_AU_BUILD__: JSON.stringify(states.edition === 'prithagoras'),
    __PRI_GAMES__: JSON.stringify(editionOf(states.edition).games !== false),
    // Plan E5: false in a build of an edition with no payment provider, so its
    // bundle holds no purchase flow at all (client/src/platform/nativeBilling.js).
    __PRI_PREMIUM_ON_SALE__: JSON.stringify(editionOf(states.edition).billing.providers.length > 0),
    // True where the edition lists the App Store or Google Play (Prithagoras sells on the web through Stripe only).
    __PRI_STORE_BILLING__: JSON.stringify(editionOf(states.edition).billing.providers.some(p => p === 'apple' || p === 'google'))
  };
}

// The flags a build was made with, written beside it as features.json so the
// generated iPad bundles can be checked for a flag-on test build synced by
// mistake (client/test/ios-bundle-features-check.mjs). Records every known
// PRI_FEATURE_* flag, including ones whose code lives on other branches.
function featureManifest(states) {
  return {
    name: 'pri-feature-manifest',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'features.json', source: `${JSON.stringify(states, null, 2)}\n` });
    }
  };
}

export default defineConfig(({ command }) => {
  const releaseIdentity = resolveReleaseIdentity({ production: command === 'build', env: applyDeploymentPrecedence(process.env) });
  // The AI tutor ships dark: off in every production build unless it was made
  // with PRI_FEATURE_TUTOR=1 (staging), on for the development server. See
  // src/tutor/flag.js and the frozen V1 scope (docs/release/PRI_V1_RELEASE_SCOPE.md).
  const tutorFlag = String(process.env.PRI_FEATURE_TUTOR || '').trim();
  const featureTutor = tutorFlag === '1' ? true : tutorFlag === '0' ? false : command !== 'build';
  return {
    define: {
      ...featureDefines(command),
      __PRI_FEATURE_TUTOR__: JSON.stringify(featureTutor),
      __PRI_PRODUCTION_BUILD__: JSON.stringify(command === 'build'),
      __PRI_BUILD_SHA__: JSON.stringify(command === 'build' ? String(releaseIdentity.releaseSha || '') : '')
    },
    plugins: [react(), editionRecordPlugin(featureStates(command).edition, { mustLoad: command === 'build' }), editionLegalPlugin(featureStates(command).edition), editionBrand(featureStates(command).edition), editionLanguages(featureStates(command).edition), releaseIdentityManifest(releaseIdentity), featureManifest({ ...featureStates(command), tutor: featureTutor }), precache()],
    server: { port: 5173 },
    build: {
      outDir: 'dist',
      // The native iPad shell is a WKWebView on iOS 16 and clears this target.
      target: ['es2022', 'safari15', 'chrome91', 'firefox89', 'edge91'],
      rollupOptions: {
        output: {
          codeSplitting: { includeDependenciesRecursively: false, groups: CHUNK_GROUPS }
        }
      }
    }
  };
});
