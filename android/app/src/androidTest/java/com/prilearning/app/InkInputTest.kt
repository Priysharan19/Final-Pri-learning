// ─────────────────────────────────────────────────────────────────────────────
// Pri Learning · Android handwriting input through the shared web canvas (CP-09)
//
// Real MotionEvents — finger (TOOL_TYPE_FINGER) and stylus (TOOL_TYPE_STYLUS,
// with pressure) — injected into the WebView over the shared InkCanvas, the same
// component iPad-in-browser and phones use. No Kotlin drawing or recognition.
// Asserted:
//   · a finger stroke arrives as pointerType "touch" and is drawn;
//   · a stylus stroke arrives as pointerType "pen", with pressure, and is drawn;
//   · after a pen has been seen, a finger touch is rejected (palm rejection)
//     until the Finger toggle is on; then fingers write again;
//   · the shell reports stylusSeen live (device.facts);
//   · rotation keeps the ink;
//   · the server reads the handwriting on the student's explicit Mark press,
//     and its scripted below-floor reading is not marked as mathematical work.
// Automatic first-use consent is independently exercised in tour-auto-read.js.
// Stroke metrics (events, samples, kept points, gaps, delivery latency) are
// logged as SYNTHETIC / EMULATOR evidence. Injected input says nothing about
// real finger, S Pen or USI quality — that stays a physical gate.
// ─────────────────────────────────────────────────────────────────────────────
package com.prilearning.app

import android.content.pm.ActivityInfo
import android.os.SystemClock
import android.util.Log
import android.view.InputDevice
import android.view.MotionEvent
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

@RunWith(AndroidJUnit4::class)
class InkInputTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()

    private fun eval(s: ActivityScenario<MainActivity>, js: String): String {
        var out = "null"
        val latch = CountDownLatch(1)
        s.onActivity { act ->
            val wv: WebView = act.webView ?: run { latch.countDown(); return@onActivity }
            wv.evaluateJavascript("(function(){try{var r=($js);if(r&&r.nodeType)r=true;return JSON.stringify(r);}catch(e){return JSON.stringify('ERR '+e.message);}})()") { v ->
                out = (JSONTokener(v ?: "null").nextValue() as? String) ?: "null"
                latch.countDown()
            }
        }
        latch.await(10, TimeUnit.SECONDS)
        return out
    }

    private fun waitFor(s: ActivityScenario<MainActivity>, js: String, timeoutMs: Long = 45_000): String {
        val end = System.currentTimeMillis() + timeoutMs
        var last = "null"
        while (System.currentTimeMillis() < end) {
            last = eval(s, js)
            if (last != "null" && last != "false" && last != "\"\"" && !last.startsWith("\"ERR")) return last
            Thread.sleep(250)
        }
        throw AssertionError("timed out waiting for: $js (last=$last)")
    }

    private val byLabel = "function(l){return [].slice.call(document.querySelectorAll('button')).find(function(b){return (b.getAttribute('aria-label')||b.textContent.trim())===l;});}"

    /** Base-canvas ink pixels (alpha > 0), the committed strokes. */
    private fun inkPixels(s: ActivityScenario<MainActivity>): Int = eval(s, """(function(){var c=document.querySelector('.editor-shell .ink-canvas-base')||document.querySelector('.ink-canvas-base');
        if(!c||!c.width)return -1;var d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;var n=0;for(var i=3;i<d.length;i+=4)if(d[i]>0)n++;return n;})()""").toIntOrNull() ?: -1

    private fun canvasWidth(s: ActivityScenario<MainActivity>): Int =
        eval(s, "(function(){var c=document.querySelector('.editor-shell .ink-canvas-base')||document.querySelector('.ink-canvas-base');return c?c.width:-1;})()").toIntOrNull() ?: -1

    /** Ink pixels in a horizontal band of the committed canvas (fractions of its height). */
    private fun bandPixels(s: ActivityScenario<MainActivity>, from: Float, to: Float): Int = eval(s, """(function(){var c=document.querySelector('.editor-shell .ink-canvas-base')||document.querySelector('.ink-canvas-base');
        if(!c||!c.width)return -1;var y0=Math.floor(c.height*$from),y1=Math.ceil(c.height*$to);var d=c.getContext('2d').getImageData(0,y0,c.width,y1-y0).data;var n=0;for(var i=3;i<d.length;i+=4)if(d[i]>0)n++;return n;})()""").toIntOrNull() ?: -1

    /**
     * One evaluateJavascript round trip that tells its three ways of saying
     * nothing apart: "gone" (the shell holds no WebView: the renderer died),
     * "silent" (no callback inside `waitMs`), or the raw callback value.
     */
    private fun probe(s: ActivityScenario<MainActivity>, js: String, waitMs: Long): String {
        var out = "silent"
        val latch = CountDownLatch(1)
        s.onActivity { act ->
            val wv: WebView = act.webView ?: run { out = "gone"; latch.countDown(); return@onActivity }
            wv.evaluateJavascript("(function(){try{return JSON.stringify($js);}catch(e){return JSON.stringify('ERR '+e.message);}})()") { v ->
                out = v ?: "null"
                latch.countDown()
            }
        }
        latch.await(waitMs, TimeUnit.MILLISECONDS)
        return out
    }

    private fun metrics(s: ActivityScenario<MainActivity>): JSONObject {
        // evaluateJavascript can transiently return JSON null while WebView is
        // committing an injected MotionEvent, and API 33's AOSP WebView may
        // hand the JSON object back with one fewer string-encoding layer than
        // newer WebViews. On the hosted API 33 image a callback issued right
        // after an injected stroke has also failed to arrive for 10 s
        // (2026-10-09, run 37987037176) — and one eval that waits 10 s for its
        // callback is not a retry. So each round trip is bounded and asked
        // again until the page answers; either encoding is accepted, no stroke
        // assertion below is weakened, and a page that never answers still
        // fails, saying which kind of silence it was.
        val js = "window.__PRI_INK_METRICS__||{strokes:[],rejected:{touchAfterPen:0},cancels:0}"
        val end = System.currentTimeMillis() + 30_000
        val seen = mutableListOf<String>()
        while (System.currentTimeMillis() < end) {
            val raw = probe(s, js, 2_500)
            if (raw == "gone") throw AssertionError("the WebView renderer is gone: ink metrics cannot be read (earlier: $seen)")
            if (raw != "silent" && raw != "null") {
                var decoded: Any? = JSONTokener(raw).nextValue()
                if (decoded is String) decoded = JSONTokener(decoded).nextValue()
                if (decoded is JSONObject) return decoded
                throw AssertionError("ink metrics were not a JSON object: $raw")
            }
            if (seen.size < 16) seen += raw
            Thread.sleep(250)
        }
        throw AssertionError("ink metrics were never answered in 30 s (each try: $seen)")
    }

    /** The fixture's existing, read-only oracle — no answers are requested. */
    private fun completedMarks(): Int {
        val args = InstrumentationRegistry.getArguments()
        val base = args.getString("priOracle", "")
        val token = args.getString("priOracleToken", "")
        assertTrue("the read-only grade oracle is configured", base.isNotEmpty() && token.isNotEmpty())
        val conn = java.net.URL("$base/marked").openConnection() as java.net.HttpURLConnection
        conn.connectTimeout = 10_000; conn.readTimeout = 10_000
        conn.setRequestProperty("X-Pri-Oracle", token)
        return try {
            assertEquals("the fixture oracle answers /marked", 200, conn.responseCode)
            JSONObject(conn.inputStream.bufferedReader().readText()).getJSONArray("completed").length()
        } finally { conn.disconnect() }
    }

    /** One stroke of real MotionEvents across the canvas at height fraction fy. */
    private fun stroke(s: ActivityScenario<MainActivity>, tool: Int, fy: Float, fx0: Float = 0.2f, fx1: Float = 0.6f, steps: Int = 24) {
        // After a toolbar mode change the canvas can reflow outside the actual
        // app window. On API 33 a targeted instrumentation MotionEvent outside
        // that window throws, rather than reaching the shared canvas at all.
        // Recenter before the real input and fail with coordinates if the full
        // stroke would still leave the WebView: never fabricate page events.
        val loc = IntArray(2)
        val viewSize = IntArray(2)
        var l = 0f
        var t = 0f
        var w = 0f
        var h = 0f
        var dpr = 1f
        var x0 = 0f
        var x1 = 0f
        var y0 = 0f
        var y1 = 0f
        // On API 33, the WebView may retain its landscape CSS rectangle for
        // several frames after Activity reports portrait. Wait for the live
        // rectangle to fit the actual WebView before injecting MotionEvents.
        // A persistently offscreen canvas still FAILS with both coordinate
        // spaces in the diagnostic: no fake events and no skipped strokes.
        val deadline = System.currentTimeMillis() + 20_000
        var fits = false
        var layout = ""
        do {
            assertEquals("the ink canvas can be brought into view", "true", eval(s,
                "(function(){var c=[].slice.call(document.querySelectorAll('.ink-canvas')).pop();if(!c)return false;c.scrollIntoView({block:'center',inline:'center'});return true;})()"))
            Thread.sleep(250)
            val rect = waitFor(s, "(function(){var c=[].slice.call(document.querySelectorAll('.ink-canvas')).pop();var r=c.getBoundingClientRect();return [r.left,r.top,r.width,r.height,window.devicePixelRatio,window.innerWidth,window.innerHeight].join(',');})()")
            val parts = rect.trim('"').split(',').map { it.toFloat() }
            l = parts[0]; t = parts[1]; w = parts[2]; h = parts[3]; dpr = parts[4]
            layout = "cssViewport=${parts[5]}x${parts[6]}, canvas=$rect"
            s.onActivity { val web = it.webView!!; web.getLocationOnScreen(loc); viewSize[0] = web.width; viewSize[1] = web.height }
            x0 = loc[0] + (l + w * fx0) * dpr
            x1 = loc[0] + (l + w * fx1) * dpr
            y0 = loc[1] + (t + h * fy - 4f) * dpr
            y1 = loc[1] + (t + h * fy + 4f) * dpr
            fits = minOf(x0, x1) >= loc[0] && maxOf(x0, x1) < loc[0] + viewSize[0] &&
                y0 >= loc[1] && y1 < loc[1] + viewSize[1]
        } while (!fits && System.currentTimeMillis() < deadline)
        assertTrue("canvas input bounds exceed app WebView after reflow: x=$x0..$x1, y=$y0..$y1, window=${loc[0]},${loc[1]}+${viewSize[0]}x${viewSize[1]}; $layout", fits)
        // A rectangle inside the native view is not sufficient: a consent
        // scrim or another editor can cover it. Diagnose this before issuing
        // the real MotionEvents, never replace them with DOM events.
        val hit = eval(s, """(function(){var c=[].slice.call(document.querySelectorAll('.ink-canvas')).pop();
            var r=c.getBoundingClientRect();var e=document.elementFromPoint(r.left+r.width*$fx0,r.top+r.height*$fy+4);
            return e===c?true:{target:e?e.className:null,permission:!!document.querySelector('[data-reader-permission-sheet]')};})()""")
        assertEquals("the actual stroke starts on the live, unobscured canvas: $hit", "true", hit)
        val stylus = tool == MotionEvent.TOOL_TYPE_STYLUS || tool == MotionEvent.TOOL_TYPE_ERASER
        val props = arrayOf(MotionEvent.PointerProperties().apply { id = 0; toolType = tool })
        val source = if (stylus) InputDevice.SOURCE_STYLUS or InputDevice.SOURCE_TOUCHSCREEN else InputDevice.SOURCE_TOUCHSCREEN
        val down = SystemClock.uptimeMillis()
        fun send(action: Int, i: Int) {
            val f = i.toFloat() / steps
            val coords = arrayOf(MotionEvent.PointerCoords().apply {
                x = loc[0] + (l + w * (fx0 + (fx1 - fx0) * f)) * dpr
                y = loc[1] + (t + h * fy + (if (i % 2 == 0) 4f else -4f)) * dpr
                pressure = if (stylus) 0.35f + 0.5f * f else 1f
                size = if (stylus) 0.01f else 0.1f
            })
            val ev = MotionEvent.obtain(down, down + i * 8L, action, 1, props, coords, 0, 0, 1f, 1f, 0, 0, source, 0)
            instrumentation.sendPointerSync(ev)
            ev.recycle()
        }
        send(MotionEvent.ACTION_DOWN, 0)
        for (i in 1 until steps) send(MotionEvent.ACTION_MOVE, i)
        send(MotionEvent.ACTION_UP, steps)
        Thread.sleep(300)
    }

    @Test
    fun fingerAndStylusWriteThroughTheSharedCanvas() {
        var supported = false
        AccountFirst.useFixtureServer()
        ActivityScenario.launch(MainActivity::class.java).use { s ->
            s.onActivity { supported = it.webView != null }
            assumeTrue("the WebView is below the floor on this image", supported)
            // Account-first (#477): Home only once the gate has let the signed-in student in.
            waitFor(s, AccountFirst.HOME_OPEN, 90_000)
            val marksBefore = completedMarks()
            // This is the manual-read gesture scenario. The current product
            // defaults to automatic reading (and first-use consent can cover
            // the canvas after a pause). Use the real supported device
            // preference, not a mock permission or disabled reader.
            val wasManual = eval(s, "localStorage.getItem('pri.autoRead')==='off'") == "true"
            assertEquals("manual reading preference is set for this gesture scenario", "true",
                eval(s, "(function(){localStorage.setItem('pri.autoRead','off');return localStorage.getItem('pri.autoRead')==='off';})()"))
            try {
            // Observe actual server replies through the native bridge. The
            // typed reading is now deliberately hidden before marking; do not
            // force it onto the screen or intercept/change a request. Keep
            // only the synthetic reader's evidence and the count of grades.
            assertEquals("the native server-response observer is installed", "true", eval(s, """(function(){
                window.__inkTestReads=[];window.__inkTestGrades=0;
                window.__inkTestReply=function(e){try{var m=JSON.parse(e.data),r=m.result;
                    if(!m.ok||!r||typeof r.body!=='string'||r.status<200||r.status>=300)return;
                    var b=JSON.parse(r.body),t=b.transcription;
                    if(t&&typeof t.text==='string')window.__inkTestReads.push({engine:t.engine,text:t.text,
                        confidence:t.confidence,floor:t.confidenceFloor,needsConfirmation:t.needsConfirmation});
                    if(b.authoritative===true&&(typeof b.attemptId==='string'||b.resolved===true))window.__inkTestGrades++;
                }catch(_){}};
                priBridge.addEventListener('message',window.__inkTestReply);return true;})()"""))
            // Exercise real app navigation, as the passing ShellJourneyTest
            // does. A synthetic popstate need not mount the React route.
            // Still require a genuine Practice question before any ink check.
            waitFor(s, """(function(){
                window.__PRI_INK_METRICS_ENABLED__=true;
                var link=[].slice.call(document.querySelectorAll('a[href="/practice"]'))
                    .find(function(a){return a.offsetParent;});
                if(!link)return false;
                link.click();
                return true;
            })()""")
            try {
                waitFor(s, "document.querySelector('.q-prompt') && location.pathname === '/practice'", 60_000)
            } catch (e: AssertionError) {
                val state = eval(s, """(function(){
                    var gate=document.querySelector('[data-testid="account-activation-gate"]');
                    var main=document.querySelector('main#main');
                    return JSON.stringify({
                        path: location.pathname,
                        gate: gate ? gate.getAttribute('data-activation-status') : null,
                        question: !!document.querySelector('.q-prompt'),
                        workspace: !!document.querySelector('.qpage'),
                        main: main ? main.textContent.trim().slice(0,350) : null
                    });
                })()""")
                Log.e("PRITEST", "Practice navigation reached no issued question: $state", e)
                throw AssertionError("Practice navigation did not render the question: $state", e)
            }

            // A question that offers handwriting.
            var writable = false
            for (i in 0 until 14) {
                if (eval(s, "!!($byLabel)('Write: answer by handwriting')") == "true") { writable = true; break }
                eval(s, "(function(){var n=document.querySelector('.ctx-next');if(n)n.click();return true;})()")
                Thread.sleep(1100)
            }
            assertTrue("a question offering handwriting was found", writable)
            eval(s, "($byLabel)('Write: answer by handwriting').click()")
            waitFor(s, "document.querySelectorAll('.ink-canvas').length > 0")
            eval(s, "[].slice.call(document.querySelectorAll('.ink-canvas')).pop().scrollIntoView({block:'center'})")
            Thread.sleep(600)
            assertEquals("the canvas starts empty", 0, inkPixels(s))

            // ── finger ────────────────────────────────────────────────────────
            stroke(s, MotionEvent.TOOL_TYPE_FINGER, 0.3f)
            var m = metrics(s)
            val finger = m.getJSONArray("strokes").getJSONObject(m.getJSONArray("strokes").length() - 1)
            assertEquals("a finger arrives as pointerType touch", "touch", finger.getString("pointerType"))
            assertTrue("the finger stroke is drawn (${inkPixels(s)} px)", inkPixels(s) > 50)
            val afterFinger = inkPixels(s)

            // ── stylus ───────────────────────────────────────────────────────
            eval(s, """(function(){window.__f0=null;priBridge.addEventListener('message',function(e){try{var x=JSON.parse(e.data);if(x.id==='t-facts0')window.__f0=x;}catch(_){}});
                priBridge.postMessage(JSON.stringify({v:1,id:'t-facts0',cap:'device',op:'facts',payload:{}}));return true;})()""")
            assertEquals("before any stylus event the shell has not seen a stylus", "\"false\"",
                waitFor(s, "window.__f0 && window.__f0.ok && String(window.__f0.result.stylusSeen)"))
            stroke(s, MotionEvent.TOOL_TYPE_STYLUS, 0.55f)
            StoreShots.shot("03-write")
            m = metrics(s)
            val pen = m.getJSONArray("strokes").getJSONObject(m.getJSONArray("strokes").length() - 1)
            assertEquals("a stylus arrives as pointerType pen", "pen", pen.getString("pointerType"))
            assertTrue("the stylus pressure varies along the stroke", pen.getBoolean("pressureVaried"))
            assertTrue("the stylus stroke is drawn", inkPixels(s) > afterFinger)
            assertTrue("no injected samples are lost before the canvas (${pen.getInt("samples")} samples, ${pen.getInt("keptPoints")} kept)",
                pen.getInt("samples") >= 20 && pen.getInt("keptPoints") >= 12)
            // device.facts through the bridge.
            eval(s, """(function(){window.__f=null;priBridge.addEventListener('message',function(e){try{var x=JSON.parse(e.data);if(x.id==='t-facts')window.__f=x;}catch(_){}});
                priBridge.postMessage(JSON.stringify({v:1,id:'t-facts',cap:'device',op:'facts',payload:{}}));return true;})()""")
            assertEquals("true", waitFor(s, "window.__f && window.__f.ok && window.__f.result.stylusSeen === true"))

            // ── palm rejection, then the Finger toggle ───────────────────────
            val strokesBefore = m.getJSONArray("strokes").length()
            val pixelsBefore = inkPixels(s)
            stroke(s, MotionEvent.TOOL_TYPE_FINGER, 0.8f)
            m = metrics(s)
            assertTrue("after a pen, a finger touch is rejected (palm) and draws nothing",
                m.getJSONObject("rejected").getInt("touchAfterPen") >= 1 && m.getJSONArray("strokes").length() == strokesBefore && inkPixels(s) == pixelsBefore)
            val fingerSwitch = """(function(){var c=[].slice.call(document.querySelectorAll('.ink-canvas-live')).pop();
                var a=c&&c.closest('.ink-answer');return a&&a.querySelector('button.ink-tool[aria-label="Draw with a finger as well as a Pencil"]');})()"""
            assertEquals("the live editor's Finger toggle is off after palm rejection", "true",
                eval(s, "(function(){var b=$fingerSwitch;return !!b&&b.getAttribute('aria-pressed')==='false';})()"))
            assertEquals("the active editor's Finger toggle can be pressed", "true",
                eval(s, "(function(){var b=$fingerSwitch;if(!b||b.disabled)return false;b.click();return true;})()"))
            waitFor(s, "(function(){var b=$fingerSwitch;return !!b&&b.getAttribute('aria-pressed')==='true';})()")
            assertEquals("no consent sheet obscures the manual-write gesture", "false",
                eval(s, "!!document.querySelector('[data-reader-permission-sheet]')"))
            val widthBefore = canvasWidth(s)
            val bandBefore = bandPixels(s, 0.7f, 0.9f)
            stroke(s, MotionEvent.TOOL_TYPE_FINGER, 0.8f)
            Thread.sleep(1000)
            m = metrics(s)
            val last = m.getJSONArray("strokes").getJSONObject(m.getJSONArray("strokes").length() - 1)
            assertTrue("with Finger on, a finger stroke is captured (strokes ${m.getJSONArray("strokes").length()} vs $strokesBefore)",
                m.getJSONArray("strokes").length() == strokesBefore + 1 && last.getString("pointerType") == "touch" && last.getInt("keptPoints") >= 12)
            if (canvasWidth(s) == widthBefore) {
                assertTrue("…and its ink appears where it was written (${bandPixels(s, 0.7f, 0.9f)} vs $bandBefore px in that band)", bandPixels(s, 0.7f, 0.9f) > bandBefore)
            } else {
                // The sheet resized under the stroke (the reading panel); CP-03 rescales
                // every stroke uniformly, so only presence can be compared.
                assertTrue("…and the sheet still holds ink after resizing", inkPixels(s) > 0)
            }

            // ── rotation keeps the ink ───────────────────────────────────────
            val beforeRotation = inkPixels(s)
            s.onActivity { it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE }
            Thread.sleep(2500)
            assertTrue("rotation keeps the strokes (${inkPixels(s)} px)", inkPixels(s) > beforeRotation / 3)
            s.onActivity { it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT }
            Thread.sleep(2000)

            // ── the stylus's own eraser end erases (USI / Wacom; S Pen button) ─
            // TOOL_TYPE_ERASER reaches the page as a pen with the eraser button
            // (buttons & 32); the shared canvas erases with it, no UI tool switch.
            val bandEmpty = bandPixels(s, 0.42f, 0.48f)
            stroke(s, MotionEvent.TOOL_TYPE_STYLUS, 0.45f, fx0 = 0.66f, fx1 = 0.86f)
            val bandInked = bandPixels(s, 0.42f, 0.48f)
            assertTrue("a stylus stroke inks the band ($bandInked vs $bandEmpty px)", bandInked > bandEmpty + 20)
            stroke(s, MotionEvent.TOOL_TYPE_ERASER, 0.45f, fx0 = 0.66f, fx1 = 0.86f)
            val bandErased = bandPixels(s, 0.42f, 0.48f)
            assertTrue("the stylus eraser end removes that stroke ($bandErased px left, was $bandInked)", bandErased <= bandEmpty + 5)

            // ── reading is the server's job (owner decision: server-only) ───
            // Current UI: Mark my working reads silently, then marks only
            // judgeable lines. The fixture's synthetic reader returns "7" at
            // .6, below the real .82 floor. Its attempt must remain unmarked.
            Thread.sleep(2000)
            assertEquals("manual mode has made no server reading while writing, erasing or rotating", "0",
                eval(s, "window.__inkTestReads.length"))
            assertEquals("no reading preview or obsolete Read button appears before marking", "false",
                eval(s, "!!document.querySelector('.ink-preview .ink-line[data-text], [data-ink-read]')"))
            // D17: the first read of a profile meets the one-time prompt naming
            // OpenAI. No server reading arrives while it is open. An install
            // that already accepted is not asked again.
            val acceptedBefore = eval(s, "(function(){try{var r=JSON.parse(localStorage.getItem('pri-reader-permission-v1')||'{}');var pid=localStorage.getItem('pri-current-profile');var p=pid&&r['p:'+pid];return !!p&&p.choice==='accepted'&&p.version===2;}catch(e){return false;}})()") == "true"
            val markButton = """(function(){var b=document.querySelector('button[data-tour="submit"]');return b&&!b.disabled&&/Mark my working/.test(b.textContent)?b:null;})()"""
            waitFor(s, "!!$markButton")
            assertEquals("the press reaches the real Mark my working button", "true",
                eval(s, "(function(){var b=$markButton;if(!b)return false;b.click();return true;})()"))
            if (!acceptedBefore) {
                val sheet = waitFor(s, """(function(){var d=document.querySelector('[data-reader-permission-sheet="ink"]');return d?d.innerText:false;})()""", 30_000)
                assertTrue("the prompt before the first read names OpenAI: $sheet", sheet.contains("OpenAI"))
                Thread.sleep(1500)
                assertEquals("no server reading arrives while the permission prompt is open", "0",
                    eval(s, "window.__inkTestReads.length"))
                assertEquals("nothing is marked while consent is outstanding", "0",
                    eval(s, "window.__inkTestGrades"))
                assertEquals("the student accepts the prompt", "true",
                    eval(s, "(function(){var b=document.querySelector('[data-reader-permission=\"accept\"]');if(!b)return false;b.click();return true;})()"))
            }
            val response = JSONObject(waitFor(s, "window.__inkTestReads.length?window.__inkTestReads[0]:false", 30_000))
            assertEquals("the server's synthetic reader supplied this actual response", "cloud-synthetic-reader", response.getString("engine"))
            assertEquals("the reading is the server reader's (synthetic stand-in), not the device's", "7", response.getString("text"))
            assertEquals("the stand-in's actual low confidence is unchanged", 0.6, response.getDouble("confidence"), 0.0001)
            assertTrue("the reading is below the server floor and is not fit for marking",
                response.getDouble("confidence") < response.getDouble("floor") && response.getBoolean("needsConfirmation"))
            waitFor(s, "!!document.querySelector('[data-final-answer-unreadable=true], [data-working-unreadable]')", 30_000)
            assertEquals("the typed reading remains hidden", "false",
                eval(s, "!!document.querySelector('.ink-preview .ink-line[data-text], [data-mp-reading]')"))
            assertEquals("this one Mark press produced exactly one server reading", "1",
                eval(s, "window.__inkTestReads.length"))
            assertEquals("the unreadable work produces no authoritative grade", "0",
                eval(s, "window.__inkTestGrades"))
            assertEquals("the fixture server's completed marks are unchanged", marksBefore, completedMarks())
            assertEquals("the question is not resolved or shown as marked", "false",
                eval(s, "!!document.querySelector('.qpage[data-phase=resolved], [data-marked-page], [data-q-marked], .editor-shell[data-marked=yes]')"))
            assertTrue("the ink is kept on the page", inkPixels(s) > 0)

            m = metrics(s)
            Log.i("PRITEST", "ink metrics (SYNTHETIC / EMULATOR): " + m.toString())
            val strokes: JSONArray = m.getJSONArray("strokes")
            for (i in 0 until strokes.length()) assertEquals("no stroke was cancelled", false, strokes.getJSONObject(i).getBoolean("cancelled"))
            } finally {
                // Restore the supported device preference and remove only our
                // observer, including on failures. No consent is fabricated.
                eval(s, "(function(){try{if(window.__inkTestReply)priBridge.removeEventListener('message',window.__inkTestReply);}catch(_){};" +
                    (if (wasManual) "localStorage.setItem('pri.autoRead','off');" else "localStorage.removeItem('pri.autoRead');") +
                    "delete window.__inkTestReply;delete window.__inkTestReads;delete window.__inkTestGrades;return true;})()")
            }
        }
    }

    /** Store listing only (-e priShots 1): a question answered by a photo. Skipped otherwise. */
    @Test
    fun storeShotPhoto() {
        assumeTrue("store screenshots only", InstrumentationRegistry.getArguments().getString("priShots", "") == "1")
        AccountFirst.useFixtureServer()
        ActivityScenario.launch(MainActivity::class.java).use { s ->
            waitFor(s, AccountFirst.HOME_OPEN, 90_000)
            eval(s, "(function(){history.pushState({},'','/practice');dispatchEvent(new PopStateEvent('popstate'));return true;})()")
            waitFor(s, "document.querySelector('.q-prompt')")
            val label = "Photo: answer with a photo of your working"
            for (i in 0 until 14) {
                if (eval(s, "!!($byLabel)('$label')") == "true") break
                eval(s, "(function(){var n=document.querySelector('.ctx-next');if(n)n.click();return true;})()")
                Thread.sleep(1100)
            }
            assertEquals("a question offering Photo was found", "true", eval(s, "!!($byLabel)('$label')"))
            eval(s, "($byLabel)('$label').click()")
            Thread.sleep(1000)
            StoreShots.shot("04-photo")
        }
    }
}
