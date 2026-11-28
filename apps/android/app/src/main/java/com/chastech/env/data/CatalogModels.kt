package com.chastech.env.data

import java.text.Normalizer
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

/** Native catalog models intentionally read known fields and safely ignore future keys. */
data class CatalogCounts(val total: Int, val active: Int, val planned: Int, val categories: Int)
data class Category(val id: String, val name: String, val description: String, val blurb: String, val icon: String)
data class EngineInfo(val type: String, val id: String, val extras: Map<String, String> = emptyMap())
data class ToolRecord(
    val id: String,
    val name: String,
    val slug: String,
    val description: String,
    val category: String,
    val keywords: List<String>,
    val tags: List<String>,
    val icon: String,
    val popularity: Int,
    val featured: Boolean,
    val clientSide: Boolean,
    val requiresBackend: Boolean,
    val requiresAuth: Boolean,
    val status: String,
    val related: List<String>,
    val engine: EngineInfo,
    val subcategory: String? = null,
    val disclaimer: String? = null,
)

data class Catalog(
    val schemaVersion: Int,
    val catalogVersion: String,
    val counts: CatalogCounts,
    val categories: List<Category>,
    val tools: List<ToolRecord>,
    val relatedReferenceTools: List<ToolRecord> = emptyList(),
){
    val browserActiveToolCount: Int
        get() = (tools + relatedReferenceTools).count { it.status == "active" || it.status == "beta" }

    // Full catalogue ranking is supplied by NativeCatalogSearchIndex; this layer adds
    // bounded autocomplete and full-result caches without replacing that ranking.
    private val searchEngine: CatalogSearchEngine by lazy(LazyThreadSafetyMode.SYNCHRONIZED) { CatalogSearchEngine(this) }

    internal fun prepareSearchIndex() {
        webSearchIndex(includeRelatedReferences = false)
        webSearchIndex(includeRelatedReferences = true)
        searchEngine.prepare()
    }

    fun webSearchSuggestions(query: String, limit: Int = 8, includeRelatedReferences: Boolean = false): List<ToolRecord> =
        searchEngine.suggestions(query, limit, includeRelatedReferences)

    internal fun cachedWebSearch(query: String, limit: Int = Int.MAX_VALUE, includeRelatedReferences: Boolean = false): List<ToolRecord> =
        searchEngine.search(query, limit, includeRelatedReferences)

    private val mainWebSearchIndex by lazy(LazyThreadSafetyMode.PUBLICATION) {
        NativeCatalogSearchIndex(searchableToolsForSearch(includeRelatedReferences = false))
    }
    private val completeWebSearchIndex by lazy(LazyThreadSafetyMode.PUBLICATION) {
        NativeCatalogSearchIndex(searchableToolsForSearch(includeRelatedReferences = true))
    }

    internal fun webSearchIndex(includeRelatedReferences: Boolean): NativeCatalogSearchIndex =
        if (includeRelatedReferences) completeWebSearchIndex else mainWebSearchIndex

    companion object {}
}

private fun JSONObject.stringOrEmpty(key: String) = optString(key, "")
private fun JSONObject.stringList(key: String): List<String> = optJSONArray(key)?.let { array ->
    buildList(array.length()) { for (i in 0 until array.length()) add(array.optString(i)) }
} ?: emptyList()

fun JSONObject.toCategory() = Category(
    id = stringOrEmpty("id"),
    name = stringOrEmpty("name"),
    description = NativeCopy.text(stringOrEmpty("description")),
    blurb = NativeCopy.text(stringOrEmpty("blurb")),
    icon = stringOrEmpty("icon"),
)

fun JSONObject.toToolRecord(): ToolRecord {
    val engineJson = optJSONObject("engine") ?: JSONObject()
    val knownEngineKeys = setOf("type", "id")
    val extras = engineJson.keys().asSequence().filterNot(knownEngineKeys::contains).associateWith { engineJson.optString(it) }
    return ToolRecord(
        id = stringOrEmpty("id"),
        name = if (stringOrEmpty("id") == "qr-payload-inspector") "QR & Barcode Reader" else stringOrEmpty("name"),
        slug = stringOrEmpty("slug"),
        description = NativeCopy.text(if (stringOrEmpty("id") == "qr-payload-inspector") "Scan QR codes and 1D/2D barcodes using your camera or an image file. Decode results locally on this device." else stringOrEmpty("description")),
        category = stringOrEmpty("category"),
        subcategory = optString("subcategory").takeIf { it.isNotBlank() },
        disclaimer = optString("disclaimer").takeIf { it.isNotBlank() },
        keywords = if (stringOrEmpty("id") == "qr-payload-inspector") (stringList("keywords") + listOf("scan", "scanner", "reader", "barcode", "camera", "image", "decode")).distinct() else stringList("keywords"),
        tags = if (stringOrEmpty("id") == "qr-payload-inspector") (stringList("tags") + listOf("scan", "reader", "barcode")).distinct() else stringList("tags"),
        icon = stringOrEmpty("icon"),
        popularity = optInt("popularity", 0), featured = optBoolean("featured", false),
        clientSide = optBoolean("clientSide", false), requiresBackend = optBoolean("requiresBackend", false),
        requiresAuth = optBoolean("requiresAuth", false), status = if (stringOrEmpty("category") in setOf("qr", "ecommerce")) "active" else stringOrEmpty("status"),
        related = stringList("related"), engine = EngineInfo(engineJson.stringOrEmpty("type"), engineJson.stringOrEmpty("id"), extras)
    )
}

private val retiredDesignBuildCalculatorIds = setOf(
    "math-exp-sum-math-design-build-delivery-effort-a",
    "math-exp-sum-math-design-build-delivery-effort-b",
    "math-exp-sum-math-design-build-delivery-effort-c",
    "math-exp-sum-engineering-design-build-delivery-effort-a",
    "math-exp-sum-engineering-design-build-delivery-effort-b",
    "math-exp-sum-engineering-design-build-delivery-effort-c",
    "math-exp-sum-business-design-build-delivery-effort-a",
    "math-exp-sum-business-design-build-delivery-effort-b",
    "math-exp-sum-business-design-build-delivery-effort-c",
    "math-exp-sum-science-sum-design-effort-build-effort-delivery-effort-33-a",
    "math-exp-sum-science-sum-design-effort-build-effort-delivery-effort-33-b",
    "math-exp-sum-science-sum-design-effort-build-effort-delivery-effort-33-c",
    "math-exp-sum-engineering-sum-design-effort-build-effort-delivery-effort-83-a",
    "math-exp-sum-engineering-sum-design-effort-build-effort-delivery-effort-83-b",
    "math-exp-sum-engineering-sum-design-effort-build-effort-delivery-effort-83-c",
    "math-exp-sum-core-sum-design-effort-build-effort-delivery-effort-133-a",
    "math-exp-sum-core-sum-design-effort-build-effort-delivery-effort-133-b",
    "math-exp-sum-core-sum-design-effort-build-effort-delivery-effort-133-c",
    "math-exp-sum-advanced-sum-design-effort-build-effort-delivery-effort-183-a",
    "math-exp-sum-advanced-sum-design-effort-build-effort-delivery-effort-183-b",
    "math-exp-sum-advanced-sum-design-effort-build-effort-delivery-effort-183-c",
    "math-exp-sum-applied-sum-design-effort-build-effort-delivery-effort-233-a",
    "math-exp-sum-applied-sum-design-effort-build-effort-delivery-effort-233-b",
    "math-exp-sum-applied-sum-design-effort-build-effort-delivery-effort-233-c",
    "math-exp-sum-technical-sum-design-effort-build-effort-delivery-effort-283-a",
    "math-exp-sum-technical-sum-design-effort-build-effort-delivery-effort-283-b",
    "math-exp-sum-technical-sum-design-effort-build-effort-delivery-effort-283-c",
    "math-exp-sum-business-sum-design-effort-build-effort-delivery-effort-333-a",
    "math-exp-sum-business-sum-design-effort-build-effort-delivery-effort-333-b",
    "math-exp-sum-business-sum-design-effort-build-effort-delivery-effort-333-c",
)

fun Catalog.Companion.fromJson(raw: String): Catalog {
    val root = JSONObject(raw)
    val categoriesJson = root.optJSONArray("categories") ?: JSONArray()
    val toolsJson = root.optJSONArray("tools") ?: JSONArray()
    val categories = buildList(categoriesJson.length()) { for (i in 0 until categoriesJson.length()) add(categoriesJson.getJSONObject(i).toCategory()) }
    val allTools = buildList(toolsJson.length()) { for (i in 0 until toolsJson.length()) {
        val tool = toolsJson.getJSONObject(i).toToolRecord()
        add(tool)
    } }
    // These formula exercises were incorrectly generated from Design/Build terminology.
    // Exclude them from both direct browsing and related/search references, including stale bundles.
    val availableTools = allTools.filterNot { it.id in retiredDesignBuildCalculatorIds }
    val tools = availableTools.filterNot { NativeCopy.isWebRuntimeOnly(it.id) }
    val relatedReferenceTools = availableTools.filter { NativeCopy.isWebRuntimeOnly(it.id) }
    val planned = tools.count { it.status.equals("planned", ignoreCase = true) }
    val active = tools.count { it.status.equals("active", ignoreCase = true) }
    return Catalog(
        schemaVersion = root.optInt("schemaVersion", 1), catalogVersion = root.stringOrEmpty("catalogVersion"),
        counts = CatalogCounts(
            total = tools.size,
            active = active,
            planned = planned,
            categories = categories.size,
        ),
        categories = categories,
        tools = tools,
        relatedReferenceTools = relatedReferenceTools,
    )
}

/**
 * Adds the separately implemented native Music Downloader to the bundled catalog at load time.
 * This feature deliberately does not mutate the generated 10k-tool web catalog.
 */
fun Catalog.withMusicDownloader(): Catalog {
    if (tools.any { it.id == "music-downloader" }) return this
    val tool = ToolRecord(
        id = "music-downloader",
        name = "Music Downloader",
        slug = "music-downloader",
        description = "Download authorized tracks from supported public music pages or direct audio files, or import and organize music offline.",
        category = "audio",
        keywords = listOf("music", "download", "offline", "online", "track", "album", "playlist", "audio", "spotify", "apple music", "youtube", "youtube music", "audiomack", "boomplay", "deezer", "amazon music", "tidal", "soundcloud", "pandora", "mixcloud", "anghami", "qobuz", "napster", "jiosaavn", "iheart radio"),
        tags = listOf("music", "download", "offline", "online", "album", "playlist"),
        icon = "Download",
        popularity = 10000,
        featured = true,
        clientSide = false,
        requiresBackend = false,
        requiresAuth = false,
        status = "active",
        related = listOf("audio-file-inspector", "music-studio", "audio-to-wav"),
        engine = EngineInfo("custom", "music-downloader"),
        subcategory = "Music",
    )
    return copy(
        counts = counts.copy(total = counts.total + 1, active = counts.active + 1),
        tools = (tools + tool).sortedWith(compareBy<ToolRecord> { it.category }.thenBy { it.name.lowercase(Locale.ROOT) }.thenBy { it.id }),
    )
}

fun Catalog.withSongMetadataAnalyzer(): Catalog {
    val tool = ToolRecord(
        id = "song-metadata-analyzer",
        name = "AI Music Data Sandbox",
        slug = "ai-music-data-sandbox",
        description = "Organize, tag and prepare music for training, right on your device.",
        category = "audio",
        keywords = listOf("song", "music", "metadata", "sandbox", "dataset", "training", "bpm", "tempo", "key", "genre", "mood", "vocals", "instruments", "batch", "zip", "afrobeats", "afro-pop"),
        tags = listOf("song", "music", "metadata", "analysis", "bpm", "key", "genre", "batch"),
        icon = "AudioLines",
        popularity = 9900,
        featured = true,
        clientSide = true,
        requiresBackend = false,
        requiresAuth = false,
        status = "active",
        related = listOf("audio-file-inspector", "music-studio", "music-downloader"),
        engine = EngineInfo("audio", "song-metadata-analyzer"),
        subcategory = "Music",
    )
    val remaining = tools.filterNot { it.id == "song-metadata-analyzer" || it.id == "audio-analyze-studio" }
    val updated = remaining + tool
    return copy(
        counts = counts.copy(total = updated.size, active = updated.count { it.status == "active" || it.status == "beta" }),
        tools = updated.sortedWith(compareBy<ToolRecord> { it.category }.thenBy { it.name.lowercase(Locale.ROOT) }.thenBy { it.id }),
        relatedReferenceTools = relatedReferenceTools.filterNot { it.id == "audio-analyze-studio" || it.id == "song-metadata-analyzer" },
    )
}


/** Registers A book as a native runtime extension without changing the generated shared catalogue. */
fun Catalog.withABook(): Catalog {
    if (tools.any { it.id == "a-book" }) return this
    val tool = ToolRecord(
        id = "a-book",
        name = "A book",
        slug = "a-book",
        description = "Private local notes and document workspace. Write, organize, search, attach files, and process supported PDFs on this device.",
        category = "productivity",
        keywords = listOf("a book", "notes", "notepad", "notebook", "local notes", "offline notes", "pdf", "document", "attachments", "markdown", "writing", "journal", "search", "folders", "tags"),
        tags = listOf("notes", "notebook", "documents", "pdf", "local", "offline", "productivity"),
        icon = "FileText",
        popularity = 950,
        featured = true,
        clientSide = true,
        requiresBackend = false,
        requiresAuth = false,
        status = "active",
        related = listOf("pdf-merger", "pdf-splitter", "pdf-text-extractor"),
        engine = EngineInfo("custom", "a-book"),
        subcategory = "Notes & documents",
    )
    val updated = tools + tool
    return copy(
        counts = counts.copy(total = updated.size, active = updated.count { it.status == "active" || it.status == "beta" }),
        tools = updated.sortedWith(compareBy<ToolRecord> { it.category }.thenBy { it.name.lowercase(Locale.ROOT) }.thenBy { it.id }),
    )
}

/** Registers the local ZIP64 archive tool without changing the shared web catalogue. */
fun Catalog.withZipArchive(): Catalog {
    // ZIP's related destinations belong to the same native runtime surface.
    // Register them before publishing the archive so every declared link resolves.
    val withWorkspace = withFileWorkspaceTools()
    if (withWorkspace.tools.any { it.id == "zip-any-file" }) return withWorkspace
    val tool = ToolRecord(
        id = "zip-any-file",
        name = "Zip any file",
        slug = "zip-any-file",
        description = "Compress one file or many files into a ZIP/ZIP64 archive, or safely extract archives locally on this device.",
        category = "files",
        keywords = listOf("zip", "zipper", "compress", "compression", "archive", "extract", "unzip", "decompress", "zip64", "large files", "folder", "multiple files", "tar"),
        tags = listOf("zip", "archive", "compression", "extract", "offline", "local", "files"),
        icon = "Archive",
        popularity = 1450,
        featured = true,
        clientSide = true,
        requiresBackend = false,
        requiresAuth = false,
        status = "active",
        related = listOf("file-to-txt", "file-organizer", "file-compare"),
        engine = EngineInfo("custom", "zip-any-file"),
        subcategory = "Archives & extraction",
    )
    val updated = withWorkspace.tools + tool
    return withWorkspace.copy(
        counts = withWorkspace.counts.copy(total = updated.size, active = updated.count { it.status == "active" || it.status == "beta" }),
        tools = updated.sortedWith(compareBy<ToolRecord> { it.category }.thenBy { it.name.lowercase(Locale.ROOT) }.thenBy { it.id }),
    )
}


/** Registers the native local File workspace tools without changing the generated base catalogue. */
fun Catalog.withFileWorkspaceTools(): Catalog {
    val definitions = listOf(
        Triple("file-to-txt", "File to TXT Converter", "Type or paste plain text, or extract readable text from supported files and save it as a TXT file."),
        Triple("file-organizer", "File Organizer", "Sort selected files into clear folders by type and export an organized copy without moving or deleting originals."),
        Triple("batch-file-renamer", "Batch File Renamer", "Preview and apply consistent prefixes, suffixes, numbering and literal replacements to many filenames in one operation."),
        Triple("duplicate-file-finder", "Duplicate File Finder", "Find identical files using SHA-256 content verification after size filtering; filenames alone are never treated as proof."),
        Triple("folder-size-analyzer", "Folder Size Analyzer", "Inspect folder contents, total storage, file-type breakdowns and the largest files without opening a terminal."),
        Triple("file-search", "File Search", "Find files by name and search inside supported text files with clear file and line references."),
        Triple("file-compare", "File & Folder Compare", "Compare two selected file sets to identify added, missing, changed and SHA-256-verified identical files."),
    )
    val existing = tools.mapTo(mutableSetOf()) { it.id }
    val additions = definitions.filterNot { it.first in existing }.mapIndexed { index, item ->
        val (id, name, description) = item
        ToolRecord(
            id = id,
            name = name,
            slug = id,
            description = description,
            category = "files",
            keywords = when (id) {
                "file-to-txt" -> listOf("file to txt", "convert to text", "extract text", "docx to txt", "pdf to txt", "plain text", "text extractor")
                "file-organizer" -> listOf("organize files", "sort files", "file manager", "file organizer", "folders", "move files", "documents", "phone storage")
                "batch-file-renamer" -> listOf("batch rename", "bulk rename", "rename files", "filename pattern", "number files", "prefix", "suffix")
                "duplicate-file-finder" -> listOf("duplicate finder", "find duplicates", "identical files", "same files", "free storage", "checksum")
                "folder-size-analyzer" -> listOf("folder size", "storage analyzer", "disk usage", "du", "largest files", "folder inventory", "storage usage")
                "file-search" -> listOf("find files", "search files", "grep", "search in files", "file finder", "text search", "folder search")
                "file-compare" -> listOf("compare folders", "compare files", "directory diff", "diff", "file comparison", "backup compare", "rsync dry run")
                else -> emptyList()
            },
            tags = when (id) {
                "file-to-txt" -> listOf("files", "text", "extract", "converter", "local")
                "file-organizer" -> listOf("files", "organize", "folders", "local", "mobile")
                "batch-file-renamer" -> listOf("files", "rename", "batch", "local", "mobile")
                "duplicate-file-finder" -> listOf("files", "duplicates", "sha256", "verify", "local")
                "folder-size-analyzer" -> listOf("files", "storage", "folder", "analysis", "local", "mobile")
                "file-search" -> listOf("files", "search", "find", "grep", "local", "mobile")
                "file-compare" -> listOf("files", "compare", "diff", "backup", "sha256", "local")
                else -> emptyList()
            },
            icon = when (id) {
                "file-to-txt" -> "FileText"
                "file-organizer" -> "FolderTree"
                "batch-file-renamer" -> "FilePenLine"
                "duplicate-file-finder" -> "Files"
                "folder-size-analyzer" -> "HardDrive"
                "file-search" -> "FileSearch"
                else -> "GitCompareArrows"
            },
            popularity = when (id) {
                "file-organizer" -> 1120
                "duplicate-file-finder" -> 1100
                "file-search" -> 1090
                "file-to-txt" -> 1080
                "folder-size-analyzer" -> 1060
                "batch-file-renamer" -> 1050
                "file-compare" -> 1030
                else -> 0
            },
            featured = true,
            clientSide = true,
            requiresBackend = false,
            requiresAuth = false,
            status = "active",
            related = emptyList(),
            engine = if (id == "file-to-txt") EngineInfo("file-converter", id) else EngineInfo("custom", id),
            subcategory = when (id) {
                "file-to-txt" -> "Text extraction"
                "file-organizer", "batch-file-renamer" -> "Organization"
                "duplicate-file-finder", "file-compare" -> "Verification"
                "folder-size-analyzer" -> "Analysis"
                else -> "Search"
            },
        )
    }
    if (additions.isEmpty()) return this
    val updated = (tools + additions).sortedWith(
        compareBy<ToolRecord> { it.category }
            .thenBy { it.name.lowercase(Locale.ROOT) }
            .thenBy { it.id }
    )
    return copy(
        counts = counts.copy(total = updated.size, active = updated.count { it.status == "active" || it.status == "beta" }),
        tools = updated,
    )
}

/** Registers Camera Studio in the native tool catalogue without changing the generated shared catalogue. */
fun Catalog.withCameraStudio(): Catalog {
    if (tools.any { it.id == "camera-studio" }) return this
    val tool = ToolRecord(
        id = "camera-studio",
        name = "Camera Studio",
        slug = "camera-studio",
        description = "Take photos and record videos. Switch between the front and back cameras, zoom in or out, adjust brightness, apply color filters, and save your captures to your device.",
        category = "photography",
        keywords = listOf("camera", "camera studio", "photo", "photography", "video", "selfie", "front camera", "rear camera", "recording", "capture", "flash", "torch"),
        tags = listOf("camera", "photo", "video", "creator"),
        icon = "Camera",
        popularity = 1200,
        featured = true,
        clientSide = true,
        requiresBackend = false,
        requiresAuth = false,
        status = "active",
        related = emptyList(),
        engine = EngineInfo("custom", "camera-studio"),
        subcategory = "Camera",
    )
    val updated = tools + tool
    return copy(
        counts = counts.copy(total = updated.size, active = updated.count { it.status == "active" || it.status == "beta" }),
        tools = updated.sortedWith(compareBy<ToolRecord> { it.category }.thenBy { it.name.lowercase(Locale.ROOT) }.thenBy { it.id }),
    )
}

internal val webSearchSynonyms = mapOf(
    "photo" to listOf("image", "picture", "pic"), "picture" to listOf("image", "photo"), "pic" to listOf("image", "photo"),
    "img" to listOf("image"), "compress" to listOf("minify", "shrink", "optimize", "size"), "resize" to listOf("scale", "dimensions", "size"),
    "json" to listOf("javascript object"), "pwd" to listOf("password"), "pass" to listOf("password"), "bmi" to listOf("body mass", "weight"),
    "percent" to listOf("percentage", "%"), "qr" to listOf("qrcode", "barcode"), "uuid" to listOf("guid"),
    "hash" to listOf("checksum", "digest", "sha", "md5"), "color" to listOf("colour", "hex", "rgb"),
    "mockup" to listOf("fake", "demo", "chat", "screenshot"), "invoice" to listOf("bill", "receipt"), "pdf" to listOf("document"),
    "encode" to listOf("encoding", "base64"), "decode" to listOf("decoding"),
    "a11y" to listOf("accessibility"), "contrast" to listOf("color contrast", "wcag"),
    "alt" to listOf("alt-text", "image description"), "focus" to listOf("focus ring", "focus state"),
    "aria" to listOf("accessible name", "accessibility tree"), "tab" to listOf("keyboard navigation", "tab order"),
    "animation" to listOf("motion", "reduced motion"), "readability" to listOf("plain language", "text spacing"),
)

fun Catalog.webSearch(query: String, limit: Int = Int.MAX_VALUE, includeRelatedReferences: Boolean = false): List<ToolRecord> =
    cachedWebSearch(query, limit, includeRelatedReferences)

fun Catalog.search(query: String, categoryId: String? = null): List<ToolRecord> {
    return webSearch(query, includeRelatedReferences = true).filter { categoryId == null || it.category == categoryId }
}

private fun relatedAlphabeticalKey(value: String): String =
    Normalizer.normalize(value, Normalizer.Form.NFKD)
        .replace(Regex("\\p{M}+"), "")
        .lowercase(Locale.ROOT)
        .replace(Regex("[^a-z0-9]+"), " ")
        .trim()

private data class RelatedSearchTerm(val value: String, val weight: Double, val order: Int)
private data class RelatedSearchScore(val tool: ToolRecord, var matches: Int = 0, var score: Double = 0.0)

private val relatedSearchStopWords = setOf(
    "a", "an", "and", "are", "as", "at", "by", "for", "from", "in", "into", "is", "it", "of", "on", "or", "the", "to", "with",
    "app", "apps", "best", "create", "created", "creating", "free", "generate", "generated", "generating", "generator", "online",
    "simple", "studio", "tool", "tools", "utility", "utilities", "use", "using", "web", "env", "calculator", "converter",
)

private fun relatedSearchTerms(tool: ToolRecord): List<RelatedSearchTerm> {
    val weights = linkedMapOf<String, Double>()
    fun add(value: String, weight: Double) {
        Normalizer.normalize(value, Normalizer.Form.NFKD)
            .replace(Regex("\\p{M}+"), "")
            .lowercase(Locale.ROOT)
            .split(Regex("[^a-z0-9]+"))
            .filter { it.length >= 2 && it !in relatedSearchStopWords }
            .forEach { token -> weights[token] = maxOf(weights[token] ?: 0.0, weight) }
    }
    add(tool.name, 2.0)
    add(tool.subcategory.orEmpty(), 1.35)
    tool.keywords.forEach { add(it, 1.15) }
    tool.tags.forEach { add(it, 0.8) }
    return weights.entries.mapIndexed { order, entry -> RelatedSearchTerm(entry.key, entry.value, order) }
        .sortedWith(compareByDescending<RelatedSearchTerm> { it.weight }.thenBy { it.order })
        .take(8)
}

/** Mirrors Web's search-backed task-neighbour ranking before any category-only fallback. */
private fun Catalog.relatedSearchTools(
    tool: ToolRecord,
    candidatesById: Map<String, ToolRecord>,
    excludedIds: Set<String>,
    limit: Int,
): List<ToolRecord> {
    if (limit <= 0) return emptyList()
    val scores = linkedMapOf<String, RelatedSearchScore>()
    for (term in relatedSearchTerms(tool)) {
        webSearch(term.value, 48, includeRelatedReferences = true).forEachIndexed { index, result ->
            val candidate = candidatesById[result.id] ?: return@forEachIndexed
            if (
                candidate.id == tool.id || candidate.id in excludedIds || candidate.status == "planned" ||
                (tool.category == "developer" && candidate.category != "developer")
            ) return@forEachIndexed
            val current = scores.getOrPut(candidate.id) { RelatedSearchScore(candidate) }
            current.matches += 1
            current.score += term.weight / (12 + index)
        }
    }
    val sourceSubcategory = relatedAlphabeticalKey(tool.subcategory.orEmpty())
    return scores.values.sortedWith(
        compareByDescending<RelatedSearchScore> { it.matches }
            .thenByDescending { it.score }
            .thenByDescending {
                sourceSubcategory.isNotEmpty() && relatedAlphabeticalKey(it.tool.subcategory.orEmpty()) == sourceSubcategory
            }
            .thenByDescending { it.tool.category == tool.category }
            .thenBy { relatedAlphabeticalKey(it.tool.name) }
            .thenBy { it.tool.id }
    ).take(limit).map { it.tool }
}

/** Preserve declared links, then use the canonical search ranking before the category fallback. */
fun Catalog.relatedTools(tool: ToolRecord, limit: Int = 6): List<ToolRecord> {
    if (limit <= 0) return emptyList()
    if (tool.category == "accessibility") {
        return accessibilityDiscoveryTools().filter { it.id != tool.id }.take(limit)
    }

    // Resolve ordinary catalogue destinations as well as Studio projections. Web-only
    // references are stored separately for native catalogues and must remain resolvable here.
    // Legacy Accessibility variants are represented by their canonical Studio projection;
    // the retired audio alias resolves to the canonical Song Metadata Analyzer below.
    val catalogueCandidates = (tools + relatedReferenceTools).filter {
        it.category != "accessibility" && it.id != "audio-analyze-studio"
    }
    val relatedCandidates = (
        catalogueCandidates + accessibilityDiscoveryTools() + developerStudioTools()
    ).distinctBy { it.id }
    val byId = relatedCandidates.associateBy { it.id }
    val seen = mutableSetOf(tool.id)
    val related = buildList {
        for (id in tool.related) {
            val target = if (id == "audio-analyze-studio") {
                byId["song-metadata-analyzer"]
            } else {
                accessibilityStudioForId(id) ?: byId[id]
            } ?: continue
            if (target.status == "planned" || !seen.add(target.id)) continue
            add(target)
            if (size >= limit) break
        }
    }
    if (related.size >= limit) return related.take(limit)

    val semantic = relatedSearchTools(tool, byId, seen, limit - related.size)
    semantic.forEach { seen.add(it.id) }
    val withSemantic = related + semantic
    if (withSemantic.size >= limit) return withSemantic.take(limit)

    // Web exposes only Studio workspaces in the Developer category. Category ordering
    // is retained only as a final fallback when task search has too few candidates.
    val fallbackCandidates = if (tool.category == "developer") developerStudioTools() else relatedCandidates
    val rest = fallbackCandidates.asSequence()
        .filter { it.category == tool.category && it.id !in seen && it.status != "planned" }
        .distinctBy { it.id }
        .sortedWith(
            if (tool.category == "developer") compareByDescending<ToolRecord> { it.popularity }.thenBy { it.id }
            else compareBy<ToolRecord>({ relatedAlphabeticalKey(it.name) }, { it.id })
        )
        .toList()
    return (withSemantic + rest).take(limit)
}

fun ToolRecord.nativeDisclaimerText(): String? = when (disclaimer) {
    "health" -> "Estimates only — not medical advice."
    "finance" -> "Estimates based on your inputs — not financial advice."
    "earnings" -> "Editable assumptions. Not a prediction of actual payouts."
    "mockup" -> "DEMO / MOCKUP / FICTIONAL — not authentic evidence."
    "estimate" -> "Approximate result. Check assumptions before relying on it."
    else -> null
}

fun Catalog.featuredOrPopular(limit: Int = 8): List<ToolRecord> = (tools + relatedReferenceTools).asSequence()
    .filter { it.featured || it.status == "active" }.sortedWith(compareByDescending<ToolRecord> { it.featured }.thenByDescending { it.popularity }.thenBy { it.name }).take(limit).toList()

/** Adds Date & Time operations implemented by the local Kotlin engine. */
fun Catalog.withDateTimeExtensions(): Catalog {
    val additions = listOf(
        ToolRecord(
            id = "age-calculator", name = "Age Calculator", slug = "age-calculator",
            description = "Calculate your age in years, months, and days.", category = "datetime",
            keywords = listOf("age", "calculator", "years", "months", "days", "birthday"),
            tags = listOf("age", "calculator", "date"), icon = "Calendar", popularity = 83, featured = false,
            clientSide = true, requiresBackend = false, requiresAuth = false, status = "active",
            related = listOf("birthday-countdown", "date-difference", "time-until-calculator"),
            engine = EngineInfo("datetime", "age", mapOf("op" to "age")),
        ),
        ToolRecord(
            id = "date-calculator", name = "Date Calculator", slug = "date-calculator",
            description = "Add or subtract years, months, weeks, and days from a date.", category = "datetime",
            keywords = listOf("date", "calculator", "add", "subtract", "years", "months", "weeks", "days"),
            tags = listOf("date", "arithmetic", "add", "subtract"), icon = "Calendar", popularity = 84, featured = false,
            clientSide = true, requiresBackend = false, requiresAuth = false, status = "active",
            related = listOf("date-difference", "workday-calculator", "business-day-calculator"),
            engine = EngineInfo("datetime", "date-add", mapOf("op" to "date-add")),
        ),
        ToolRecord(
            id = "duration-calculator", name = "Duration Calculator", slug = "duration-calculator",
            description = "Calculate exact elapsed time between two date and time values.", category = "datetime",
            keywords = listOf("duration", "elapsed", "time", "hours", "minutes", "seconds"),
            tags = listOf("duration", "elapsed-time", "date"), icon = "Calendar", popularity = 85, featured = false,
            clientSide = true, requiresBackend = false, requiresAuth = false, status = "active",
            related = listOf("date-difference", "countdown", "time-until-calculator"),
            engine = EngineInfo("datetime", "duration", mapOf("op" to "duration")),
        ),
        ToolRecord(
            id = "meeting-time-planner", name = "Meeting Time Planner", slug = "meeting-time-planner",
            description = "Find shared working-hour slots across cities and export an ICS invite.", category = "datetime",
            keywords = listOf("meeting", "planner", "timezone", "working", "hours", "calendar", "ics"),
            tags = listOf("meeting", "timezone", "planner", "calendar"), icon = "Calendar", popularity = 91, featured = true,
            clientSide = true, requiresBackend = false, requiresAuth = false, status = "active",
            related = listOf("timezone-converter", "world-clock", "countdown"),
            engine = EngineInfo("datetime", "meeting-planner", mapOf("op" to "meeting-planner")),
        ),
    )
    val existingIds = tools.mapTo(mutableSetOf()) { it.id }
    val missing = additions.filterNot { it.id in existingIds }
    if (missing.isEmpty()) return this
    val updated = (tools + missing).sortedWith(
        compareBy<ToolRecord> { it.category }
            .thenBy { it.name.lowercase(Locale.ROOT) }
            .thenBy { it.id }
    )
    return copy(
        counts = counts.copy(
            total = updated.size,
            active = updated.count { it.status == "active" || it.status == "beta" },
        ),
        tools = updated,
    )
}

