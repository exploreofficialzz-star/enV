package com.chastech.env

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.GenericShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Archive
import androidx.compose.material.icons.outlined.AttachFile
import androidx.compose.material.icons.outlined.AutoStories
import androidx.compose.material.icons.outlined.Backup
import androidx.compose.material.icons.outlined.Bookmark
import androidx.compose.material.icons.outlined.BookmarkBorder
import androidx.compose.material.icons.outlined.ChevronLeft
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.DeleteForever
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.FolderOpen
import androidx.compose.material.icons.outlined.FormatListBulleted
import androidx.compose.material.icons.outlined.Highlight
import androidx.compose.material.icons.outlined.Restore
import androidx.compose.material.icons.outlined.Stop
import androidx.compose.material.icons.outlined.TextFields
import androidx.compose.material.icons.outlined.Unarchive
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VolumeUp
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.platform.LocalDensity
import kotlin.math.roundToInt

// ---------------------------------------------------------------------------------------------
// A book — the physical book: hardcover, leather boards, paper pages. Visual layer only.
// ---------------------------------------------------------------------------------------------

internal val ABOOK_LEATHER_A = Color(0xFF1F4D46)
internal val ABOOK_LEATHER_B = Color(0xFF123029)
internal val ABOOK_FOIL = Color(0xFFD9B45C)
internal val ABOOK_FOIL_HI = Color(0xFFF4E1A6)
internal val ABOOK_FOIL_LO = Color(0xFF9C7625)
internal val ABOOK_RIBBON = Color(0xFFB3342F)

private val ABOOK_RIBBON_SHAPE = GenericShape { size, _ ->
    moveTo(0f, 0f); lineTo(size.width, 0f); lineTo(size.width, size.height)
    lineTo(size.width / 2f, size.height * 0.8f); lineTo(0f, size.height); close()
}

internal enum class ABookSide { LEFT, RIGHT, SINGLE }

@Composable
internal fun ABookDesk(content: @Composable BoxScope.() -> Unit) {
    val dark = isSystemInDarkTheme()
    val desk = if (dark) listOf(Color(0xFF1B1F21), Color(0xFF101314)) else listOf(Color(0xFFE7DFCD), Color(0xFFCDC3AE))
    Box(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Brush.verticalGradient(desk)).padding(horizontal = 10.dp, vertical = 14.dp),
        contentAlignment = Alignment.TopCenter,
        content = content
    )
}

/** The closed hardcover: tap it (or Open) to open the book; the ribbon opens it at the last page. */
@Composable
internal fun ABookClosedCover(count: Int, ready: Boolean, canContinue: Boolean, onOpen: () -> Unit, onContinue: () -> Unit, onNew: () -> Unit, onRestore: () -> Unit) {
    val coverShape = RoundedCornerShape(topStart = 4.dp, topEnd = 12.dp, bottomEnd = 12.dp, bottomStart = 4.dp)
    Column(Modifier.fillMaxWidth().padding(vertical = 18.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(34.dp)) {
        Box(Modifier.fillMaxWidth(0.74f).widthIn(max = 340.dp).aspectRatio(0.75f)) {
            Box( // page block
                Modifier.matchParentSize().padding(start = 6.dp, top = 6.dp).offset(x = 9.dp, y = 6.dp)
                    .clip(RoundedCornerShape(3.dp, 8.dp, 8.dp, 3.dp))
                    .background(Brush.verticalGradient(listOf(Color(0xFFFBF5E8), Color(0xFFEFE4C6))))
                    .drawBehind {
                        var x = size.width - 14.dp.toPx()
                        while (x < size.width) { drawLine(Color(0x55785F36), Offset(x, 0f), Offset(x, size.height), 1f); x += 3.dp.toPx() }
                    }
            )
            Box(
                Modifier.matchParentSize().shadow(18.dp, coverShape).clip(coverShape)
                    .background(Brush.linearGradient(listOf(ABOOK_LEATHER_A, ABOOK_LEATHER_B)))
                    .semantics { contentDescription = "Open A book, $count " + (if (count == 1) "page" else "pages"); role = Role.Button }
                    .clickable(enabled = ready, onClick = onOpen)
            ) {
                Box( // hinge groove
                    Modifier.fillMaxHeight().width(30.dp).background(Brush.horizontalGradient(listOf(Color(0x66000000), Color(0x0DFFFFFF), Color(0x47000000), Color.Transparent)))
                )
                Box( // foil frame
                    Modifier.matchParentSize().padding(start = 44.dp, top = 18.dp, end = 18.dp, bottom = 18.dp)
                        .border(BorderStroke(1.5.dp, ABOOK_FOIL), RoundedCornerShape(6.dp)).padding(5.dp)
                        .border(BorderStroke(1.dp, ABOOK_FOIL.copy(alpha = 0.5f)), RoundedCornerShape(4.dp))
                )
                Column(Modifier.align(Alignment.Center).padding(start = 26.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Icon(Icons.Outlined.AutoStories, contentDescription = null, tint = ABOOK_FOIL, modifier = Modifier.size(76.dp))
                    Box(Modifier.width(96.dp).height(2.dp).background(Brush.horizontalGradient(listOf(Color.Transparent, ABOOK_FOIL, Color.Transparent))))
                    Text(count.toString(), color = ABOOK_FOIL, fontFamily = FontFamily.Serif, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, letterSpacing = 4.sp)
                }
            }
            if (canContinue) {
                Box(
                    Modifier.align(Alignment.BottomStart).offset(x = 150.dp, y = 44.dp).size(width = 40.dp, height = 70.dp)
                        .semantics { contentDescription = "Open at the last page"; role = Role.Button }
                        .clickable(enabled = ready, onClick = onContinue),
                    contentAlignment = Alignment.TopCenter
                ) {
                    Box(Modifier.width(18.dp).fillMaxHeight().shadow(3.dp, ABOOK_RIBBON_SHAPE).clip(ABOOK_RIBBON_SHAPE).background(ABOOK_RIBBON))
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            Button(onClick = onOpen, enabled = ready, modifier = Modifier.heightIn(min = 48.dp)) { Text("Open") }
            OutlinedButton(onClick = onNew, enabled = ready, modifier = Modifier.heightIn(min = 48.dp)) { Text("New page") }
            IconButton(onClick = onRestore, enabled = ready) { Icon(Icons.Outlined.FolderOpen, contentDescription = "Restore a backup") }
        }
    }
}

/** Leather cover board with gold corners and a stitched edge; the pages and tools sit on it. */
@Composable
internal fun ABookBoard(modifier: Modifier, content: @Composable BoxScope.() -> Unit) {
    val shape = RoundedCornerShape(topStart = 8.dp, topEnd = 16.dp, bottomEnd = 16.dp, bottomStart = 8.dp)
    Box(
        modifier.shadow(20.dp, shape).clip(shape)
            .background(Brush.linearGradient(listOf(ABOOK_LEATHER_A, ABOOK_LEATHER_B)))
            .drawBehind {
                val dash = PathEffect.dashPathEffect(floatArrayOf(10f, 8f))
                val inset = 4.dp.toPx()
                drawRoundRect(ABOOK_FOIL_HI.copy(alpha = 0.28f), Offset(inset, inset), Size(size.width - inset * 2, size.height - inset * 2), androidx.compose.ui.geometry.CornerRadius(12.dp.toPx()), style = androidx.compose.ui.graphics.drawscope.Stroke(1.5.dp.toPx(), pathEffect = dash))
                val c = 22.dp.toPx()
                val gold = Brush.linearGradient(listOf(ABOOK_FOIL_HI, ABOOK_FOIL_LO))
                fun corner(x: Float, y: Float, dx: Float, dy: Float) {
                    val path = androidx.compose.ui.graphics.Path().apply { moveTo(x, y); lineTo(x + dx * c, y); lineTo(x, y + dy * c); close() }
                    drawPath(path, gold)
                }
                corner(0f, 0f, 1f, 1f); corner(size.width, 0f, -1f, 1f); corner(0f, size.height, 1f, -1f); corner(size.width, size.height, -1f, -1f)
            },
        content = content
    )
}

/** A sheet of paper with stacked page edges and a gutter shadow on the side facing the spine. */
@Composable
internal fun ABookPaper(palette: ABookPalette, side: ABookSide, modifier: Modifier, content: @Composable ColumnScope.() -> Unit) {
    val shape = when (side) {
        ABookSide.LEFT -> RoundedCornerShape(topStart = 4.dp, bottomStart = 4.dp)
        ABookSide.RIGHT -> RoundedCornerShape(topEnd = 4.dp, bottomEnd = 4.dp)
        ABookSide.SINGLE -> RoundedCornerShape(4.dp)
    }
    Column(
        modifier.clip(shape).background(palette.paper).drawBehind {
            val g = 46.dp.toPx()
            when (side) {
                ABookSide.LEFT -> drawRect(Brush.horizontalGradient(listOf(Color.Transparent, Color(0x42281C08)), startX = size.width - g, endX = size.width), Offset(size.width - g, 0f), Size(g, size.height))
                ABookSide.RIGHT -> drawRect(Brush.horizontalGradient(listOf(Color(0x42281C08), Color.Transparent), startX = 0f, endX = g), Offset.Zero, Size(g, size.height))
                ABookSide.SINGLE -> Unit
            }
        }.border(BorderStroke(1.dp, palette.edge.copy(alpha = 0.6f)), shape),
        content = content
    )
}

@Composable
internal fun ABookTool(label: String, icon: ImageVector, onClick: () -> Unit, pressed: Boolean = false, enabled: Boolean = true, badge: Int = 0) {
    val shape = RoundedCornerShape(11.dp)
    val face = if (pressed) Brush.verticalGradient(listOf(ABOOK_FOIL_HI, ABOOK_FOIL)) else Brush.verticalGradient(listOf(Color(0x2E000000), Color(0x4D000000)))
    Box(
        Modifier.size(46.dp).clip(shape).background(face).border(1.dp, if (pressed) ABOOK_FOIL_LO else Color(0x14FFFFFF), shape)
            .semantics { contentDescription = label; role = Role.Button }
            .clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center
    ) {
        Icon(icon, contentDescription = null, tint = if (pressed) Color(0xFF2B2110) else ABOOK_FOIL_HI.copy(alpha = if (enabled) 1f else 0.35f), modifier = Modifier.size(22.dp))
        if (badge > 0) Box(Modifier.align(Alignment.TopEnd).padding(2.dp).defaultMinSize(minWidth = 16.dp, minHeight = 16.dp).clip(RoundedCornerShape(8.dp)).background(ABOOK_RIBBON), contentAlignment = Alignment.Center) {
            Text(if (badge > 99) "99+" else badge.toString(), color = Color.White, fontSize = 9.sp, modifier = Modifier.padding(horizontal = 3.dp))
        }
    }
}

@Composable
private fun ABookRailGroup(content: @Composable RowScope.() -> Unit) {
    Row(Modifier.padding(horizontal = 4.dp), horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically, content = content)
}

/** Icon-only tools set into the leather board. Every tool has an accessible name. */
@Composable
internal fun ABookRail(
    mode: ABookReadingMode, onMode: (ABookReadingMode) -> Unit,
    hasPage: Boolean, trashed: Boolean, pinned: Boolean, archivedPage: Boolean,
    compact: Boolean, contentsActive: Boolean,
    onClose: () -> Unit, onContents: () -> Unit, onNew: () -> Unit,
    onPin: () -> Unit, onArchive: () -> Unit, onTrash: () -> Unit, onRestore: () -> Unit, onDelete: () -> Unit,
    onHighlight: () -> Unit, annotationCount: Int, onExportAnnotations: () -> Unit,
    speaking: Boolean, onToggleSpeech: () -> Unit,
    textOpen: Boolean, onToggleText: () -> Unit,
    pocketOpen: Boolean, pocketCount: Int, onPocket: () -> Unit,
    onExportBackup: () -> Unit, onImportBackup: () -> Unit, onExportPage: () -> Unit
) {
    var backupMenu by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), verticalAlignment = Alignment.CenterVertically) {
        ABookRailGroup {
            ABookTool("Close book", Icons.AutoMirrored.Outlined.ArrowBack, onClose)
            if (compact) ABookTool("Contents", Icons.Outlined.FormatListBulleted, onContents, pressed = contentsActive)
            ABookTool("New page", Icons.Outlined.Add, onNew)
        }
        ABookRailGroup {
            ABookTool("Write", Icons.Outlined.Edit, { onMode(ABookReadingMode.WRITE) }, pressed = mode == ABookReadingMode.WRITE, enabled = hasPage)
            ABookTool("Read", Icons.Outlined.Visibility, { onMode(ABookReadingMode.READ) }, pressed = mode == ABookReadingMode.READ, enabled = hasPage)
            if (mode == ABookReadingMode.WRITE) ABookTool("Highlight", Icons.Outlined.Highlight, onHighlight, enabled = hasPage && !trashed)
            ABookTool("Page colour and text", Icons.Outlined.TextFields, onToggleText, pressed = textOpen)
            ABookTool(if (speaking) "Stop listening" else "Listen", if (speaking) Icons.Outlined.Stop else Icons.Outlined.VolumeUp, onToggleSpeech, pressed = speaking, enabled = hasPage)
            ABookTool("Export highlights and quotes", Icons.Outlined.Download, onExportAnnotations, enabled = annotationCount > 0, badge = annotationCount)
        }
        if (hasPage) ABookRailGroup {
            if (trashed) {
                ABookTool("Restore page", Icons.Outlined.Restore, onRestore)
                ABookTool("Delete page forever", Icons.Outlined.DeleteForever, onDelete)
            } else {
                ABookTool(if (pinned) "Remove bookmark" else "Bookmark page", if (pinned) Icons.Outlined.Bookmark else Icons.Outlined.BookmarkBorder, onPin, pressed = pinned)
                ABookTool(if (archivedPage) "Unarchive page" else "Archive page", if (archivedPage) Icons.Outlined.Unarchive else Icons.Outlined.Archive, onArchive)
                ABookTool("Move page to trash", Icons.Outlined.Delete, onTrash)
            }
        }
        ABookRailGroup {
            ABookTool("Pocket: files and history", Icons.Outlined.AttachFile, onPocket, pressed = pocketOpen, enabled = hasPage, badge = pocketCount)
            Box {
                ABookTool("Backup", Icons.Outlined.Backup, { backupMenu = true })
                DropdownMenu(expanded = backupMenu, onDismissRequest = { backupMenu = false }) {
                    DropdownMenuItem(text = { Text("Export backup") }, onClick = { backupMenu = false; onExportBackup() })
                    DropdownMenuItem(text = { Text("Import backup") }, onClick = { backupMenu = false; onImportBackup() })
                    DropdownMenuItem(text = { Text("Export page as Markdown") }, enabled = hasPage, onClick = { backupMenu = false; onExportPage() })
                }
            }
        }
    }
}

/** Page colour and type controls, drawn on paper under the rail. */
@Composable
internal fun ABookTextOptions(prefs: ABookReadingPrefs, onPrefs: (ABookReadingPrefs) -> Unit) {
    val chrome = abookPalette(ABookTheme.PAPER, isSystemInDarkTheme())
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(chrome.paper).border(1.dp, chrome.edge, RoundedCornerShape(14.dp)).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            ABookTheme.values().forEach { theme ->
                val active = prefs.theme == theme
                Box(
                    Modifier.size(42.dp)
                        .semantics { contentDescription = theme.label + " page"; role = Role.RadioButton }
                        .clip(androidx.compose.foundation.shape.CircleShape).background(abookPalette(theme, false).paper)
                        .border(if (active) 3.dp else 1.dp, if (active) chrome.accent else chrome.edge, androidx.compose.foundation.shape.CircleShape)
                        .clickable { onPrefs(prefs.copy(theme = theme)) }
                )
            }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            ABookFont.values().forEach { font ->
                if (prefs.font == font) Button(onClick = {}) { Text(font.label) } else OutlinedButton(onClick = { onPrefs(prefs.copy(font = font)) }) { Text(font.label) }
            }
        }
        Text("Size · ${prefs.size}", style = MaterialTheme.typography.labelMedium, color = chrome.muted)
        Slider(value = prefs.size.toFloat(), onValueChange = { onPrefs(prefs.copy(size = it.roundToInt())) }, valueRange = ABOOK_SIZE_MIN.toFloat()..ABOOK_SIZE_MAX.toFloat())
        Text("Spacing · " + String.format(java.util.Locale.US, "%.2f", prefs.lineHeight), style = MaterialTheme.typography.labelMedium, color = chrome.muted)
        Slider(value = prefs.lineHeight.toFloat(), onValueChange = { onPrefs(prefs.copy(lineHeight = it.toDouble())) }, valueRange = ABOOK_LINE_MIN.toFloat()..ABOOK_LINE_MAX.toFloat())
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            ABookMargin.values().forEach { margin ->
                if (prefs.margin == margin) Button(onClick = {}) { Text(margin.label) } else OutlinedButton(onClick = { onPrefs(prefs.copy(margin = margin)) }) { Text(margin.label) }
            }
        }
    }
}

@Composable
internal fun ABookInput(
    value: String, onChange: (String) -> Unit, placeholder: String, style: TextStyle, palette: ABookPalette,
    modifier: Modifier = Modifier, enabled: Boolean = true, align: TextAlign = TextAlign.Start
) {
    BasicTextField(
        value = value, onValueChange = onChange, enabled = enabled, singleLine = true,
        textStyle = style.copy(textAlign = align), cursorBrush = SolidColor(palette.accent), modifier = modifier,
        decorationBox = { inner ->
            Box(Modifier.fillMaxWidth(), contentAlignment = when (align) { TextAlign.Center -> Alignment.Center; else -> Alignment.CenterStart }) {
                if (value.isEmpty()) Text(placeholder, style = style.copy(color = palette.muted.copy(alpha = 0.55f), fontStyle = FontStyle.Italic, textAlign = align), maxLines = 1)
                inner()
            }
        }
    )
}

/** The ruled body of a page: margin line, ruled lines that scroll with the text, placeholder. */
@Composable
internal fun ABookRuledField(
    value: TextFieldValue, onChange: (TextFieldValue) -> Unit, prefs: ABookReadingPrefs, palette: ABookPalette,
    enabled: Boolean, minHeight: Dp, modifier: Modifier = Modifier
) {
    val style = abookTextStyle(prefs, palette)
    val lineHeightPx = with(LocalDensity.current) { (prefs.size * prefs.lineHeight).sp.toPx() }
    BasicTextField(
        value = value, onValueChange = onChange, enabled = enabled, textStyle = style, cursorBrush = SolidColor(palette.accent),
        modifier = modifier.fillMaxWidth().heightIn(min = minHeight).drawBehind {
            var y = lineHeightPx
            while (y < size.height) { drawLine(palette.edge.copy(alpha = 0.55f), Offset(0f, y), Offset(size.width, y), 1f); y += lineHeightPx }
            drawLine(Color(0x61BE4646), Offset(10.dp.toPx(), 0f), Offset(10.dp.toPx(), size.height), 1f)
        },
        decorationBox = { inner ->
            Box(Modifier.fillMaxWidth().padding(start = 22.dp, end = 4.dp)) {
                if (value.text.isEmpty()) Text("Write…", style = style.copy(color = palette.muted.copy(alpha = 0.5f), fontStyle = FontStyle.Italic))
                inner()
            }
        }
    )
}

/** One Contents line: title, dotted leader, folio number. */
@Composable
internal fun ABookTocRow(title: String, folio: Int, current: Boolean, bookmarked: Boolean, palette: ABookPalette, onClick: () -> Unit) {
    val style = TextStyle(color = palette.ink, fontFamily = FontFamily.Serif, fontSize = 16.sp, fontWeight = if (current) FontWeight.SemiBold else FontWeight.Normal)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(4.dp))
            .background(if (current) palette.accent.copy(alpha = 0.10f) else Color.Transparent)
            .semantics { role = Role.Button }.clickable(onClick = onClick).padding(horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        if (bookmarked) Box(Modifier.size(8.dp, 14.dp).clip(ABOOK_RIBBON_SHAPE).background(ABOOK_RIBBON))
        Text(title.ifBlank { "Untitled" }, style = style, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        Box(
            Modifier.weight(1f).height(1.dp).drawBehind {
                drawLine(palette.edge, Offset(0f, 0f), Offset(size.width, 0f), 2.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(2f, 7f)))
            }
        )
        Text(folio.toString(), style = style.copy(color = palette.muted, fontWeight = FontWeight.Normal))
    }
}

@Composable
internal fun ABookSearchField(value: String, onChange: (String) -> Unit, palette: ABookPalette) {
    val style = TextStyle(color = palette.ink, fontFamily = FontFamily.Serif, fontSize = 15.sp)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 44.dp).drawBehind { drawLine(palette.edge, Offset(0f, size.height), Offset(size.width, size.height), 1f) },
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Icon(androidx.compose.material.icons.Icons.Outlined.Search, contentDescription = null, tint = palette.muted, modifier = Modifier.size(18.dp))
        ABookInput(value, onChange, "Search", style, palette, Modifier.weight(1f).semantics { contentDescription = "Search notes" })
    }
}

@Composable
internal fun ABookFolio(index: Int, count: Int, palette: ABookPalette, onPrev: () -> Unit, onNext: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = onPrev, enabled = index > 0) { Icon(androidx.compose.material.icons.Icons.Outlined.ChevronLeft, contentDescription = "Previous page", tint = palette.muted) }
        Text((index + 1).toString(), color = palette.ink, fontFamily = FontFamily.Serif, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
        IconButton(onClick = onNext, enabled = index >= 0 && index < count - 1) { Icon(androidx.compose.material.icons.Icons.Outlined.ChevronRight, contentDescription = "Next page", tint = palette.muted) }
    }
}
