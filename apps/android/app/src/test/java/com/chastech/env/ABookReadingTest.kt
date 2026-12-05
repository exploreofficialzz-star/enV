package com.chastech.env

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ABookReadingTest {
    @Test
    fun preferencesAreClampedAndUnknownValuesFallBack() {
        val parsed = abookPrefsFromJson("""{"theme":"neon","font":"mono","size":400,"lineHeight":-3,"margin":"huge"}""")
        assertEquals(ABookTheme.PAPER, parsed.theme)
        assertEquals(ABookFont.MONO, parsed.font)
        assertEquals(30, parsed.size)
        assertEquals(1.3, parsed.lineHeight, 0.0001)
        assertEquals(ABookMargin.NORMAL, parsed.margin)
        assertEquals(ABookReadingPrefs(), abookPrefsFromJson(null))
        assertEquals(ABookReadingPrefs(), abookPrefsFromJson("{not json"))
    }

    @Test
    fun preferencesRoundTripThroughJson() {
        val prefs = ABookReadingPrefs(ABookTheme.SEPIA, ABookFont.EASY, 20, 1.85, ABookMargin.WIDE)
        assertEquals(prefs, abookPrefsFromJson(abookPrefsToJson(prefs)))
    }

    @Test
    fun rememberedPdfPagesAreBoundedAndValidated() {
        var json: String? = null
        assertEquals(1, abookRecallPage(json, "a"))
        json = abookRememberPage(json, "a", 7)
        assertEquals(7, abookRecallPage(json, "a"))
        assertEquals(json, abookRememberPage(json, "a", 0))
        for (i in 0 until 260) json = abookRememberPage(json, "pdf-$i", i + 1)
        assertEquals(260, abookRecallPage(json, "pdf-259"))
        assertEquals(1, abookRecallPage(json, "pdf-0"))
        assertTrue(org.json.JSONArray(json).length() <= 200)
        assertEquals(10, abookClampPage(99, 10))
        assertEquals(1, abookClampPage(-4, 10))
        assertEquals(1, abookClampPage(3, 0))
    }

    @Test
    fun highlightTogglingWrapsUnwrapsAndIgnoresEmptySelections() {
        val body = "Read this carefully today."
        val wrapped = abookToggleHighlight(body, 5, 20)
        assertEquals("Read ==this carefully== today.", wrapped.body)
        assertTrue(wrapped.changed)
        assertEquals(body, abookToggleHighlight(wrapped.body, 7, 21).body)
        assertEquals(body, abookToggleHighlight(wrapped.body, 5, 24).body)
        assertFalse(abookToggleHighlight(body, 4, 4).changed)
        assertFalse(abookToggleHighlight(body, 4, 5).changed)
        assertEquals("==a  b==", abookToggleHighlight("a == b", 0, 6).body)
    }

    @Test
    fun multiLineHighlightsAreWrappedPerLine() {
        assertEquals("==one==\n\n==two==", abookToggleHighlight("one\n\ntwo", 0, 8).body)
    }

    @Test
    fun quotesCarryASourceAndPageAndAppendCleanly() {
        val quote = abookQuoteMarkdown("First line\nwraps here.\n\nSecond paragraph.", "My *Book*.pdf", 12)
        assertEquals("> First line wraps here.\n>\n> Second paragraph.\n>\n> — *My Book.pdf, p. 12*", quote)
        assertEquals("", abookQuoteMarkdown("   ", null, 1))
        assertEquals("Notes\n\n> q\n", abookAppendQuote("Notes", "> q"))
        assertEquals("> q\n", abookAppendQuote("", "> q"))
        assertEquals("keep", abookAppendQuote("keep", ""))
    }

    @Test
    fun annotationsAreExtractedAndExportedAsMarkdown() {
        val body = listOf(
            "Intro with ==a key idea== and ==second one==.",
            "",
            abookQuoteMarkdown("Quoted passage.", "Paper.pdf", 3),
            "",
            "```",
            "==not a highlight inside code==",
            "```",
            "a = b == c == d"
        ).joinToString("\n")
        val found = abookExtractAnnotations(body)
        assertEquals(listOf("a key idea", "second one"), found.highlights)
        assertEquals(listOf(ABookQuote("Quoted passage.", "Paper.pdf, p. 3")), found.quotes)
        assertEquals(3, abookCountAnnotations(body))
        val markdown = abookBuildAnnotationsMarkdown("Reading log", "Study", body)
        assertTrue(markdown.startsWith("# Annotations — Reading log\n\nNotebook: Study\n\n## Highlights\n\n- a key idea\n- second one\n"))
        assertTrue(markdown.contains("> Quoted passage.\n>\n> — *Paper.pdf, p. 3*"))
        val empty = abookBuildAnnotationsMarkdown("", "", "plain")
        assertTrue(empty.contains("_No highlights yet._") && empty.contains("_No quotes yet._"))
    }

    @Test
    fun markdownParsingBuildsBlocksAndKeepsUnsafeLinksAsText() {
        val blocks = abookParseBlocks("# Title\nSome **bold**, *italic*, ==marked== and `code`.\n\n- [x] done\n- [ ] todo\n\n1. first\n2. second\n\n> quoted\n\n---\n<script>alert(1)</script>")
        assertEquals(7, blocks.size)
        assertTrue(blocks[0] is ABookBlock.Heading)
        assertTrue(blocks[1] is ABookBlock.Para)
        val list = blocks[2] as ABookBlock.Items
        assertEquals(listOf<Boolean?>(true, false), list.items.map { it.checked })
        assertTrue((blocks[3] as ABookBlock.Items).ordered)
        assertTrue(blocks[4] is ABookBlock.Quote)
        assertTrue(blocks[5] is ABookBlock.Rule)
        assertEquals(listOf<ABookInline>(ABookInline.Plain("<script>alert(1)</script>")), (blocks[6] as ABookBlock.Para).c)

        val links = abookParseInline("[ok](https://example.com) [bad](javascript:alert(1)) [mail](mailto:a@b.co)")
        assertEquals(listOf("https://example.com", "mailto:a@b.co"), links.filterIsInstance<ABookInline.LinkSpan>().map { it.href })
        assertEquals(listOf<ABookInline>(ABookInline.Plain("snake_case_name stays")), abookParseInline("snake_case_name stays"))
        assertEquals("Hi\n\nA b c", abookBlocksToPlainText(abookParseBlocks("# Hi\n\nA ==b== **c**")))
    }

    @Test
    fun markdownParsingStaysBoundedOnHostileInput() {
        val started = System.currentTimeMillis()
        abookParseBlocks("*".repeat(50_000))
        abookParseBlocks("[a](" + "(".repeat(100) + "x".repeat(10))
        abookParseBlocks(">".repeat(500) + " deep")
        assertTrue(System.currentTimeMillis() - started < 5000)
    }

    @Test
    fun speechTextIsSplitIntoSentenceSizedChunks() {
        assertEquals(listOf("One.", "Two!", "Three?"), abookSplitForSpeech("One. Two! Three?"))
        assertEquals(emptyList<String>(), abookSplitForSpeech("   "))
        val long = "word ".repeat(120)
        val chunks = abookSplitForSpeech(long, 80)
        assertTrue(chunks.size > 1)
        assertTrue(chunks.all { it.length <= 80 })
        assertEquals(long.trim(), chunks.joinToString(" "))
    }
}
package com.chastech.env

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ABookReadingTest {
    @Test
    fun preferencesAreClampedAndUnknownValuesFallBack() {
        val parsed = abookPrefsFromJson("""{"theme":"neon","font":"mono","size":400,"lineHeight":-3,"margin":"huge"}""")
        assertEquals(ABookTheme.PAPER, parsed.theme)
        assertEquals(ABookFont.MONO, parsed.font)
        assertEquals(30, parsed.size)
        assertEquals(1.3, parsed.lineHeight, 0.0001)
        assertEquals(ABookMargin.NORMAL, parsed.margin)
        assertEquals(ABookReadingPrefs(), abookPrefsFromJson(null))
        assertEquals(ABookReadingPrefs(), abookPrefsFromJson("{not json"))
    }

    @Test
    fun preferencesRoundTripThroughJson() {
        val prefs = ABookReadingPrefs(ABookTheme.SEPIA, ABookFont.EASY, 20, 1.85, ABookMargin.WIDE)
        assertEquals(prefs, abookPrefsFromJson(abookPrefsToJson(prefs)))
    }

    @Test
    fun rememberedPdfPagesAreBoundedAndValidated() {
        var json: String? = null
        assertEquals(1, abookRecallPage(json, "a"))
        json = abookRememberPage(json, "a", 7)
        assertEquals(7, abookRecallPage(json, "a"))
        assertEquals(json, abookRememberPage(json, "a", 0))
        for (i in 0 until 260) json = abookRememberPage(json, "pdf-$i", i + 1)
        assertEquals(260, abookRecallPage(json, "pdf-259"))
        assertEquals(1, abookRecallPage(json, "pdf-0"))
        assertTrue(org.json.JSONArray(json).length() <= 200)
        assertEquals(10, abookClampPage(99, 10))
        assertEquals(1, abookClampPage(-4, 10))
        assertEquals(1, abookClampPage(3, 0))
    }

    @Test
    fun highlightTogglingWrapsUnwrapsAndIgnoresEmptySelections() {
        val body = "Read this carefully today."
        val wrapped = abookToggleHighlight(body, 5, 20)
        assertEquals("Read ==this carefully== today.", wrapped.body)
        assertTrue(wrapped.changed)
        assertEquals(body, abookToggleHighlight(wrapped.body, 7, 21).body)
        assertEquals(body, abookToggleHighlight(wrapped.body, 5, 24).body)
        assertFalse(abookToggleHighlight(body, 4, 4).changed)
        assertFalse(abookToggleHighlight(body, 4, 5).changed)
        assertEquals("==a  b==", abookToggleHighlight("a == b", 0, 6).body)
    }

    @Test
    fun multiLineHighlightsAreWrappedPerLine() {
        assertEquals("==one==\n\n==two==", abookToggleHighlight("one\n\ntwo", 0, 8).body)
    }

    @Test
    fun quotesCarryASourceAndPageAndAppendCleanly() {
        val quote = abookQuoteMarkdown("First line\nwraps here.\n\nSecond paragraph.", "My *Book*.pdf", 12)
        assertEquals("> First line wraps here.\n>\n> Second paragraph.\n>\n> — *My Book.pdf, p. 12*", quote)
        assertEquals("", abookQuoteMarkdown("   ", null, 1))
        assertEquals("Notes\n\n> q\n", abookAppendQuote("Notes", "> q"))
        assertEquals("> q\n", abookAppendQuote("", "> q"))
        assertEquals("keep", abookAppendQuote("keep", ""))
    }

    @Test
    fun annotationsAreExtractedAndExportedAsMarkdown() {
        val body = listOf(
            "Intro with ==a key idea== and ==second one==.",
            "",
            abookQuoteMarkdown("Quoted passage.", "Paper.pdf", 3),
            "",
            "```",
            "==not a highlight inside code==",
            "```",
            "a = b == c == d"
        ).joinToString("\n")
        val found = abookExtractAnnotations(body)
        assertEquals(listOf("a key idea", "second one"), found.highlights)
        assertEquals(listOf(ABookQuote("Quoted passage.", "Paper.pdf, p. 3")), found.quotes)
        assertEquals(3, abookCountAnnotations(body))
        val markdown = abookBuildAnnotationsMarkdown("Reading log", "Study", body)
        assertTrue(markdown.startsWith("# Annotations — Reading log\n\nNotebook: Study\n\n## Highlights\n\n- a key idea\n- second one\n"))
        assertTrue(markdown.contains("> Quoted passage.\n>\n> — *Paper.pdf, p. 3*"))
        val empty = abookBuildAnnotationsMarkdown("", "", "plain")
        assertTrue(empty.contains("_No highlights yet._") && empty.contains("_No quotes yet._"))
    }

    @Test
    fun markdownParsingBuildsBlocksAndKeepsUnsafeLinksAsText() {
        val blocks = abookParseBlocks("# Title\nSome **bold**, *italic*, ==marked== and `code`.\n\n- [x] done\n- [ ] todo\n\n1. first\n2. second\n\n> quoted\n\n---\n<script>alert(1)</script>")
        assertEquals(7, blocks.size)
        assertTrue(blocks[0] is ABookBlock.Heading)
        assertTrue(blocks[1] is ABookBlock.Para)
        val list = blocks[2] as ABookBlock.Items
        assertEquals(listOf<Boolean?>(true, false), list.items.map { it.checked })
        assertTrue((blocks[3] as ABookBlock.Items).ordered)
        assertTrue(blocks[4] is ABookBlock.Quote)
        assertTrue(blocks[5] is ABookBlock.Rule)
        assertEquals(listOf<ABookInline>(ABookInline.Plain("<script>alert(1)</script>")), (blocks[6] as ABookBlock.Para).c)

        val links = abookParseInline("[ok](https://example.com) [bad](javascript:alert(1)) [mail](mailto:a@b.co)")
        assertEquals(listOf("https://example.com", "mailto:a@b.co"), links.filterIsInstance<ABookInline.LinkSpan>().map { it.href })
        assertEquals(listOf<ABookInline>(ABookInline.Plain("snake_case_name stays")), abookParseInline("snake_case_name stays"))
        assertEquals("Hi\n\nA b c", abookBlocksToPlainText(abookParseBlocks("# Hi\n\nA ==b== **c**")))
    }

    @Test
    fun markdownParsingStaysBoundedOnHostileInput() {
        val started = System.currentTimeMillis()
        abookParseBlocks("*".repeat(50_000))
        abookParseBlocks("[a](" + "(".repeat(100) + "x".repeat(10))
        abookParseBlocks(">".repeat(500) + " deep")
        assertTrue(System.currentTimeMillis() - started < 5000)
    }

    @Test
    fun speechTextIsSplitIntoSentenceSizedChunks() {
        assertEquals(listOf("One.", "Two!", "Three?"), abookSplitForSpeech("One. Two! Three?"))
        assertEquals(emptyList<String>(), abookSplitForSpeech("   "))
        val long = "word ".repeat(120)
        val chunks = abookSplitForSpeech(long, 80)
        assertTrue(chunks.size > 1)
        assertTrue(chunks.all { it.length <= 80 })
        assertEquals(long.trim(), chunks.joinToString(" "))
    }
}
