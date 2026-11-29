package com.chastech.env.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class CatalogModelsTest {
    @Test fun autocompleteUsesPrefixIndexAndReusesCachedQueries() {
        val photo = ToolRecord(
            id = "photo-editor", name = "Photo Editor", slug = "photo-editor",
            description = "An editor with a private phrase used only in long descriptions.",
            category = "image", keywords = listOf("crop", "retouch"), tags = listOf("photo", "picture"),
            icon = "Image", popularity = 50, featured = false, clientSide = true,
            requiresBackend = false, requiresAuth = false, status = "active", related = emptyList(),
            engine = EngineInfo("custom", "photo-editor"),
        )
        val pdf = ToolRecord(
            id = "pdf-merger", name = "PDF Merger", slug = "pdf-merger",
            description = "Join PDF documents", category = "pdf", keywords = listOf("combine", "join"),
            tags = listOf("document"), icon = "File", popularity = 40, featured = false,
            clientSide = true, requiresBackend = false, requiresAuth = false, status = "active",
            related = emptyList(), engine = EngineInfo("custom", "pdf-merger"),
        )
        val catalog = Catalog(
            schemaVersion = 1, catalogVersion = "autocomplete-test",
            counts = CatalogCounts(total = 2, active = 2, planned = 0, categories = 2),
            categories = emptyList(), tools = listOf(photo, pdf), relatedReferenceTools = emptyList(),
        )
        catalog.prepareSearchIndex()

        val firstSuggestions = catalog.webSearchSuggestions("photo", limit = 4, includeRelatedReferences = true)
        assertEquals("photo-editor", firstSuggestions.firstOrNull()?.id)
        assertSame(firstSuggestions, catalog.webSearchSuggestions(" PHOTO ", limit = 4, includeRelatedReferences = true))
        assertTrue(catalog.webSearchSuggestions("private phrase", limit = 4, includeRelatedReferences = true).isEmpty())

        val firstSearch = catalog.webSearch("photo", limit = 4, includeRelatedReferences = true)
        assertEquals("photo-editor", firstSearch.firstOrNull()?.id)
        assertSame(firstSearch, catalog.webSearch(" PHOTO ", limit = 4, includeRelatedReferences = true))
    }

    @Test fun retiredDesignBuildSolveForToolsAreExcludedWithoutHidingRealMathTools() {
        val catalog = Catalog.fromJson("""
            {"schemaVersion":1,"catalogVersion":"test","counts":{"total":2,"active":2,"planned":0,"categories":1},
             "categories":[],"tools":[
               {"id":"math-exp-sum-business-design-build-delivery-effort-a","name":"Design / Build — Solve for a","slug":"design-build-a","description":"Retired misclassified formula","category":"calculators","keywords":[],"tags":[],"icon":"Calculator","popularity":1,"featured":false,"clientSide":true,"requiresBackend":false,"requiresAuth":false,"status":"active","related":[],"engine":{"type":"calculator","formula":"exp-sum-business-design-build-delivery-effort-a"}},
               {"id":"math-exp-ratio-ratio-gradient-a","name":"Gradient: Change Y / Change X — Solve for a","slug":"ratio-gradient-a","description":"A valid maths relationship","category":"calculators","keywords":[],"tags":[],"icon":"Calculator","popularity":1,"featured":false,"clientSide":true,"requiresBackend":false,"requiresAuth":false,"status":"active","related":[],"engine":{"type":"calculator","formula":"exp-ratio-ratio-gradient-a"}}
             ]}
        """.trimIndent())
        assertEquals(listOf("math-exp-ratio-ratio-gradient-a"), catalog.tools.map { it.id })
        assertTrue(catalog.relatedReferenceTools.none { it.id == "math-exp-sum-business-design-build-delivery-effort-a" })
    }
    @Test fun runtimeABookAdditionIsUniqueAndSearchable() {
        val base = Catalog(1, "test", CatalogCounts(0, 0, 0, 1), emptyList(), emptyList())
        val catalog = base.withABook()
        assertEquals(1, catalog.tools.count { it.id == "a-book" })
        assertEquals(1, catalog.counts.total)
        assertEquals(1, catalog.counts.active)
        assertEquals("a-book", catalog.search("A book").first().id)
        assertEquals("productivity", catalog.tools.single().category)
        assertEquals("custom", catalog.tools.single().engine.type)
        assertEquals("a-book", catalog.tools.single().engine.id)
        assertEquals(listOf("pdf-merger", "pdf-splitter", "pdf-text-extractor"), catalog.tools.single().related)
        assertEquals(catalog, catalog.withABook())
    }

    @Test fun runtimeZipArchiveUsesOnlyResolvableRelatedTools() {
        val base = Catalog(1, "test", CatalogCounts(0, 0, 0, 1), emptyList(), emptyList())
        val catalog = base.withZipArchive()
        val zip = catalog.tools.single { it.id == "zip-any-file" }
        assertEquals(listOf("file-to-txt", "file-organizer", "file-compare"), zip.related)
        assertTrue(zip.related.all { id -> catalog.displayTool(id) != null })
        assertEquals(catalog, catalog.withZipArchive())
    }

    @Test fun runtimeCameraStudioAdditionIsUniqueAndSearchable() {
        val base = Catalog(1, "test", CatalogCounts(0, 0, 0, 1), emptyList(), emptyList())
        val catalog = base.withCameraStudio()
        assertEquals(1, catalog.tools.count { it.id == "camera-studio" })
        assertEquals(1, catalog.counts.total)
        assertEquals(1, catalog.counts.active)
        assertEquals("camera-studio", catalog.search("camera studio").first().id)
        assertEquals("photography", catalog.tools.single().category)
        assertEquals("custom", catalog.tools.single().engine.type)
        assertEquals("camera-studio", catalog.tools.single().engine.id)
        assertEquals(catalog, catalog.withCameraStudio())
    }

    @Test fun runtimeMusicDownloaderAdditionIsUniqueAndSearchable() {
        val base = Catalog(1, "test", CatalogCounts(0, 0, 0, 1), emptyList(), emptyList())
        val catalog = base.withMusicDownloader()
        assertEquals(1, catalog.tools.count { it.id == "music-downloader" })
        assertEquals(1, catalog.counts.total)
        assertEquals(1, catalog.counts.active)
        assertEquals("music-downloader", catalog.search("music downloader").first().id)
        assertEquals("music-downloader", catalog.search("Audiomack").first().id)
        assertEquals("music-downloader", catalog.search("Boomplay").first().id)
        assertEquals("music-downloader", catalog.search("YouTube Music").first().id)
        assertEquals(catalog, catalog.withMusicDownloader())
    }

    @Test fun accessibilitySearchUsesEightStudiosAndKeepsLegacyAliases() {
        val ids = listOf("contrast-checker", "alt-text-checker", "focus-state-checker", "text-readability-checker", "aria-checker", "motion-checker", "keyboard-navigation-checker", "form-checker")
        val sources = ids.map { id -> ToolRecord(id, id, id, "", "accessibility", emptyList(), emptyList(), "Accessibility", 10, false, true, false, false, "active", emptyList(), EngineInfo("custom", id)) }
        val catalog = Catalog(1, "test", CatalogCounts(8, 8, 0, 1), emptyList(), sources)
        val studios = catalog.search("", "accessibility")
        assertEquals(8, studios.size)
        assertEquals(8, studios.map { it.id }.distinct().size)
        assertEquals("focus-state-checker", catalog.search("focus ring", "accessibility").first().id)
        assertEquals("focus-state-checker", catalog.accessibilityStudioForId("focus-state-generator")?.id)
        assertEquals(7, catalog.relatedTools(studios.first { it.id == "aria-checker" }, 20).count { it.category == "accessibility" })
    }

    @Test fun developerCategoryProjectsTwelveNativeStudiosWithoutDroppingSourceTools() {
        val sources = NativeDeveloperStudios.specs.distinctBy { it.sourceId }.map { spec ->
            ToolRecord(spec.sourceId, spec.sourceId, spec.sourceId, "source", "developer", emptyList(), emptyList(), "Code", 10, false, true, false, false, "active", emptyList(), EngineInfo("developer", spec.sourceId, mapOf("op" to (spec.modes.firstOrNull()?.op ?: spec.sourceId))))
        }
        val catalog = Catalog(1, "test", CatalogCounts(sources.size, sources.size, 0, 1), emptyList(), sources)
        val studios = catalog.developerStudioTools()
        assertEquals(14, studios.size)
        assertEquals(14, studios.map { it.id }.distinct().size)
        val uxUiStudio = NativeDeveloperStudios.specs.first { it.id == "ux-ui-studio" }
        assertTrue(uxUiStudio.modes.map { it.key }.containsAll(listOf("workspace", "components", "icons", "tokens", "presets")))
        assertTrue(studios.all { it.engine.type == "developer" })
        assertTrue(NativeDeveloperStudios.specs.all { it.modes.isNotEmpty() && it.modes.map { mode -> mode.key }.distinct().size == it.modes.size })
        assertTrue(NativeDeveloperStudios.specs.any { spec -> spec.modes.any { it.key == "base64" && it.decodeOp == "base64-decoder" } })
        assertEquals("diff", NativeDeveloperStudios.modeForLegacySlug(NativeDeveloperStudios.forLegacySlug("json-diff"), "json-diff"))
        assertEquals("file", NativeDeveloperStudios.modeForLegacySlug(NativeDeveloperStudios.forLegacySlug("file-hash-calculator"), "file-hash-calculator"))
        assertEquals("dockerfile", NativeDeveloperStudios.modeForLegacySlug(NativeDeveloperStudios.forLegacySlug("developer-dockerfile-helper"), "developer-dockerfile-helper"))
        assertEquals("developer-gitignore-generator", studios.first { it.id == "devops-studio" }.engine.extras["op"])
        assertEquals(14, catalog.search("", "developer").count { "developer-studio" in it.tags })
        assertTrue(catalog.tools.any { it.id == "json-formatter" })
        assertTrue(NativeDeveloperStudios.specs.first { it.id == "json-studio" }.modes.any { it.key == "schema" })
        assertTrue(NativeDeveloperStudios.specs.first { it.id == "markup-studio" }.modes.any { it.key == "samples" })
        val legacyHash = ToolRecord("sha256-hash", "SHA-256", "sha256-hash", "", "developer", emptyList(), emptyList(), "Code", 1, false, true, false, false, "active", emptyList(), EngineInfo("codec", "sha256-hash"))
        val legacySample = ToolRecord("lorem-ipsum-generator", "Lorem Ipsum", "lorem-ipsum-generator", "", "developer", emptyList(), emptyList(), "Code", 1, false, true, false, false, "active", emptyList(), EngineInfo("generator", "lorem-ipsum-generator"))
        assertEquals("hash-studio", catalog.developerStudioForLegacyTool(legacyHash)?.id)
        assertEquals("markup-studio", catalog.developerStudioForLegacyTool(legacySample)?.id)
        assertEquals(null, catalog.developerStudioForLegacyTool(studios.first()))
    }

    @Test fun parsesKnownFieldsAndIgnoresUnknownKeys() {
        val catalog = Catalog.fromJson("""
            {"schemaVersion":1,"catalogVersion":"test","counts":{"total":1,"active":1,"planned":0,"categories":1},
             "categories":[{"id":"text","name":"Text","description":"d","blurb":"b","icon":"Type","future":true}],
             "tools":[{"id":"x","name":"Text Counter","slug":"text-counter","description":"Count words","category":"text","keywords":["words"],"tags":["local"],"icon":"Type","popularity":42,"featured":true,"clientSide":true,"requiresBackend":false,"requiresAuth":false,"status":"active","disclaimer":"finance","related":[],"engine":{"type":"custom","id":"x","newSetting":{"safe":true}},"futureField":{"ignored":true}}]}
        """.trimIndent())
        assertEquals(1, catalog.tools.size)
        assertEquals("custom", catalog.tools.single().engine.type)
        assertTrue(catalog.tools.single().engine.extras["newSetting"].orEmpty().contains("safe"))
        assertEquals("Estimates based on your inputs — not financial advice.", catalog.tools.single().nativeDisclaimerText())
    }

    @Test fun webAndCommerceNativeCategoriesBecomeAvailableWhenParsed() {
        val catalog = Catalog.fromJson("""
            {"schemaVersion":1,"catalogVersion":"test","counts":{"total":3,"active":0,"planned":3,"categories":3},
             "categories":[],
             "tools":[
               {"id":"qr-payload-inspector","name":"QR & Barcode Reader","slug":"qr-payload-inspector","description":"Scan codes","category":"qr","keywords":[],"tags":[],"icon":"QrCode","popularity":1,"featured":false,"clientSide":true,"requiresBackend":false,"requiresAuth":false,"status":"planned","related":[],"engine":{"type":"qr","id":"inspect","preset":"inspect"}},
               {"id":"product-generator","name":"Product Generator","slug":"product-generator","description":"Create product records","category":"ecommerce","keywords":[],"tags":[],"icon":"ShoppingCart","popularity":1,"featured":false,"clientSide":true,"requiresBackend":false,"requiresAuth":false,"status":"planned","related":[],"engine":{"type":"custom","id":"product-generator"}},
               {"id":"other-tool","name":"Other Tool","slug":"other-tool","description":"Not part of this implementation","category":"marketing","keywords":[],"tags":[],"icon":"Megaphone","popularity":1,"featured":false,"clientSide":true,"requiresBackend":false,"requiresAuth":false,"status":"planned","related":[],"engine":{"type":"custom","id":"other-tool"}}
             ]}
        """.trimIndent())
        assertEquals("active", catalog.tools.first { it.id == "qr-payload-inspector" }.status)
        assertEquals("QR & Barcode Reader", catalog.tools.first { it.id == "qr-payload-inspector" }.name)
        assertEquals("active", catalog.tools.first { it.id == "product-generator" }.status)
        assertEquals("planned", catalog.tools.first { it.id == "other-tool" }.status)
        assertEquals(2, catalog.counts.active)
        assertEquals(1, catalog.counts.planned)
    }

    @Test fun searchesNameDescriptionKeywordsTagsAndRanksRelevanceBeforePopularity() {
        val catalog = Catalog.fromJson("""
            {"counts":{},"categories":[],"tools":[
              {"id":"a","name":"Alpha","description":"other","category":"x","keywords":["needle"],"tags":[],"popularity":2,"status":"active"},
              {"id":"b","name":"Beta","description":"needle description","category":"x","keywords":[],"tags":[],"popularity":9,"status":"active"},
              {"id":"c","name":"Gamma","description":"other","category":"y","keywords":[],"tags":["needle"],"popularity":99,"status":"active"}]}
        """.trimIndent())
        assertEquals(listOf("a", "c", "b"), catalog.search("needle").map { it.id })
        assertEquals(listOf("a", "b"), catalog.search("needle", "x").map { it.id })
    }

    @Test fun favoriteSetToggleIsDeterministic() {
        val initial = emptySet<String>()
        val added = initial + "tool-a"
        val removed = added - "tool-a"
        assertTrue("tool-a" in added)
        assertEquals(emptySet<String>(), removed)
    }

    @Test fun relatedToolsPreserveCatalogOrderAndUseAlphabeticalCategoryFallback() {
        val catalog = Catalog.fromJson("""
            {"counts":{},"categories":[],"tools":[
              {"id":"current","name":"Current","category":"text","related":["zeta","planned","missing"],"status":"active"},
              {"id":"zeta","name":"Zeta","category":"text","status":"active"},
              {"id":"planned","name":"Aardvark planned","category":"text","status":"planned"},
              {"id":"alpha","name":"Álpha","category":"text","status":"active"},
              {"id":"bravo","name":"Bravo","category":"text","status":"active"},
              {"id":"other","name":"Alpha","category":"other","status":"active"}]}
        """.trimIndent())

        assertEquals(listOf("zeta", "alpha", "bravo"), catalog.relatedTools(catalog.tools.first()).map { it.id })
    }
 
    @Test fun relatedToolsResolveOrdinaryAndWebOnlyCatalogDestinations() {
        val catalog = Catalog.fromJson("""
            {"counts":{},"categories":[],"tools":[
              {"id":"current","name":"Current","category":"network","related":["connection-info","word-count"],"status":"active"},
              {"id":"connection-info","name":"Connection Info","category":"network","status":"active"},
              {"id":"word-count","name":"Word Count","category":"network","status":"active"}
            ]}
        """.trimIndent())
        val current = catalog.tools.single { it.id == "current" }

        assertTrue(catalog.relatedReferenceTools.any { it.id == "connection-info" })
        assertEquals(
            listOf("connection-info", "word-count"),
            catalog.relatedTools(current, 2).map { it.id },
        )
    }

    @Test fun relatedToolsRemoveSelfAndDuplicateLinksAndCanonicalizeAccessibilityAliases() {
        val catalog = Catalog.fromJson("""
            {"counts":{},"categories":[],"tools":[
              {"id":"current","name":"Current","category":"text","related":["current","word-count","word-count","contrast-checker","case-converter","future-tool"],"status":"active"},
              {"id":"word-count","name":"Word Count","category":"text","status":"active"},
              {"id":"case-converter","name":"Case Converter","category":"text","status":"active"},
              {"id":"contrast-checker","name":"Contrast Checker","category":"accessibility","status":"active"},
              {"id":"future-tool","name":"Future Tool","category":"text","status":"planned"}]}
        """.trimIndent())
        val current = catalog.tools.first { it.id == "current" }

        assertEquals(
            listOf("word-count", "contrast-checker", "case-converter"),
            catalog.relatedTools(current, 10).map { it.id },
        )
        assertEquals(emptyList<ToolRecord>(), catalog.relatedTools(current, 0))
        assertEquals(emptyList<ToolRecord>(), catalog.relatedTools(current, -1))
    }

    @Test fun relatedToolsPreferTaskMatchesAcrossNameKeywordsAndSubcategory() {
        val catalog = Catalog.fromJson("""
            {"counts":{"total":4,"active":4,"planned":0,"categories":1},"categories":[],"tools":[
              {"id":"file-search","name":"File Search","slug":"file-search","description":"Find files and search supported text content.","category":"files","subcategory":"File workspace","keywords":["search files","find folders","documents"],"tags":["search","files","local"],"status":"active","related":[],"engine":{"type":"custom","id":"file-search"}},
              {"id":"file-compare","name":"File & Folder Compare","slug":"file-compare","description":"Compare files and folders.","category":"files","subcategory":"File workspace","keywords":["compare files","folders","documents"],"tags":["files","folders","compare"],"status":"active","related":[],"engine":{"type":"custom","id":"file-compare"}},
              {"id":"file-organizer","name":"File Organizer","slug":"file-organizer","description":"Organize files into folders.","category":"files","subcategory":"File workspace","keywords":["organize files","folders","documents"],"tags":["files","folders","organize"],"status":"active","related":[],"engine":{"type":"custom","id":"file-organizer"}},
              {"id":"text-counter","name":"Text Counter","slug":"text-counter","description":"Count words and characters.","category":"text","subcategory":"Text analysis","keywords":["documents"],"tags":["text"],"status":"active","related":[],"engine":{"type":"custom","id":"text-counter"}}
            ]}
        """.trimIndent())
        val source = catalog.tools.single { it.id == "file-search" }
        val recommendations = catalog.relatedTools(source, 2).map { it.id }.toSet()
        assertEquals(setOf("file-compare", "file-organizer"), recommendations)
    }

}
