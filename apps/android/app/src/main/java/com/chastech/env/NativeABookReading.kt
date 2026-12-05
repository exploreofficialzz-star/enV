package com.chastech.env

import android.content.Context
import android.graphics.Bitmap
import android.graphics.pdf.PdfRenderer
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.text.PDFTextStripper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale
import kotlin.math.roundToInt

// ---------------------------------------------------------------------------------------------
// A book — reading features for Android. Everything here is local: no network, no cloud voices.
// The pure functions mirror src/lib/a-book/reading.ts so highlights and quotes written on any
// platform stay valid Markdown inside the shared note body.
// ---------------------------------------------------------------------------------------------

internal enum class ABookTheme(val label: String) { PAPER("Paper"), WHITE("White"), SEPIA("Sepia"), NIGHT("Night") }
internal enum class ABookFont(val label: String) { SERIF("Book serif"), SANS("Clean sans"), EASY("Easy reading"), MONO("Typewriter") }
internal enum class ABookMargin(val label: String) { NARROW("Narrow"), NORMAL("Normal"), WIDE("Wide") }
internal enum class ABookReadingMode { WRITE, READ }

internal data class ABookReadingPrefs(
    val theme: ABookTheme = ABookTheme.PAPER,
    val font: ABookFont = ABookFont.SERIF,
    val size: Int = 17,
    val lineHeight: Double = 1.7,
    val margin: ABookMargin = ABookMargin.NORMAL
)

internal const val ABOOK_SIZE_MIN = 14
internal const val ABOOK_SIZE_MAX = 30
internal const val ABOOK_LINE_MIN = 1.3
internal const val ABOOK_LINE_MAX = 2.2

internal fun abookSanitizePrefs(prefs: ABookReadingPrefs): ABookReadingPrefs {
    val size = prefs.size.coerceIn(ABOOK_SIZE_MIN, ABOOK_SIZE_MAX)
    val raw = if (prefs.lineHeight.isNaN()) 1.7 else prefs.lineHeight
    val line = (raw.coerceIn(ABOOK_LINE_MIN, ABOOK_LINE_MAX) * 20.0).roundToInt() / 20.0
    return prefs.copy(size = size, lineHeight = line)
}

internal fun abookPrefsToJson(prefs: ABookReadingPrefs): String {
    val safe = abookSanitizePrefs(prefs)
    return JSONObject()
        .put("theme", safe.theme.name.lowercase(Locale.ROOT))
        .put("font", safe.font.name.lowercase(Locale.ROOT))
        .put("size", safe.size)
        .put("lineHeight", safe.lineHeight)
        .put("margin", safe.margin.name.lowercase(Locale.ROOT))
        .toString()
}

internal fun abookPrefsFromJson(json: String?): ABookReadingPrefs {
    if (json.isNullOrBlank()) return ABookReadingPrefs()
    return try {
        val o = JSONObject(json)
        val defaults = ABookReadingPrefs()
        abookSanitizePrefs(
            ABookReadingPrefs(
                theme = ABookTheme.values().firstOrNull { it.name.equals(o.optString("theme"), true) } ?: defaults.theme,
                font = ABookFont.values().firstOrNull { it.name.equals(o.optString("font"), true) } ?: defaults.font,
                size = o.optInt("size", defaults.size),
                lineHeight = o.optDouble("lineHeight", defaults.lineHeight),
                margin = ABookMargin.values().firstOrNull { it.name.equals(o.optString("margin"), true) } ?: defaults.margin
            )
        )
    } catch (failure: Exception) {
        ABookReadingPrefs()
    }
}

private const val ABOOK_MAX_REMEMBERED_PDFS = 200

/** Page memory is a recency-ordered JSON array of {k,p}; the oldest entries fall off after 200 PDFs. */
internal fun abookRememberPage(json: String?, key: String, page: Int): String {
    if (key.isEmpty() || key.length > 300 || page < 1) return json ?: "[]"
    val entries = mutableListOf<Pair<String, Int>>()
    try {
        val array = JSONArray(if (json.isNullOrBlank()) "[]" else json)
        for (i in 0 until array.length()) {
            val o = array.optJSONObject(i) ?: continue
            val k = o.optString("k")
            val p = o.optInt("p", 0)
            if (k.isNotEmpty() && p >= 1 && k != key) entries.add(k to p)
        }
    } catch (failure: Exception) {
        entries.clear()
    }
    entries.add(key to page)
    val kept = if (entries.size > ABOOK_MAX_REMEMBERED_PDFS) entries.takeLast(ABOOK_MAX_REMEMBERED_PDFS) else entries
    val out = JSONArray()
    kept.forEach { out.put(JSONObject().put("k", it.first).put("p", it.second)) }
    return out.toString()
}

internal fun abookRecallPage(json: String?, key: String): Int {
    if (json.isNullOrBlank()) return 1
    return try {
        val array = JSONArray(json)
        for (i in 0 until array.length()) {
            val o = array.optJSONObject(i) ?: continue
            if (o.optString("k") == key) return o.optInt("p", 1).coerceAtLeast(1)
        }
        1
    } catch (failure: Exception) {
        1
    }
}

internal fun abookClampPage(page: Int, pageCount: Int): Int = if (pageCount < 1) 1 else page.coerceIn(1, pageCount)

/** Small per-device settings: reading look, Write/Read mode, last note and last PDF pages. Never note content. */
internal class ABookReadingStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("env_abook_reading", Context.MODE_PRIVATE)
    fun loadPrefs(): ABookReadingPrefs = abookPrefsFromJson(prefs.getString("prefs", null))
    fun savePrefs(value: ABookReadingPrefs) { prefs.edit().putString("prefs", abookPrefsToJson(value)).apply() }
    fun mode(): ABookReadingMode = if (prefs.getString("mode", "write") == "read") ABookReadingMode.READ else ABookReadingMode.WRITE
    fun saveMode(value: ABookReadingMode) { prefs.edit().putString("mode", if (value == ABookReadingMode.READ) "read" else "write").apply() }
    fun lastNoteId(): String? = prefs.getString("lastNote", null)
    fun saveLastNote(id: String) { prefs.edit().putString("lastNote", id).apply() }
    fun pdfPage(key: String): Int = abookRecallPage(prefs.getString("pdfPages", null), key)
    fun savePdfPage(key: String, page: Int) { prefs.edit().putString("pdfPages", abookRememberPage(prefs.getString("pdfPages", null), key, page)).apply() }
}

// ---------- Highlights, quotes and annotation export (stored inside the note's Markdown) ----------

internal data class ABookSelectionEdit(val body: String, val start: Int, val end: Int, val changed: Boolean)

/** Wraps the selection in ==highlight== markers per line, or removes them if already highlighted. */
internal fun abookToggleHighlight(body: String, selectionStart: Int, selectionEnd: Int): ABookSelectionEdit {
    val unchanged = ABookSelectionEdit(body, selectionStart, selectionEnd, false)
    var from = maxOf(0, minOf(selectionStart, selectionEnd, body.length))
    var to = minOf(body.length, maxOf(selectionStart, selectionEnd))
    while (from < to && body[from].isWhitespace()) from++
    while (to > from && body[to - 1].isWhitespace()) to--
    if (from >= to) return unchanged

    if (from >= 2 && to + 2 <= body.length && body.substring(from - 2, from) == "==" && body.substring(to, to + 2) == "==") {
        val next = body.substring(0, from - 2) + body.substring(from, to) + body.substring(to + 2)
        return ABookSelectionEdit(next, from - 2, to - 2, true)
    }
    val selected = body.substring(from, to)
    if (selected.length >= 5 && selected.startsWith("==") && selected.endsWith("==")) {
        val inner = selected.substring(2, selected.length - 2)
        return ABookSelectionEdit(body.substring(0, from) + inner + body.substring(to), from, from + inner.length, true)
    }
    val wrapped = selected.replace("==", "").split("\n").joinToString("\n") { line ->
        val core = line.trim()
        if (core.isEmpty()) line else line.takeWhile { it.isWhitespace() } + "==" + core + "=="
    }
    return ABookSelectionEdit(body.substring(0, from) + wrapped + body.substring(to), from, from + wrapped.length, true)
}

internal fun abookQuoteMarkdown(text: String, name: String? = null, page: Int? = null): String {
    val paragraphs = text.replace("\r\n", "\n").replace('\r', '\n')
        .split(Regex("\\n{2,}"))
        .map { it.replace(Regex("\\s*\\n\\s*"), " ").replace(Regex("[ \\t]+"), " ").trim() }
        .filter { it.isNotEmpty() }
    if (paragraphs.isEmpty()) return ""
    val lines = mutableListOf<String>()
    paragraphs.forEachIndexed { index, paragraph ->
        if (index > 0) lines.add(">")
        lines.add("> $paragraph")
    }
    val cleanName = (name ?: "").replace(Regex("[*_`\\[\\]]"), "").trim()
    val pageOk = page != null && page > 0
    if (cleanName.isNotEmpty() || pageOk) {
        val label = listOf(cleanName, if (pageOk) "p. $page" else "").filter { it.isNotEmpty() }.joinToString(", ")
        lines.add(">")
        lines.add("> — *$label*")
    }
    return lines.joinToString("\n")
}

internal fun abookAppendQuote(body: String, quote: String): String {
    if (quote.isBlank()) return body
    return listOf(body.trimEnd(), quote).filter { it.isNotEmpty() }.joinToString("\n\n") + "\n"
}

internal data class ABookQuote(val text: String, val attribution: String)
internal data class ABookAnnotations(val highlights: List<String>, val quotes: List<ABookQuote>)

private val ABOOK_FENCE = Regex("^\\s*(```|~~~)")

/** Finds ==highlight== spans in one line with a linear scan (no regex recursion on very long lines). */
internal fun abookFindHighlights(line: String): List<String> {
    val found = mutableListOf<String>()
    var i = 0
    while (i + 2 < line.length) {
        if (line[i] == '=' && line[i + 1] == '=') {
            val first = line[i + 2]
            if (first != '=' && !first.isWhitespace()) {
                val close = line.indexOf("==", i + 3)
                if (close < 0) break
                val text = line.substring(i + 2, close).trim()
                if (text.isNotEmpty()) found.add(text)
                i = close + 2
                continue
            }
        }
        i++
    }
    return found
}

internal fun abookExtractAnnotations(body: String): ABookAnnotations {
    val highlights = mutableListOf<String>()
    val quotes = mutableListOf<ABookQuote>()
    var block = mutableListOf<String>()
    fun flush() {
        if (block.isEmpty()) return
        val clean = block.map { it.replace(Regex("^>\\s?"), "") }.toMutableList()
        var attribution = ""
        val last = clean.lastOrNull().orEmpty()
        if (Regex("^—\\s+\\S").containsMatchIn(last)) {
            val stripped = last.replace(Regex("^—\\s+"), "")
            val inner = Regex("^\\*(.*)\\*$").find(stripped)?.groupValues?.get(1) ?: stripped
            attribution = inner.trim()
            clean.removeAt(clean.size - 1)
        }
        val text = clean.filter { it.isNotBlank() }.joinToString(" ").trim()
        if (text.isNotEmpty()) quotes.add(ABookQuote(text, attribution))
        block = mutableListOf()
    }
    var inFence = false
    for (line in body.replace("\r\n", "\n").replace('\r', '\n').split("\n")) {
        if (ABOOK_FENCE.containsMatchIn(line)) { inFence = !inFence; flush(); continue }
        if (inFence) continue
        if (line.trimStart().startsWith(">")) { block.add(line.trim()); continue }
        flush()
        highlights.addAll(abookFindHighlights(line))
    }
    flush()
    return ABookAnnotations(highlights, quotes)
}

internal fun abookCountAnnotations(body: String): Int {
    val found = abookExtractAnnotations(body)
    return found.highlights.size + found.quotes.size
}

internal fun abookBuildAnnotationsMarkdown(title: String, notebook: String, body: String): String {
    val found = abookExtractAnnotations(body)
    val lines = mutableListOf("# Annotations — " + title.trim().ifEmpty { "Untitled note" }, "", "Notebook: " + notebook.ifEmpty { "Inbox" }, "")
    lines.add("## Highlights"); lines.add("")
    if (found.highlights.isNotEmpty()) found.highlights.forEach { lines.add("- $it") } else lines.add("_No highlights yet._")
    lines.add(""); lines.add("## Quotes"); lines.add("")
    if (found.quotes.isNotEmpty()) {
        found.quotes.forEach { quote ->
            lines.add("> " + quote.text)
            if (quote.attribution.isNotEmpty()) { lines.add(">"); lines.add("> — *" + quote.attribution + "*") }
            lines.add("")
        }
    } else { lines.add("_No quotes yet._"); lines.add("") }
    return lines.joinToString("\n").replace(Regex("\\n{3,}"), "\n\n").trimEnd() + "\n"
}

// ---------- Safe Markdown-lite parser (renders to Compose text; no HTML or web views) ----------

internal sealed class ABookInline {
    data class Plain(val v: String) : ABookInline()
    data class Strong(val c: List<ABookInline>) : ABookInline()
    data class Emph(val c: List<ABookInline>) : ABookInline()
    data class Mark(val c: List<ABookInline>) : ABookInline()
    data class CodeSpan(val v: String) : ABookInline()
    data class LinkSpan(val href: String, val c: List<ABookInline>) : ABookInline()
}

internal data class ABookListItem(val c: List<ABookInline>, val checked: Boolean?)

internal sealed class ABookBlock {
    data class Heading(val level: Int, val c: List<ABookInline>) : ABookBlock()
    data class Para(val c: List<ABookInline>) : ABookBlock()
    data class Items(val ordered: Boolean, val items: List<ABookListItem>) : ABookBlock()
    data class Quote(val c: List<ABookBlock>) : ABookBlock()
    data class CodeBlock(val v: String) : ABookBlock()
    object Rule : ABookBlock()
}

private const val ABOOK_MAX_INLINE_LINE = 4000
private const val ABOOK_MAX_INLINE_DEPTH = 4
private const val ABOOK_MAX_BLOCK_DEPTH = 3
private val ABOOK_SAFE_HREF = Regex("^(https?://|mailto:)", RegexOption.IGNORE_CASE)

private fun abookIsAsciiAlnum(c: Char): Boolean = c in 'A'..'Z' || c in 'a'..'z' || c in '0'..'9'

internal fun abookParseInline(source: String, depth: Int = 0): List<ABookInline> {
    if (source.length > ABOOK_MAX_INLINE_LINE || depth > ABOOK_MAX_INLINE_DEPTH) {
        return if (source.isEmpty()) emptyList() else listOf(ABookInline.Plain(source))
    }
    val out = mutableListOf<ABookInline>()
    val text = StringBuilder()
    fun pushText() {
        if (text.isNotEmpty()) { out.add(ABookInline.Plain(text.toString())); text.setLength(0) }
    }
    var i = 0
    while (i < source.length) {
        val ch = source[i]
        if (ch == '`') {
            val close = source.indexOf('`', i + 1)
            if (close > i + 1) { pushText(); out.add(ABookInline.CodeSpan(source.substring(i + 1, close))); i = close + 1; continue }
        }
        if (source.startsWith("==", i)) {
            val close = source.indexOf("==", i + 2)
            if (close > i + 2) { pushText(); out.add(ABookInline.Mark(abookParseInline(source.substring(i + 2, close), depth + 1))); i = close + 2; continue }
        }
        if (source.startsWith("**", i)) {
            val close = source.indexOf("**", i + 2)
            if (close > i + 2) { pushText(); out.add(ABookInline.Strong(abookParseInline(source.substring(i + 2, close), depth + 1))); i = close + 2; continue }
        }
        if ((ch == '*' || ch == '_') && i + 1 < source.length && source[i + 1] != ch && source[i + 1] != ' ') {
            val previous = if (i > 0) source[i - 1] else ' '
            val boundaryOk = ch == '*' || !abookIsAsciiAlnum(previous)
            val close = if (boundaryOk) source.indexOf(ch, i + 1) else -1
            if (close > i + 1 && source[close - 1] != ' ') {
                pushText(); out.add(ABookInline.Emph(abookParseInline(source.substring(i + 1, close), depth + 1))); i = close + 1; continue
            }
        }
        if (ch == '[') {
            val closeText = source.indexOf("](", i + 1)
            val closeUrl = if (closeText > 0) source.indexOf(')', closeText + 2) else -1
            if (closeText > i && closeUrl > closeText) {
                val href = source.substring(closeText + 2, closeUrl).trim()
                if (ABOOK_SAFE_HREF.containsMatchIn(href)) {
                    pushText(); out.add(ABookInline.LinkSpan(href, abookParseInline(source.substring(i + 1, closeText), depth + 1))); i = closeUrl + 1; continue
                }
            }
        }
        text.append(ch)
        i++
    }
    pushText()
    return out
}

private val ABOOK_BULLET = Regex("^\\s*[-*+]\\s+(.*)$")
private val ABOOK_NUMBERED = Regex("^\\s*\\d{1,9}[.)]\\s+(.*)$")
private val ABOOK_HEADING = Regex("^(#{1,6})\\s+(.*)$")

/** Three or more of the same - * _ marker, optionally spaced, indented by at most three spaces. */
private fun abookIsRule(line: String): Boolean {
    if (line.length - line.trimStart().length > 3) return false
    val t = line.trim()
    if (t.length < 3) return false
    val marker = t[0]
    if (marker != '-' && marker != '*' && marker != '_') return false
    var count = 0
    for (c in t) {
        if (c == marker) count++ else if (!c.isWhitespace()) return false
    }
    return count >= 3
}
private val ABOOK_TASK = Regex("^\\[([ xX])\\]\\s+(.*)$")

internal fun abookParseBlocks(body: String, depth: Int = 0): List<ABookBlock> {
    val lines = body.replace("\r\n", "\n").replace('\r', '\n').split("\n")
    val blocks = mutableListOf<ABookBlock>()
    var paragraph = mutableListOf<String>()
    fun flushParagraph() {
        if (paragraph.isNotEmpty()) { blocks.add(ABookBlock.Para(abookParseInline(paragraph.joinToString(" ")))); paragraph = mutableListOf() }
    }
    var index = 0
    while (index < lines.size) {
        val line = lines[index]
        if (ABOOK_FENCE.containsMatchIn(line)) {
            flushParagraph()
            val code = mutableListOf<String>()
            index++
            while (index < lines.size && !ABOOK_FENCE.containsMatchIn(lines[index])) { code.add(lines[index]); index++ }
            blocks.add(ABookBlock.CodeBlock(code.joinToString("\n")))
            index++
            continue
        }
        if (line.isBlank()) { flushParagraph(); index++; continue }
        val heading = ABOOK_HEADING.find(line)
        if (heading != null) {
            flushParagraph()
            blocks.add(ABookBlock.Heading(heading.groupValues[1].length, abookParseInline(heading.groupValues[2].trim())))
            index++
            continue
        }
        if (abookIsRule(line)) { flushParagraph(); blocks.add(ABookBlock.Rule); index++; continue }
        if (line.trimStart().startsWith(">")) {
            flushParagraph()
            val quoted = mutableListOf<String>()
            while (index < lines.size && lines[index].trimStart().startsWith(">")) {
                quoted.add(lines[index].replace(Regex("^\\s*>\\s?"), ""))
                index++
            }
            val inner = if (depth >= ABOOK_MAX_BLOCK_DEPTH) listOf<ABookBlock>(ABookBlock.Para(abookParseInline(quoted.joinToString(" ")))) else abookParseBlocks(quoted.joinToString("\n"), depth + 1)
            blocks.add(ABookBlock.Quote(inner))
            continue
        }
        val ordered = ABOOK_NUMBERED.containsMatchIn(line) && !ABOOK_BULLET.containsMatchIn(line)
        if (ordered || ABOOK_BULLET.containsMatchIn(line)) {
            flushParagraph()
            val pattern = if (ordered) ABOOK_NUMBERED else ABOOK_BULLET
            val items = mutableListOf<ABookListItem>()
            while (index < lines.size) {
                val match = pattern.find(lines[index]) ?: break
                var content = match.groupValues[1]
                var checked: Boolean? = null
                val task = if (ordered) null else ABOOK_TASK.find(content)
                if (task != null) { checked = task.groupValues[1] != " "; content = task.groupValues[2] }
                items.add(ABookListItem(abookParseInline(content), checked))
                index++
            }
            blocks.add(ABookBlock.Items(ordered, items))
            continue
        }
        paragraph.add(line.trim())
        index++
    }
    flushParagraph()
    return blocks
}

internal fun abookInlineToText(nodes: List<ABookInline>): String = nodes.joinToString("") { node ->
    when (node) {
        is ABookInline.Plain -> node.v
        is ABookInline.CodeSpan -> node.v
        is ABookInline.Strong -> abookInlineToText(node.c)
        is ABookInline.Emph -> abookInlineToText(node.c)
        is ABookInline.Mark -> abookInlineToText(node.c)
        is ABookInline.LinkSpan -> abookInlineToText(node.c)
    }
}

internal fun abookBlocksToPlainText(blocks: List<ABookBlock>): String {
    val parts = mutableListOf<String>()
    blocks.forEach { block ->
        when (block) {
            is ABookBlock.Heading -> parts.add(abookInlineToText(block.c))
            is ABookBlock.Para -> parts.add(abookInlineToText(block.c))
            is ABookBlock.Items -> block.items.forEach { parts.add(abookInlineToText(it.c)) }
            is ABookBlock.Quote -> parts.add(abookBlocksToPlainText(block.c))
            is ABookBlock.CodeBlock -> Unit
            is ABookBlock.Rule -> Unit
        }
    }
    return parts.filter { it.isNotEmpty() }.joinToString("\n\n")
}

/** Splits text into short sentence-sized pieces; some speech engines cut off long utterances. */
internal fun abookSplitForSpeech(text: String, maxLength: Int = 200): List<String> {
    val normalized = text.replace(Regex("\\s+"), " ").trim()
    if (normalized.isEmpty()) return emptyList()
    val sentences = Regex("[^.!?…。！？]+[.!?…。！？]*\\s*").findAll(normalized).map { it.value }.toList().ifEmpty { listOf(normalized) }
    val chunks = mutableListOf<String>()
    for (raw in sentences) {
        var sentence = raw.trim()
        while (sentence.length > maxLength) {
            var cut = sentence.lastIndexOf(' ', maxLength)
            if (cut < maxLength / 2) cut = maxLength
            chunks.add(sentence.substring(0, cut).trim())
            sentence = sentence.substring(cut).trim()
        }
        if (sentence.isNotEmpty()) chunks.add(sentence)
    }
    return chunks
}

// ---------- Palette and type ----------

internal data class ABookPalette(val paper: Color, val ink: Color, val muted: Color, val edge: Color, val accent: Color, val mark: Color, val cover: Color)

internal fun abookPalette(theme: ABookTheme, systemDark: Boolean): ABookPalette = when (theme) {
    ABookTheme.WHITE -> ABookPalette(Color(0xFFFFFFFF), Color(0xFF16181D), Color(0xFF4F565F), Color(0xFFD9D9D9), Color(0xFF087F70), Color(0x66FFD400), Color(0xFF1F4D46))
    ABookTheme.SEPIA -> ABookPalette(Color(0xFFF1E4C8), Color(0xFF3B2F1E), Color(0xFF6B5A3F), Color(0xFFCDB88C), Color(0xFF7A4B13), Color(0x77FFC400), Color(0xFF4A3520))
    ABookTheme.NIGHT -> ABookPalette(Color(0xFF14181B), Color(0xFFE6E1D6), Color(0xFFA7ADB4), Color(0xFF2D343A), Color(0xFF2EC4B6), Color(0x55FFD400), Color(0xFF0A1D1A))
    ABookTheme.PAPER -> if (systemDark) {
        ABookPalette(Color(0xFF24211A), Color(0xFFE8E0CE), Color(0xFFB0A68E), Color(0xFF4A4332), Color(0xFF2EC4B6), Color(0x55FFD400), Color(0xFF0F2A26))
    } else {
        ABookPalette(Color(0xFFFBF5E8), Color(0xFF2B2418), Color(0xFF6B6048), Color(0xFFD8CBA8), Color(0xFF1F6B5E), Color(0x66FFD400), Color(0xFF1F4D46))
    }
}

internal fun abookFontFamily(font: ABookFont): FontFamily = when (font) {
    ABookFont.SERIF -> FontFamily.Serif
    ABookFont.SANS -> FontFamily.SansSerif
    ABookFont.EASY -> FontFamily.SansSerif
    ABookFont.MONO -> FontFamily.Monospace
}

internal fun abookTextStyle(prefs: ABookReadingPrefs, palette: ABookPalette): TextStyle = TextStyle(
    color = palette.ink,
    fontFamily = abookFontFamily(prefs.font),
    fontSize = prefs.size.sp,
    lineHeight = (prefs.size * prefs.lineHeight).sp,
    letterSpacing = if (prefs.font == ABookFont.EASY) 0.4.sp else 0.sp
)

private fun abookMarginDp(margin: ABookMargin) = when (margin) {
    ABookMargin.NARROW -> 8.dp
    ABookMargin.NORMAL -> 16.dp
    ABookMargin.WIDE -> 32.dp
}

// ---------- On-device speech (never a cloud voice) ----------

internal class ABookSpeaker(context: Context) {
    private val appContext = context.applicationContext
    private val main = Handler(Looper.getMainLooper())
    private var tts: TextToSpeech? = null
    private var ready = false
    private var session = 0
    private var pending: (() -> Unit)? = null

    fun speak(text: String, onEnd: () -> Unit, onProblem: (String) -> Unit) {
        val chunks = abookSplitForSpeech(text)
        if (chunks.isEmpty()) { onProblem("There is no text to read aloud."); onEnd(); return }
        session += 1
        val mine = session
        val begin: () -> Unit = { if (mine == session) startChunks(chunks, mine, onEnd, onProblem) }
        if (ready) { begin(); return }
        pending = begin
        if (tts == null) {
            tts = TextToSpeech(appContext) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    ready = true
                    val next = pending
                    pending = null
                    next?.invoke()
                } else {
                    pending = null
                    onProblem("Reading aloud is not available on this device.")
                    onEnd()
                }
            }
        }
    }

    private fun startChunks(chunks: List<String>, mine: Int, onEnd: () -> Unit, onProblem: (String) -> Unit) {
        val engine = tts ?: return
        val voice = try {
            val local = engine.voices?.filter { !it.isNetworkConnectionRequired } ?: emptyList()
            val locale = Locale.getDefault()
            local.firstOrNull { it.locale == locale } ?: local.firstOrNull { it.locale.language == locale.language } ?: local.firstOrNull()
        } catch (failure: Exception) {
            null
        }
        if (voice == null) {
            onProblem("No on-device voice is installed, so reading aloud is unavailable. A book never sends your text to a cloud voice.")
            onEnd()
            return
        }
        engine.setVoice(voice)
        val lastId = "abook-$mine-${chunks.size - 1}"
        engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}
            override fun onDone(utteranceId: String?) {
                if (utteranceId == lastId) main.post { if (mine == session) onEnd() }
            }
            @Deprecated("Required by the abstract listener")
            override fun onError(utteranceId: String?) {
                main.post { if (mine == session) onEnd() }
            }
        })
        chunks.forEachIndexed { index, chunk -> engine.speak(chunk, TextToSpeech.QUEUE_ADD, null, "abook-$mine-$index") }
    }

    fun stop() {
        session += 1
        pending = null
        tts?.stop()
    }

    fun shutdown() {
        session += 1
        pending = null
        tts?.stop()
        tts?.shutdown()
        tts = null
        ready = false
    }
}

// ---------- Compose: read view ----------

private fun AnnotatedString.Builder.appendABookInline(nodes: List<ABookInline>, palette: ABookPalette) {
    nodes.forEach { node ->
        when (node) {
            is ABookInline.Plain -> append(node.v)
            is ABookInline.Strong -> withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { appendABookInline(node.c, palette) }
            is ABookInline.Emph -> withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { appendABookInline(node.c, palette) }
            is ABookInline.Mark -> withStyle(SpanStyle(background = palette.mark)) { appendABookInline(node.c, palette) }
            is ABookInline.CodeSpan -> withStyle(SpanStyle(fontFamily = FontFamily.Monospace, background = palette.edge.copy(alpha = 0.35f))) { append(node.v) }
            is ABookInline.LinkSpan -> {
                withStyle(SpanStyle(color = palette.accent, textDecoration = TextDecoration.Underline)) { appendABookInline(node.c, palette) }
                append(" (" + node.href + ")")
            }
        }
    }
}

private fun abookAnnotated(nodes: List<ABookInline>, palette: ABookPalette): AnnotatedString = buildAnnotatedString { appendABookInline(nodes, palette) }

@Composable
private fun ABookBlockView(block: ABookBlock, base: TextStyle, palette: ABookPalette) {
    when (block) {
        is ABookBlock.Heading -> {
            val scale = when (block.level) { 1 -> 1.5f; 2 -> 1.5f; 3 -> 1.28f; else -> 1.1f }
            Text(
                abookAnnotated(block.c, palette),
                style = base.copy(fontSize = (base.fontSize.value * scale).sp, lineHeight = TextUnit.Unspecified, fontWeight = FontWeight.SemiBold)
            )
        }
        is ABookBlock.Para -> Text(abookAnnotated(block.c, palette), style = base)
        is ABookBlock.Rule -> HorizontalDivider(color = palette.edge)
        is ABookBlock.CodeBlock -> Text(
            block.v,
            style = base.copy(fontFamily = FontFamily.Monospace, fontSize = (base.fontSize.value * 0.88f).sp, lineHeight = TextUnit.Unspecified),
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(palette.edge.copy(alpha = 0.35f)).padding(10.dp)
        )
        is ABookBlock.Quote -> Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(Modifier.width(3.dp).fillMaxHeight().background(palette.accent))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                block.c.forEach { inner -> ABookBlockView(inner, base.copy(fontStyle = FontStyle.Italic, color = palette.muted), palette) }
            }
        }
        is ABookBlock.Items -> Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            block.items.forEachIndexed { index, item ->
                val marker = when {
                    item.checked == true -> "☑"
                    item.checked == false -> "☐"
                    block.ordered -> "${index + 1}."
                    else -> "•"
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(marker, style = base)
                    Text(abookAnnotated(item.c, palette), style = base, modifier = Modifier.weight(1f))
                }
            }
        }
    }
}

@Composable
internal fun ABookReadingView(body: String, prefs: ABookReadingPrefs, palette: ABookPalette) {
    val blocks = remember(body) { abookParseBlocks(if (body.length > 400_000) body.take(400_000) else body) }
    val base = abookTextStyle(prefs, palette)
    Column(
        Modifier.fillMaxWidth().padding(horizontal = abookMarginDp(prefs.margin), vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        blocks.forEach { ABookBlockView(it, base, palette) }
    }
}

// ---------- Compose: PDF book reader (PdfRenderer, local only) ----------

private class ABookRenderedPages(val pageCount: Int, val left: Bitmap?, val right: Bitmap?)

private fun renderABookPages(file: File, page: Int, spread: Boolean, targetWidthPx: Int): ABookRenderedPages {
    val descriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    val renderer = PdfRenderer(descriptor)
    try {
        val count = renderer.pageCount
        if (count < 1) return ABookRenderedPages(0, null, null)
        fun draw(number: Int): Bitmap? {
            if (number < 1 || number > count) return null
            val pdfPage = renderer.openPage(number - 1)
            try {
                val width = targetWidthPx.coerceIn(200, 1600)
                val height = (width.toDouble() * pdfPage.height / pdfPage.width.coerceAtLeast(1)).roundToInt().coerceIn(200, 2800)
                val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                bitmap.eraseColor(android.graphics.Color.WHITE)
                pdfPage.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                return bitmap
            } finally {
                pdfPage.close()
            }
        }
        val safePage = abookClampPage(page, count)
        val left = draw(safePage)
        val right = if (spread) draw(safePage + 1) else null
        return ABookRenderedPages(count, left, right)
    } finally {
        renderer.close()
        descriptor.close()
    }
}

@Composable
internal fun ABookPdfReader(
    file: File,
    name: String,
    pageKey: String,
    store: ABookReadingStore,
    theme: ABookTheme,
    onQuote: (String, Int) -> Unit
) {
    val palette = abookPalette(ABookTheme.PAPER, isSystemInDarkTheme())
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val config = LocalConfiguration.current
    val density = LocalDensity.current
    val wide = config.screenWidthDp >= 840
    var pageCount by remember(file) { mutableIntStateOf(0) }
    var page by remember(file) { mutableIntStateOf(store.pdfPage(pageKey)) }
    var spread by rememberSaveable { mutableStateOf(true) }
    var trim by rememberSaveable { mutableStateOf(false) }
    var left by remember(file) { mutableStateOf<Bitmap?>(null) }
    var right by remember(file) { mutableStateOf<Bitmap?>(null) }
    var problem by remember(file) { mutableStateOf("") }
    var message by remember(file) { mutableStateOf("") }
    var dragTotal by remember { mutableFloatStateOf(0f) }
    val showSpread = wide && spread && pageCount > 1
    val step = if (showSpread) 2 else 1
    val widthPx = with(density) { (config.screenWidthDp.dp - 48.dp).roundToPx() }
    val perPagePx = if (showSpread) widthPx / 2 else widthPx

    LaunchedEffect(file, page, showSpread, perPagePx) {
        problem = ""
        val result = withContext(Dispatchers.IO) { runCatching { renderABookPages(file, page, showSpread, perPagePx) } }
        result.fold(
            { rendered ->
                pageCount = rendered.pageCount
                if (rendered.pageCount > 0 && page > rendered.pageCount) page = rendered.pageCount
                left = rendered.left
                right = rendered.right
            },
            { problem = it.message ?: "This PDF page could not be shown on this device." }
        )
    }
    LaunchedEffect(page, pageCount) { if (pageCount > 0) store.savePdfPage(pageKey, page) }

    val filter: ColorFilter? = when (theme) {
        ABookTheme.NIGHT -> ColorFilter.colorMatrix(
            ColorMatrix(floatArrayOf(-0.9f, 0f, 0f, 0f, 230f, 0f, -0.9f, 0f, 0f, 230f, 0f, 0f, -0.9f, 0f, 230f, 0f, 0f, 0f, 1f, 0f))
        )
        ABookTheme.SEPIA -> ColorFilter.tint(Color(0xFFF1E4C8), BlendMode.Multiply)
        else -> null
    }
    val label = if (pageCount < 1) "Opening…" else if (showSpread && page + 1 <= pageCount) "Pages $page–${page + 1} of $pageCount" else "Page $page of $pageCount"

    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(palette.paper).border(BorderStroke(1.dp, palette.edge), RoundedCornerShape(12.dp)).padding(10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Text(name, style = MaterialTheme.typography.titleSmall, color = palette.ink, maxLines = 1)
        Text(label, style = MaterialTheme.typography.labelSmall, color = palette.muted)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            OutlinedButton(onClick = { page = abookClampPage(page - step, pageCount) }, enabled = page > 1) { Text("Previous") }
            OutlinedButton(onClick = { page = abookClampPage(page + step, pageCount) }, enabled = page + step <= pageCount) { Text("Next") }
            OutlinedButton(onClick = { trim = !trim }) { Text(if (trim) "Untrim margins" else "Trim margins") }
            if (wide) OutlinedButton(onClick = { spread = !spread }) { Text(if (spread) "One page" else "Two pages") }
            OutlinedButton(
                onClick = {
                    scope.launch {
                        message = "Reading…"
                        val text = withContext(Dispatchers.IO) {
                            runCatching {
                                PDFBoxResourceLoader.init(context)
                                PDDocument.load(file).use { doc ->
                                    val stripper = PDFTextStripper()
                                    stripper.startPage = page
                                    stripper.endPage = if (showSpread) minOf(page + 1, doc.numberOfPages) else page
                                    stripper.getText(doc).take(20000)
                                }
                            }.getOrDefault("")
                        }
                        if (text.isBlank()) message = "No selectable text on this page."
                        else { onQuote(text, page); message = "Quoted." }
                    }
                },
                enabled = pageCount > 0
            ) { Text("Quote page to note") }
        }
        if (problem.isNotBlank()) Text(problem, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        if (message.isNotBlank()) Text(message, color = palette.muted, style = MaterialTheme.typography.bodySmall)
        Row(
            Modifier
                .fillMaxWidth()
                .pointerInput(step, pageCount) {
                    detectHorizontalDragGestures(
                        onDragStart = { dragTotal = 0f },
                        onDragEnd = {
                            if (dragTotal < -80f) page = abookClampPage(page + step, pageCount)
                            else if (dragTotal > 80f) page = abookClampPage(page - step, pageCount)
                            dragTotal = 0f
                        },
                        onDragCancel = { dragTotal = 0f },
                        onHorizontalDrag = { _, amount -> dragTotal += amount }
                    )
                },
            horizontalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterHorizontally)
        ) {
            listOf(left, right).forEachIndexed { index, bitmap ->
                if (bitmap != null && (index == 0 || showSpread)) {
                    Box(Modifier.weight(1f).clipToBounds(), contentAlignment = Alignment.Center) {
                        Image(
                            bitmap = bitmap.asImageBitmap(),
                            contentDescription = "$name page ${page + index}",
                            contentScale = ContentScale.FillWidth,
                            colorFilter = filter,
                            modifier = Modifier.fillMaxWidth().graphicsLayer { scaleX = if (trim) 1.16f else 1f; scaleY = if (trim) 1.16f else 1f }
                        )
                    }
                }
            }
        }
    }
}
package com.chastech.env

import android.content.Context
import android.graphics.Bitmap
import android.graphics.pdf.PdfRenderer
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.text.PDFTextStripper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale
import kotlin.math.roundToInt

// ---------------------------------------------------------------------------------------------
// A book — reading features for Android. Everything here is local: no network, no cloud voices.
// The pure functions mirror src/lib/a-book/reading.ts so highlights and quotes written on any
// platform stay valid Markdown inside the shared note body.
// ---------------------------------------------------------------------------------------------

internal enum class ABookTheme(val label: String) { PAPER("Paper"), WHITE("White"), SEPIA("Sepia"), NIGHT("Night") }
internal enum class ABookFont(val label: String) { SERIF("Book serif"), SANS("Clean sans"), EASY("Easy reading"), MONO("Typewriter") }
internal enum class ABookMargin(val label: String) { NARROW("Narrow"), NORMAL("Normal"), WIDE("Wide") }
internal enum class ABookReadingMode { WRITE, READ }

internal data class ABookReadingPrefs(
    val theme: ABookTheme = ABookTheme.PAPER,
    val font: ABookFont = ABookFont.SERIF,
    val size: Int = 17,
    val lineHeight: Double = 1.7,
    val margin: ABookMargin = ABookMargin.NORMAL
)

internal const val ABOOK_SIZE_MIN = 14
internal const val ABOOK_SIZE_MAX = 30
internal const val ABOOK_LINE_MIN = 1.3
internal const val ABOOK_LINE_MAX = 2.2

internal fun abookSanitizePrefs(prefs: ABookReadingPrefs): ABookReadingPrefs {
    val size = prefs.size.coerceIn(ABOOK_SIZE_MIN, ABOOK_SIZE_MAX)
    val raw = if (prefs.lineHeight.isNaN()) 1.7 else prefs.lineHeight
    val line = (raw.coerceIn(ABOOK_LINE_MIN, ABOOK_LINE_MAX) * 20.0).roundToInt() / 20.0
    return prefs.copy(size = size, lineHeight = line)
}

internal fun abookPrefsToJson(prefs: ABookReadingPrefs): String {
    val safe = abookSanitizePrefs(prefs)
    return JSONObject()
        .put("theme", safe.theme.name.lowercase(Locale.ROOT))
        .put("font", safe.font.name.lowercase(Locale.ROOT))
        .put("size", safe.size)
        .put("lineHeight", safe.lineHeight)
        .put("margin", safe.margin.name.lowercase(Locale.ROOT))
        .toString()
}

internal fun abookPrefsFromJson(json: String?): ABookReadingPrefs {
    if (json.isNullOrBlank()) return ABookReadingPrefs()
    return try {
        val o = JSONObject(json)
        val defaults = ABookReadingPrefs()
        abookSanitizePrefs(
            ABookReadingPrefs(
                theme = ABookTheme.values().firstOrNull { it.name.equals(o.optString("theme"), true) } ?: defaults.theme,
                font = ABookFont.values().firstOrNull { it.name.equals(o.optString("font"), true) } ?: defaults.font,
                size = o.optInt("size", defaults.size),
                lineHeight = o.optDouble("lineHeight", defaults.lineHeight),
                margin = ABookMargin.values().firstOrNull { it.name.equals(o.optString("margin"), true) } ?: defaults.margin
            )
        )
    } catch (failure: Exception) {
        ABookReadingPrefs()
    }
}

private const val ABOOK_MAX_REMEMBERED_PDFS = 200

/** Page memory is a recency-ordered JSON array of {k,p}; the oldest entries fall off after 200 PDFs. */
internal fun abookRememberPage(json: String?, key: String, page: Int): String {
    if (key.isEmpty() || key.length > 300 || page < 1) return json ?: "[]"
    val entries = mutableListOf<Pair<String, Int>>()
    try {
        val array = JSONArray(if (json.isNullOrBlank()) "[]" else json)
        for (i in 0 until array.length()) {
            val o = array.optJSONObject(i) ?: continue
            val k = o.optString("k")
            val p = o.optInt("p", 0)
            if (k.isNotEmpty() && p >= 1 && k != key) entries.add(k to p)
        }
    } catch (failure: Exception) {
        entries.clear()
    }
    entries.add(key to page)
    val kept = if (entries.size > ABOOK_MAX_REMEMBERED_PDFS) entries.takeLast(ABOOK_MAX_REMEMBERED_PDFS) else entries
    val out = JSONArray()
    kept.forEach { out.put(JSONObject().put("k", it.first).put("p", it.second)) }
    return out.toString()
}

internal fun abookRecallPage(json: String?, key: String): Int {
    if (json.isNullOrBlank()) return 1
    return try {
        val array = JSONArray(json)
        for (i in 0 until array.length()) {
            val o = array.optJSONObject(i) ?: continue
            if (o.optString("k") == key) return o.optInt("p", 1).coerceAtLeast(1)
        }
        1
    } catch (failure: Exception) {
        1
    }
}

internal fun abookClampPage(page: Int, pageCount: Int): Int = if (pageCount < 1) 1 else page.coerceIn(1, pageCount)

/** Small per-device settings: reading look, Write/Read mode, last note and last PDF pages. Never note content. */
internal class ABookReadingStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("env_abook_reading", Context.MODE_PRIVATE)
    fun loadPrefs(): ABookReadingPrefs = abookPrefsFromJson(prefs.getString("prefs", null))
    fun savePrefs(value: ABookReadingPrefs) { prefs.edit().putString("prefs", abookPrefsToJson(value)).apply() }
    fun mode(): ABookReadingMode = if (prefs.getString("mode", "write") == "read") ABookReadingMode.READ else ABookReadingMode.WRITE
    fun saveMode(value: ABookReadingMode) { prefs.edit().putString("mode", if (value == ABookReadingMode.READ) "read" else "write").apply() }
    fun lastNoteId(): String? = prefs.getString("lastNote", null)
    fun saveLastNote(id: String) { prefs.edit().putString("lastNote", id).apply() }
    fun pdfPage(key: String): Int = abookRecallPage(prefs.getString("pdfPages", null), key)
    fun savePdfPage(key: String, page: Int) { prefs.edit().putString("pdfPages", abookRememberPage(prefs.getString("pdfPages", null), key, page)).apply() }
}

// ---------- Highlights, quotes and annotation export (stored inside the note's Markdown) ----------

internal data class ABookSelectionEdit(val body: String, val start: Int, val end: Int, val changed: Boolean)

/** Wraps the selection in ==highlight== markers per line, or removes them if already highlighted. */
internal fun abookToggleHighlight(body: String, selectionStart: Int, selectionEnd: Int): ABookSelectionEdit {
    val unchanged = ABookSelectionEdit(body, selectionStart, selectionEnd, false)
    var from = maxOf(0, minOf(selectionStart, selectionEnd, body.length))
    var to = minOf(body.length, maxOf(selectionStart, selectionEnd))
    while (from < to && body[from].isWhitespace()) from++
    while (to > from && body[to - 1].isWhitespace()) to--
    if (from >= to) return unchanged

    if (from >= 2 && to + 2 <= body.length && body.substring(from - 2, from) == "==" && body.substring(to, to + 2) == "==") {
        val next = body.substring(0, from - 2) + body.substring(from, to) + body.substring(to + 2)
        return ABookSelectionEdit(next, from - 2, to - 2, true)
    }
    val selected = body.substring(from, to)
    if (selected.length >= 5 && selected.startsWith("==") && selected.endsWith("==")) {
        val inner = selected.substring(2, selected.length - 2)
        return ABookSelectionEdit(body.substring(0, from) + inner + body.substring(to), from, from + inner.length, true)
    }
    val wrapped = selected.replace("==", "").split("\n").joinToString("\n") { line ->
        val core = line.trim()
        if (core.isEmpty()) line else line.takeWhile { it.isWhitespace() } + "==" + core + "=="
    }
    return ABookSelectionEdit(body.substring(0, from) + wrapped + body.substring(to), from, from + wrapped.length, true)
}

internal fun abookQuoteMarkdown(text: String, name: String? = null, page: Int? = null): String {
    val paragraphs = text.replace("\r\n", "\n").replace('\r', '\n')
        .split(Regex("\\n{2,}"))
        .map { it.replace(Regex("\\s*\\n\\s*"), " ").replace(Regex("[ \\t]+"), " ").trim() }
        .filter { it.isNotEmpty() }
    if (paragraphs.isEmpty()) return ""
    val lines = mutableListOf<String>()
    paragraphs.forEachIndexed { index, paragraph ->
        if (index > 0) lines.add(">")
        lines.add("> $paragraph")
    }
    val cleanName = (name ?: "").replace(Regex("[*_`\\[\\]]"), "").trim()
    val pageOk = page != null && page > 0
    if (cleanName.isNotEmpty() || pageOk) {
        val label = listOf(cleanName, if (pageOk) "p. $page" else "").filter { it.isNotEmpty() }.joinToString(", ")
        lines.add(">")
        lines.add("> — *$label*")
    }
    return lines.joinToString("\n")
}

internal fun abookAppendQuote(body: String, quote: String): String {
    if (quote.isBlank()) return body
    return listOf(body.trimEnd(), quote).filter { it.isNotEmpty() }.joinToString("\n\n") + "\n"
}

internal data class ABookQuote(val text: String, val attribution: String)
internal data class ABookAnnotations(val highlights: List<String>, val quotes: List<ABookQuote>)

private val ABOOK_FENCE = Regex("^\\s*(```|~~~)")

/** Finds ==highlight== spans in one line with a linear scan (no regex recursion on very long lines). */
internal fun abookFindHighlights(line: String): List<String> {
    val found = mutableListOf<String>()
    var i = 0
    while (i + 2 < line.length) {
        if (line[i] == '=' && line[i + 1] == '=') {
            val first = line[i + 2]
            if (first != '=' && !first.isWhitespace()) {
                val close = line.indexOf("==", i + 3)
                if (close < 0) break
                val text = line.substring(i + 2, close).trim()
                if (text.isNotEmpty()) found.add(text)
                i = close + 2
                continue
            }
        }
        i++
    }
    return found
}

internal fun abookExtractAnnotations(body: String): ABookAnnotations {
    val highlights = mutableListOf<String>()
    val quotes = mutableListOf<ABookQuote>()
    var block = mutableListOf<String>()
    fun flush() {
        if (block.isEmpty()) return
        val clean = block.map { it.replace(Regex("^>\\s?"), "") }.toMutableList()
        var attribution = ""
        val last = clean.lastOrNull().orEmpty()
        if (Regex("^—\\s+\\S").containsMatchIn(last)) {
            val stripped = last.replace(Regex("^—\\s+"), "")
            val inner = Regex("^\\*(.*)\\*$").find(stripped)?.groupValues?.get(1) ?: stripped
            attribution = inner.trim()
            clean.removeAt(clean.size - 1)
        }
        val text = clean.filter { it.isNotBlank() }.joinToString(" ").trim()
        if (text.isNotEmpty()) quotes.add(ABookQuote(text, attribution))
        block = mutableListOf()
    }
    var inFence = false
    for (line in body.replace("\r\n", "\n").replace('\r', '\n').split("\n")) {
        if (ABOOK_FENCE.containsMatchIn(line)) { inFence = !inFence; flush(); continue }
        if (inFence) continue
        if (line.trimStart().startsWith(">")) { block.add(line.trim()); continue }
        flush()
        highlights.addAll(abookFindHighlights(line))
    }
    flush()
    return ABookAnnotations(highlights, quotes)
}

internal fun abookCountAnnotations(body: String): Int {
    val found = abookExtractAnnotations(body)
    return found.highlights.size + found.quotes.size
}

internal fun abookBuildAnnotationsMarkdown(title: String, notebook: String, body: String): String {
    val found = abookExtractAnnotations(body)
    val lines = mutableListOf("# Annotations — " + title.trim().ifEmpty { "Untitled note" }, "", "Notebook: " + notebook.ifEmpty { "Inbox" }, "")
    lines.add("## Highlights"); lines.add("")
    if (found.highlights.isNotEmpty()) found.highlights.forEach { lines.add("- $it") } else lines.add("_No highlights yet._")
    lines.add(""); lines.add("## Quotes"); lines.add("")
    if (found.quotes.isNotEmpty()) {
        found.quotes.forEach { quote ->
            lines.add("> " + quote.text)
            if (quote.attribution.isNotEmpty()) { lines.add(">"); lines.add("> — *" + quote.attribution + "*") }
            lines.add("")
        }
    } else { lines.add("_No quotes yet._"); lines.add("") }
    return lines.joinToString("\n").replace(Regex("\\n{3,}"), "\n\n").trimEnd() + "\n"
}

// ---------- Safe Markdown-lite parser (renders to Compose text; no HTML or web views) ----------

internal sealed class ABookInline {
    data class Plain(val v: String) : ABookInline()
    data class Strong(val c: List<ABookInline>) : ABookInline()
    data class Emph(val c: List<ABookInline>) : ABookInline()
    data class Mark(val c: List<ABookInline>) : ABookInline()
    data class CodeSpan(val v: String) : ABookInline()
    data class LinkSpan(val href: String, val c: List<ABookInline>) : ABookInline()
}

internal data class ABookListItem(val c: List<ABookInline>, val checked: Boolean?)

internal sealed class ABookBlock {
    data class Heading(val level: Int, val c: List<ABookInline>) : ABookBlock()
    data class Para(val c: List<ABookInline>) : ABookBlock()
    data class Items(val ordered: Boolean, val items: List<ABookListItem>) : ABookBlock()
    data class Quote(val c: List<ABookBlock>) : ABookBlock()
    data class CodeBlock(val v: String) : ABookBlock()
    object Rule : ABookBlock()
}

private const val ABOOK_MAX_INLINE_LINE = 4000
private const val ABOOK_MAX_INLINE_DEPTH = 4
private const val ABOOK_MAX_BLOCK_DEPTH = 3
private val ABOOK_SAFE_HREF = Regex("^(https?://|mailto:)", RegexOption.IGNORE_CASE)

private fun abookIsAsciiAlnum(c: Char): Boolean = c in 'A'..'Z' || c in 'a'..'z' || c in '0'..'9'

internal fun abookParseInline(source: String, depth: Int = 0): List<ABookInline> {
    if (source.length > ABOOK_MAX_INLINE_LINE || depth > ABOOK_MAX_INLINE_DEPTH) {
        return if (source.isEmpty()) emptyList() else listOf(ABookInline.Plain(source))
    }
    val out = mutableListOf<ABookInline>()
    val text = StringBuilder()
    fun pushText() {
        if (text.isNotEmpty()) { out.add(ABookInline.Plain(text.toString())); text.setLength(0) }
    }
    var i = 0
    while (i < source.length) {
        val ch = source[i]
        if (ch == '`') {
            val close = source.indexOf('`', i + 1)
            if (close > i + 1) { pushText(); out.add(ABookInline.CodeSpan(source.substring(i + 1, close))); i = close + 1; continue }
        }
        if (source.startsWith("==", i)) {
            val close = source.indexOf("==", i + 2)
            if (close > i + 2) { pushText(); out.add(ABookInline.Mark(abookParseInline(source.substring(i + 2, close), depth + 1))); i = close + 2; continue }
        }
        if (source.startsWith("**", i)) {
            val close = source.indexOf("**", i + 2)
            if (close > i + 2) { pushText(); out.add(ABookInline.Strong(abookParseInline(source.substring(i + 2, close), depth + 1))); i = close + 2; continue }
        }
        if ((ch == '*' || ch == '_') && i + 1 < source.length && source[i + 1] != ch && source[i + 1] != ' ') {
            val previous = if (i > 0) source[i - 1] else ' '
            val boundaryOk = ch == '*' || !abookIsAsciiAlnum(previous)
            val close = if (boundaryOk) source.indexOf(ch, i + 1) else -1
            if (close > i + 1 && source[close - 1] != ' ') {
                pushText(); out.add(ABookInline.Emph(abookParseInline(source.substring(i + 1, close), depth + 1))); i = close + 1; continue
            }
        }
        if (ch == '[') {
            val closeText = source.indexOf("](", i + 1)
            val closeUrl = if (closeText > 0) source.indexOf(')', closeText + 2) else -1
            if (closeText > i && closeUrl > closeText) {
                val href = source.substring(closeText + 2, closeUrl).trim()
                if (ABOOK_SAFE_HREF.containsMatchIn(href)) {
                    pushText(); out.add(ABookInline.LinkSpan(href, abookParseInline(source.substring(i + 1, closeText), depth + 1))); i = closeUrl + 1; continue
                }
            }
        }
        text.append(ch)
        i++
    }
    pushText()
    return out
}

private val ABOOK_BULLET = Regex("^\\s*[-*+]\\s+(.*)$")
private val ABOOK_NUMBERED = Regex("^\\s*\\d{1,9}[.)]\\s+(.*)$")
private val ABOOK_HEADING = Regex("^(#{1,6})\\s+(.*)$")

/** Three or more of the same - * _ marker, optionally spaced, indented by at most three spaces. */
private fun abookIsRule(line: String): Boolean {
    if (line.length - line.trimStart().length > 3) return false
    val t = line.trim()
    if (t.length < 3) return false
    val marker = t[0]
    if (marker != '-' && marker != '*' && marker != '_') return false
    var count = 0
    for (c in t) {
        if (c == marker) count++ else if (!c.isWhitespace()) return false
    }
    return count >= 3
}
private val ABOOK_TASK = Regex("^\\[([ xX])\\]\\s+(.*)$")

internal fun abookParseBlocks(body: String, depth: Int = 0): List<ABookBlock> {
    val lines = body.replace("\r\n", "\n").replace('\r', '\n').split("\n")
    val blocks = mutableListOf<ABookBlock>()
    var paragraph = mutableListOf<String>()
    fun flushParagraph() {
        if (paragraph.isNotEmpty()) { blocks.add(ABookBlock.Para(abookParseInline(paragraph.joinToString(" ")))); paragraph = mutableListOf() }
    }
    var index = 0
    while (index < lines.size) {
        val line = lines[index]
        if (ABOOK_FENCE.containsMatchIn(line)) {
            flushParagraph()
            val code = mutableListOf<String>()
            index++
            while (index < lines.size && !ABOOK_FENCE.containsMatchIn(lines[index])) { code.add(lines[index]); index++ }
            blocks.add(ABookBlock.CodeBlock(code.joinToString("\n")))
            index++
            continue
        }
        if (line.isBlank()) { flushParagraph(); index++; continue }
        val heading = ABOOK_HEADING.find(line)
        if (heading != null) {
            flushParagraph()
            blocks.add(ABookBlock.Heading(heading.groupValues[1].length, abookParseInline(heading.groupValues[2].trim())))
            index++
            continue
        }
        if (abookIsRule(line)) { flushParagraph(); blocks.add(ABookBlock.Rule); index++; continue }
        if (line.trimStart().startsWith(">")) {
            flushParagraph()
            val quoted = mutableListOf<String>()
            while (index < lines.size && lines[index].trimStart().startsWith(">")) {
                quoted.add(lines[index].replace(Regex("^\\s*>\\s?"), ""))
                index++
            }
            val inner = if (depth >= ABOOK_MAX_BLOCK_DEPTH) listOf<ABookBlock>(ABookBlock.Para(abookParseInline(quoted.joinToString(" ")))) else abookParseBlocks(quoted.joinToString("\n"), depth + 1)
            blocks.add(ABookBlock.Quote(inner))
            continue
        }
        val ordered = ABOOK_NUMBERED.containsMatchIn(line) && !ABOOK_BULLET.containsMatchIn(line)
        if (ordered || ABOOK_BULLET.containsMatchIn(line)) {
            flushParagraph()
            val pattern = if (ordered) ABOOK_NUMBERED else ABOOK_BULLET
            val items = mutableListOf<ABookListItem>()
            while (index < lines.size) {
                val match = pattern.find(lines[index]) ?: break
                var content = match.groupValues[1]
                var checked: Boolean? = null
                val task = if (ordered) null else ABOOK_TASK.find(content)
                if (task != null) { checked = task.groupValues[1] != " "; content = task.groupValues[2] }
                items.add(ABookListItem(abookParseInline(content), checked))
                index++
            }
            blocks.add(ABookBlock.Items(ordered, items))
            continue
        }
        paragraph.add(line.trim())
        index++
    }
    flushParagraph()
    return blocks
}

internal fun abookInlineToText(nodes: List<ABookInline>): String = nodes.joinToString("") { node ->
    when (node) {
        is ABookInline.Plain -> node.v
        is ABookInline.CodeSpan -> node.v
        is ABookInline.Strong -> abookInlineToText(node.c)
        is ABookInline.Emph -> abookInlineToText(node.c)
        is ABookInline.Mark -> abookInlineToText(node.c)
        is ABookInline.LinkSpan -> abookInlineToText(node.c)
    }
}

internal fun abookBlocksToPlainText(blocks: List<ABookBlock>): String {
    val parts = mutableListOf<String>()
    blocks.forEach { block ->
        when (block) {
            is ABookBlock.Heading -> parts.add(abookInlineToText(block.c))
            is ABookBlock.Para -> parts.add(abookInlineToText(block.c))
            is ABookBlock.Items -> block.items.forEach { parts.add(abookInlineToText(it.c)) }
            is ABookBlock.Quote -> parts.add(abookBlocksToPlainText(block.c))
            is ABookBlock.CodeBlock -> Unit
            is ABookBlock.Rule -> Unit
        }
    }
    return parts.filter { it.isNotEmpty() }.joinToString("\n\n")
}

/** Splits text into short sentence-sized pieces; some speech engines cut off long utterances. */
internal fun abookSplitForSpeech(text: String, maxLength: Int = 200): List<String> {
    val normalized = text.replace(Regex("\\s+"), " ").trim()
    if (normalized.isEmpty()) return emptyList()
    val sentences = Regex("[^.!?…。！？]+[.!?…。！？]*\\s*").findAll(normalized).map { it.value }.toList().ifEmpty { listOf(normalized) }
    val chunks = mutableListOf<String>()
    for (raw in sentences) {
        var sentence = raw.trim()
        while (sentence.length > maxLength) {
            var cut = sentence.lastIndexOf(' ', maxLength)
            if (cut < maxLength / 2) cut = maxLength
            chunks.add(sentence.substring(0, cut).trim())
            sentence = sentence.substring(cut).trim()
        }
        if (sentence.isNotEmpty()) chunks.add(sentence)
    }
    return chunks
}

// ---------- Palette and type ----------

internal data class ABookPalette(val paper: Color, val ink: Color, val muted: Color, val edge: Color, val accent: Color, val mark: Color, val cover: Color)

internal fun abookPalette(theme: ABookTheme, systemDark: Boolean): ABookPalette = when (theme) {
    ABookTheme.WHITE -> ABookPalette(Color(0xFFFFFFFF), Color(0xFF16181D), Color(0xFF4F565F), Color(0xFFD9D9D9), Color(0xFF087F70), Color(0x66FFD400), Color(0xFF1F4D46))
    ABookTheme.SEPIA -> ABookPalette(Color(0xFFF1E4C8), Color(0xFF3B2F1E), Color(0xFF6B5A3F), Color(0xFFCDB88C), Color(0xFF7A4B13), Color(0x77FFC400), Color(0xFF4A3520))
    ABookTheme.NIGHT -> ABookPalette(Color(0xFF14181B), Color(0xFFE6E1D6), Color(0xFFA7ADB4), Color(0xFF2D343A), Color(0xFF2EC4B6), Color(0x55FFD400), Color(0xFF0A1D1A))
    ABookTheme.PAPER -> if (systemDark) {
        ABookPalette(Color(0xFF24211A), Color(0xFFE8E0CE), Color(0xFFB0A68E), Color(0xFF4A4332), Color(0xFF2EC4B6), Color(0x55FFD400), Color(0xFF0F2A26))
    } else {
        ABookPalette(Color(0xFFFBF5E8), Color(0xFF2B2418), Color(0xFF6B6048), Color(0xFFD8CBA8), Color(0xFF1F6B5E), Color(0x66FFD400), Color(0xFF1F4D46))
    }
}

internal fun abookFontFamily(font: ABookFont): FontFamily = when (font) {
    ABookFont.SERIF -> FontFamily.Serif
    ABookFont.SANS -> FontFamily.SansSerif
    ABookFont.EASY -> FontFamily.SansSerif
    ABookFont.MONO -> FontFamily.Monospace
}

internal fun abookTextStyle(prefs: ABookReadingPrefs, palette: ABookPalette): TextStyle = TextStyle(
    color = palette.ink,
    fontFamily = abookFontFamily(prefs.font),
    fontSize = prefs.size.sp,
    lineHeight = (prefs.size * prefs.lineHeight).sp,
    letterSpacing = if (prefs.font == ABookFont.EASY) 0.4.sp else 0.sp
)

private fun abookMarginDp(margin: ABookMargin) = when (margin) {
    ABookMargin.NARROW -> 8.dp
    ABookMargin.NORMAL -> 16.dp
    ABookMargin.WIDE -> 32.dp
}

// ---------- On-device speech (never a cloud voice) ----------

internal class ABookSpeaker(context: Context) {
    private val appContext = context.applicationContext
    private val main = Handler(Looper.getMainLooper())
    private var tts: TextToSpeech? = null
    private var ready = false
    private var session = 0
    private var pending: (() -> Unit)? = null

    fun speak(text: String, onEnd: () -> Unit, onProblem: (String) -> Unit) {
        val chunks = abookSplitForSpeech(text)
        if (chunks.isEmpty()) { onProblem("There is no text to read aloud."); onEnd(); return }
        session += 1
        val mine = session
        val begin: () -> Unit = { if (mine == session) startChunks(chunks, mine, onEnd, onProblem) }
        if (ready) { begin(); return }
        pending = begin
        if (tts == null) {
            tts = TextToSpeech(appContext) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    ready = true
                    val next = pending
                    pending = null
                    next?.invoke()
                } else {
                    pending = null
                    onProblem("Reading aloud is not available on this device.")
                    onEnd()
                }
            }
        }
    }

    private fun startChunks(chunks: List<String>, mine: Int, onEnd: () -> Unit, onProblem: (String) -> Unit) {
        val engine = tts ?: return
        val voice = try {
            val local = engine.voices?.filter { !it.isNetworkConnectionRequired } ?: emptyList()
            val locale = Locale.getDefault()
            local.firstOrNull { it.locale == locale } ?: local.firstOrNull { it.locale.language == locale.language } ?: local.firstOrNull()
        } catch (failure: Exception) {
            null
        }
        if (voice == null) {
            onProblem("No on-device voice is installed, so reading aloud is unavailable. A book never sends your text to a cloud voice.")
            onEnd()
            return
        }
        engine.setVoice(voice)
        val lastId = "abook-$mine-${chunks.size - 1}"
        engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}
            override fun onDone(utteranceId: String?) {
                if (utteranceId == lastId) main.post { if (mine == session) onEnd() }
            }
            @Deprecated("Required by the abstract listener")
            override fun onError(utteranceId: String?) {
                main.post { if (mine == session) onEnd() }
            }
        })
        chunks.forEachIndexed { index, chunk -> engine.speak(chunk, TextToSpeech.QUEUE_ADD, null, "abook-$mine-$index") }
    }

    fun stop() {
        session += 1
        pending = null
        tts?.stop()
    }

    fun shutdown() {
        session += 1
        pending = null
        tts?.stop()
        tts?.shutdown()
        tts = null
        ready = false
    }
}

// ---------- Compose: reading bar ----------

@Composable
internal fun ABookReadingBar(
    prefs: ABookReadingPrefs,
    onPrefs: (ABookReadingPrefs) -> Unit,
    mode: ABookReadingMode,
    onMode: (ABookReadingMode) -> Unit,
    canHighlight: Boolean,
    onHighlight: () -> Unit,
    annotationCount: Int,
    onExport: () -> Unit,
    speechAvailable: Boolean,
    speaking: Boolean,
    onToggleSpeech: () -> Unit,
    message: String
) {
    var showText by rememberSaveable { mutableStateOf(false) }
    // Controls follow the system look so their Material text stays readable; only the note text and PDF pages take the page theme.
    val palette = abookPalette(ABookTheme.PAPER, isSystemInDarkTheme())
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (mode == ABookReadingMode.WRITE) Button(onClick = {}) { Text("Write") } else OutlinedButton(onClick = { onMode(ABookReadingMode.WRITE) }) { Text("Write") }
            if (mode == ABookReadingMode.READ) Button(onClick = {}) { Text("Read") } else OutlinedButton(onClick = { onMode(ABookReadingMode.READ) }) { Text("Read") }
            ABookTheme.values().forEach { theme ->
                val swatch = abookPalette(theme, false).paper
                val active = prefs.theme == theme
                Box(
                    Modifier
                        .size(40.dp)
                        .semantics { contentDescription = theme.label + " page"; selected = active }
                        .clip(CircleShape)
                        .background(swatch)
                        .border(if (active) 3.dp else 1.dp, if (active) palette.accent else palette.edge, CircleShape)
                        .clickable { onPrefs(prefs.copy(theme = theme)) }
                )
            }
            OutlinedButton(onClick = { showText = !showText }) { Text(if (showText) "Hide text options" else "Aa · Text") }
            if (mode == ABookReadingMode.WRITE) OutlinedButton(onClick = onHighlight, enabled = canHighlight) { Text("Highlight") }
            OutlinedButton(onClick = onExport, enabled = annotationCount > 0) { Text("Export notes" + if (annotationCount > 0) " ($annotationCount)" else "") }
            if (speechAvailable) OutlinedButton(onClick = onToggleSpeech) { Text(if (speaking) "Stop listening" else "Listen") }
        }
        if (showText) {
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(palette.paper).border(1.dp, palette.edge, RoundedCornerShape(12.dp)).padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Text("Typeface", style = MaterialTheme.typography.labelMedium, color = palette.muted)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    ABookFont.values().forEach { font ->
                        if (prefs.font == font) Button(onClick = {}) { Text(font.label) } else OutlinedButton(onClick = { onPrefs(prefs.copy(font = font)) }) { Text(font.label) }
                    }
                }
                Text("Text size · ${prefs.size}", style = MaterialTheme.typography.labelMedium, color = palette.muted)
                Slider(
                    value = prefs.size.toFloat(),
                    onValueChange = { onPrefs(prefs.copy(size = it.roundToInt())) },
                    valueRange = ABOOK_SIZE_MIN.toFloat()..ABOOK_SIZE_MAX.toFloat()
                )
                Text("Line spacing · " + String.format(Locale.US, "%.2f", prefs.lineHeight), style = MaterialTheme.typography.labelMedium, color = palette.muted)
                Slider(
                    value = prefs.lineHeight.toFloat(),
                    onValueChange = { onPrefs(prefs.copy(lineHeight = it.toDouble())) },
                    valueRange = ABOOK_LINE_MIN.toFloat()..ABOOK_LINE_MAX.toFloat()
                )
                Text("Margins", style = MaterialTheme.typography.labelMedium, color = palette.muted)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    ABookMargin.values().forEach { margin ->
                        if (prefs.margin == margin) Button(onClick = {}) { Text(margin.label) } else OutlinedButton(onClick = { onPrefs(prefs.copy(margin = margin)) }) { Text(margin.label) }
                    }
                }
            }
        }
        if (message.isNotBlank()) Text(message, style = MaterialTheme.typography.bodySmall, color = palette.muted)
    }
}

// ---------- Compose: read view ----------

private fun AnnotatedString.Builder.appendABookInline(nodes: List<ABookInline>, palette: ABookPalette) {
    nodes.forEach { node ->
        when (node) {
            is ABookInline.Plain -> append(node.v)
            is ABookInline.Strong -> withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { appendABookInline(node.c, palette) }
            is ABookInline.Emph -> withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { appendABookInline(node.c, palette) }
            is ABookInline.Mark -> withStyle(SpanStyle(background = palette.mark)) { appendABookInline(node.c, palette) }
            is ABookInline.CodeSpan -> withStyle(SpanStyle(fontFamily = FontFamily.Monospace, background = palette.edge.copy(alpha = 0.35f))) { append(node.v) }
            is ABookInline.LinkSpan -> {
                withStyle(SpanStyle(color = palette.accent, textDecoration = TextDecoration.Underline)) { appendABookInline(node.c, palette) }
                append(" (" + node.href + ")")
            }
        }
    }
}

private fun abookAnnotated(nodes: List<ABookInline>, palette: ABookPalette): AnnotatedString = buildAnnotatedString { appendABookInline(nodes, palette) }

@Composable
private fun ABookBlockView(block: ABookBlock, base: TextStyle, palette: ABookPalette) {
    when (block) {
        is ABookBlock.Heading -> {
            val scale = when (block.level) { 1 -> 1.5f; 2 -> 1.5f; 3 -> 1.28f; else -> 1.1f }
            Text(
                abookAnnotated(block.c, palette),
                style = base.copy(fontSize = (base.fontSize.value * scale).sp, lineHeight = TextUnit.Unspecified, fontWeight = FontWeight.SemiBold)
            )
        }
        is ABookBlock.Para -> Text(abookAnnotated(block.c, palette), style = base)
        is ABookBlock.Rule -> HorizontalDivider(color = palette.edge)
        is ABookBlock.CodeBlock -> Text(
            block.v,
            style = base.copy(fontFamily = FontFamily.Monospace, fontSize = (base.fontSize.value * 0.88f).sp, lineHeight = TextUnit.Unspecified),
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(palette.edge.copy(alpha = 0.35f)).padding(10.dp)
        )
        is ABookBlock.Quote -> Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(Modifier.width(3.dp).fillMaxHeight().background(palette.accent))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                block.c.forEach { inner -> ABookBlockView(inner, base.copy(fontStyle = FontStyle.Italic, color = palette.muted), palette) }
            }
        }
        is ABookBlock.Items -> Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            block.items.forEachIndexed { index, item ->
                val marker = when {
                    item.checked == true -> "☑"
                    item.checked == false -> "☐"
                    block.ordered -> "${index + 1}."
                    else -> "•"
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(marker, style = base)
                    Text(abookAnnotated(item.c, palette), style = base, modifier = Modifier.weight(1f))
                }
            }
        }
    }
}

@Composable
internal fun ABookReadingView(body: String, prefs: ABookReadingPrefs, palette: ABookPalette) {
    val blocks = remember(body) { abookParseBlocks(if (body.length > 400_000) body.take(400_000) else body) }
    val base = abookTextStyle(prefs, palette)
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(palette.paper)
            .border(1.dp, palette.edge, RoundedCornerShape(12.dp))
            .padding(horizontal = abookMarginDp(prefs.margin), vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        if (blocks.isEmpty()) Text("Nothing to read yet. Switch to Write to start this page.", style = MaterialTheme.typography.bodySmall, color = palette.muted)
        else blocks.forEach { ABookBlockView(it, base, palette) }
    }
}

// ---------- Compose: PDF book reader (PdfRenderer, local only) ----------

private class ABookRenderedPages(val pageCount: Int, val left: Bitmap?, val right: Bitmap?)

private fun renderABookPages(file: File, page: Int, spread: Boolean, targetWidthPx: Int): ABookRenderedPages {
    val descriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    val renderer = PdfRenderer(descriptor)
    try {
        val count = renderer.pageCount
        if (count < 1) return ABookRenderedPages(0, null, null)
        fun draw(number: Int): Bitmap? {
            if (number < 1 || number > count) return null
            val pdfPage = renderer.openPage(number - 1)
            try {
                val width = targetWidthPx.coerceIn(200, 1600)
                val height = (width.toDouble() * pdfPage.height / pdfPage.width.coerceAtLeast(1)).roundToInt().coerceIn(200, 2800)
                val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                bitmap.eraseColor(android.graphics.Color.WHITE)
                pdfPage.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                return bitmap
            } finally {
                pdfPage.close()
            }
        }
        val safePage = abookClampPage(page, count)
        val left = draw(safePage)
        val right = if (spread) draw(safePage + 1) else null
        return ABookRenderedPages(count, left, right)
    } finally {
        renderer.close()
        descriptor.close()
    }
}

@Composable
internal fun ABookPdfReader(
    file: File,
    name: String,
    pageKey: String,
    store: ABookReadingStore,
    theme: ABookTheme,
    onQuote: (String, Int) -> Unit
) {
    val palette = abookPalette(ABookTheme.PAPER, isSystemInDarkTheme())
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val config = LocalConfiguration.current
    val density = LocalDensity.current
    val wide = config.screenWidthDp >= 840
    var pageCount by remember(file) { mutableIntStateOf(0) }
    var page by remember(file) { mutableIntStateOf(store.pdfPage(pageKey)) }
    var spread by rememberSaveable { mutableStateOf(true) }
    var trim by rememberSaveable { mutableStateOf(false) }
    var left by remember(file) { mutableStateOf<Bitmap?>(null) }
    var right by remember(file) { mutableStateOf<Bitmap?>(null) }
    var problem by remember(file) { mutableStateOf("") }
    var message by remember(file) { mutableStateOf("") }
    var dragTotal by remember { mutableFloatStateOf(0f) }
    val showSpread = wide && spread && pageCount > 1
    val step = if (showSpread) 2 else 1
    val widthPx = with(density) { (config.screenWidthDp.dp - 48.dp).roundToPx() }
    val perPagePx = if (showSpread) widthPx / 2 else widthPx

    LaunchedEffect(file, page, showSpread, perPagePx) {
        problem = ""
        val result = withContext(Dispatchers.IO) { runCatching { renderABookPages(file, page, showSpread, perPagePx) } }
        result.fold(
            { rendered ->
                pageCount = rendered.pageCount
                if (rendered.pageCount > 0 && page > rendered.pageCount) page = rendered.pageCount
                left = rendered.left
                right = rendered.right
            },
            { problem = it.message ?: "This PDF page could not be shown on this device." }
        )
    }
    LaunchedEffect(page, pageCount) { if (pageCount > 0) store.savePdfPage(pageKey, page) }

    val filter: ColorFilter? = when (theme) {
        ABookTheme.NIGHT -> ColorFilter.colorMatrix(
            ColorMatrix(floatArrayOf(-0.9f, 0f, 0f, 0f, 230f, 0f, -0.9f, 0f, 0f, 230f, 0f, 0f, -0.9f, 0f, 230f, 0f, 0f, 0f, 1f, 0f))
        )
        ABookTheme.SEPIA -> ColorFilter.tint(Color(0xFFF1E4C8), BlendMode.Multiply)
        else -> null
    }
    val label = if (pageCount < 1) "Opening PDF locally…" else if (showSpread && page + 1 <= pageCount) "Pages $page–${page + 1} of $pageCount" else "Page $page of $pageCount"

    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(palette.paper).border(BorderStroke(1.dp, palette.edge), RoundedCornerShape(12.dp)).padding(10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Text(name, style = MaterialTheme.typography.titleSmall, color = palette.ink, maxLines = 1)
        Text(label, style = MaterialTheme.typography.labelSmall, color = palette.muted)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            OutlinedButton(onClick = { page = abookClampPage(page - step, pageCount) }, enabled = page > 1) { Text("Previous") }
            OutlinedButton(onClick = { page = abookClampPage(page + step, pageCount) }, enabled = page + step <= pageCount) { Text("Next") }
            OutlinedButton(onClick = { trim = !trim }) { Text(if (trim) "Untrim margins" else "Trim margins") }
            if (wide) OutlinedButton(onClick = { spread = !spread }) { Text(if (spread) "One page" else "Two pages") }
            OutlinedButton(
                onClick = {
                    scope.launch {
                        message = "Reading page text…"
                        val text = withContext(Dispatchers.IO) {
                            runCatching {
                                PDFBoxResourceLoader.init(context)
                                PDDocument.load(file).use { doc ->
                                    val stripper = PDFTextStripper()
                                    stripper.startPage = page
                                    stripper.endPage = if (showSpread) minOf(page + 1, doc.numberOfPages) else page
                                    stripper.getText(doc).take(20000)
                                }
                            }.getOrDefault("")
                        }
                        if (text.isBlank()) message = "No selectable text on this page. Use OCR in the PDF tools for scanned pages."
                        else { onQuote(text, page); message = "Page text added to your note as a quote." }
                    }
                },
                enabled = pageCount > 0
            ) { Text("Quote page to note") }
        }
        if (problem.isNotBlank()) Text(problem, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        if (message.isNotBlank()) Text(message, color = palette.muted, style = MaterialTheme.typography.bodySmall)
        Row(
            Modifier
                .fillMaxWidth()
                .pointerInput(step, pageCount) {
                    detectHorizontalDragGestures(
                        onDragStart = { dragTotal = 0f },
                        onDragEnd = {
                            if (dragTotal < -80f) page = abookClampPage(page + step, pageCount)
                            else if (dragTotal > 80f) page = abookClampPage(page - step, pageCount)
                            dragTotal = 0f
                        },
                        onDragCancel = { dragTotal = 0f },
                        onHorizontalDrag = { _, amount -> dragTotal += amount }
                    )
                },
            horizontalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterHorizontally)
        ) {
            listOf(left, right).forEachIndexed { index, bitmap ->
                if (bitmap != null && (index == 0 || showSpread)) {
                    Box(Modifier.weight(1f).clipToBounds(), contentAlignment = Alignment.Center) {
                        Image(
                            bitmap = bitmap.asImageBitmap(),
                            contentDescription = "$name page ${page + index}",
                            contentScale = ContentScale.FillWidth,
                            colorFilter = filter,
                            modifier = Modifier.fillMaxWidth().graphicsLayer { scaleX = if (trim) 1.16f else 1f; scaleY = if (trim) 1.16f else 1f }
                        )
                    }
                }
            }
        }
        Text("Swipe sideways to turn pages. PDF pages are drawn on this device.", style = MaterialTheme.typography.labelSmall, color = palette.muted)
    }
}
