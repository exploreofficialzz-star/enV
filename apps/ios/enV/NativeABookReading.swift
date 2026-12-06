import SwiftUI
import UIKit
import PDFKit
import AVFoundation

// A book — reading features for iOS. Everything here is local: no network and no cloud voices.
// The pure functions mirror src/lib/a-book/reading.ts so highlights and quotes written on any
// platform stay valid Markdown inside the shared note body.

// MARK: - Preferences

enum ABookReadingTheme: String, CaseIterable, Identifiable {
    case paper, white, sepia, night
    var id: String { rawValue }
    var label: String {
        switch self {
        case .paper: return "Paper"
        case .white: return "White"
        case .sepia: return "Sepia"
        case .night: return "Night"
        }
    }
    /// Night forces a dark page; White and Sepia force a light page; Paper follows the system.
    func colorScheme(system: ColorScheme) -> ColorScheme {
        switch self {
        case .night: return .dark
        case .white, .sepia: return .light
        case .paper: return system
        }
    }
}

enum ABookReadingFont: String, CaseIterable, Identifiable {
    case serif, sans, easy, mono
    var id: String { rawValue }
    var label: String {
        switch self {
        case .serif: return "Book serif"
        case .sans: return "Clean sans"
        case .easy: return "Easy reading"
        case .mono: return "Typewriter"
        }
    }
    var design: Font.Design {
        switch self {
        case .serif: return .serif
        case .sans, .easy: return .default
        case .mono: return .monospaced
        }
    }
    var uiDesign: UIFontDescriptor.SystemDesign {
        switch self {
        case .serif: return .serif
        case .sans, .easy: return .default
        case .mono: return .monospaced
        }
    }
    var tracking: CGFloat { self == .easy ? 0.4 : 0 }
}

enum ABookReadingMargin: String, CaseIterable, Identifiable {
    case narrow, normal, wide
    var id: String { rawValue }
    var label: String {
        switch self {
        case .narrow: return "Narrow"
        case .normal: return "Normal"
        case .wide: return "Wide"
        }
    }
    var padding: CGFloat {
        switch self {
        case .narrow: return 6
        case .normal: return 14
        case .wide: return 30
        }
    }
}

enum ABookReadingMode: String {
    case write, read
}

struct ABookReadingPrefs: Equatable {
    var theme: ABookReadingTheme = .paper
    var font: ABookReadingFont = .serif
    var size: Int = 17
    var lineHeight: Double = 1.7
    var margin: ABookReadingMargin = .normal

    static let sizeRange = 14...30
    static let lineHeightRange = 1.3...2.2

    func sanitized() -> ABookReadingPrefs {
        var copy = self
        copy.size = min(max(size, ABookReadingPrefs.sizeRange.lowerBound), ABookReadingPrefs.sizeRange.upperBound)
        let raw = lineHeight.isNaN ? 1.7 : lineHeight
        let clamped = min(max(raw, ABookReadingPrefs.lineHeightRange.lowerBound), ABookReadingPrefs.lineHeightRange.upperBound)
        copy.lineHeight = (clamped * 20).rounded() / 20
        return copy
    }

    func jsonString() -> String {
        let safe = sanitized()
        let object: [String: Any] = [
            "theme": safe.theme.rawValue,
            "font": safe.font.rawValue,
            "size": safe.size,
            "lineHeight": safe.lineHeight,
            "margin": safe.margin.rawValue
        ]
        guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]),
              let text = String(data: data, encoding: .utf8) else { return "{}" }
        return text
    }

    static func fromJSON(_ text: String?) -> ABookReadingPrefs {
        guard let text = text, let data = text.data(using: .utf8),
              let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return ABookReadingPrefs() }
        var prefs = ABookReadingPrefs()
        if let value = object["theme"] as? String, let theme = ABookReadingTheme(rawValue: value) { prefs.theme = theme }
        if let value = object["font"] as? String, let font = ABookReadingFont(rawValue: value) { prefs.font = font }
        if let value = object["margin"] as? String, let margin = ABookReadingMargin(rawValue: value) { prefs.margin = margin }
        if let value = object["size"] as? NSNumber { prefs.size = value.intValue }
        if let value = object["lineHeight"] as? NSNumber { prefs.lineHeight = value.doubleValue }
        return prefs.sanitized()
    }
}

// MARK: - Palette

struct ABookReadingPalette {
    let paper: Color
    let ink: Color
    let muted: Color
    let edge: Color
    let accent: Color
    let mark: Color
    let cover: Color
}

extension Color {
    static func abookHex(_ hex: UInt32, opacity: Double = 1) -> Color {
        Color(.sRGB,
              red: Double((hex >> 16) & 0xFF) / 255,
              green: Double((hex >> 8) & 0xFF) / 255,
              blue: Double(hex & 0xFF) / 255,
              opacity: opacity)
    }
}

extension ABookReadingTheme {
    func palette(systemDark: Bool) -> ABookReadingPalette {
        switch self {
        case .white:
            return ABookReadingPalette(paper: .abookHex(0xFFFFFF), ink: .abookHex(0x16181D), muted: .abookHex(0x4F565F), edge: .abookHex(0xD9D9D9),
                                       accent: .abookHex(0x087F70), mark: .abookHex(0xFFD400, opacity: 0.4), cover: .abookHex(0x1F4D46))
        case .sepia:
            return ABookReadingPalette(paper: .abookHex(0xF1E4C8), ink: .abookHex(0x3B2F1E), muted: .abookHex(0x6B5A3F), edge: .abookHex(0xCDB88C),
                                       accent: .abookHex(0x7A4B13), mark: .abookHex(0xFFC400, opacity: 0.47), cover: .abookHex(0x4A3520))
        case .night:
            return ABookReadingPalette(paper: .abookHex(0x14181B), ink: .abookHex(0xE6E1D6), muted: .abookHex(0xA7ADB4), edge: .abookHex(0x2D343A),
                                       accent: .abookHex(0x2EC4B6), mark: .abookHex(0xFFD400, opacity: 0.33), cover: .abookHex(0x0A1D1A))
        case .paper:
            if systemDark {
                return ABookReadingPalette(paper: .abookHex(0x24211A), ink: .abookHex(0xE8E0CE), muted: .abookHex(0xB0A68E), edge: .abookHex(0x4A4332),
                                           accent: .abookHex(0x2EC4B6), mark: .abookHex(0xFFD400, opacity: 0.33), cover: .abookHex(0x0F2A26))
            }
            return ABookReadingPalette(paper: .abookHex(0xFBF5E8), ink: .abookHex(0x2B2418), muted: .abookHex(0x6B6048), edge: .abookHex(0xD8CBA8),
                                       accent: .abookHex(0x1F6B5E), mark: .abookHex(0xFFD400, opacity: 0.4), cover: .abookHex(0x1F4D46))
        }
    }
}

struct ABookBoardStyle: ViewModifier {
    func body(content: Content) -> some View {
        content
            .background(
                LinearGradient(
                    colors: [Color.abookHex(0x173A32), Color.abookHex(0x0C241F)],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                ),
                in: RoundedRectangle(cornerRadius: 20)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 20)
                    .stroke(Color.abookHex(0xB89B61).opacity(0.32), lineWidth: 1)
            )
    }
}

// MARK: - Local settings storage (small per-device settings, never note content)

enum ABookReadingPageMemory {
    private static let maxRemembered = 200

    /// Recency-ordered JSON array of {k, p}; the oldest entries fall off after 200 PDFs.
    static func remember(json: String?, key: String, page: Int) -> String {
        guard !key.isEmpty, key.count <= 300, page >= 1 else { return json ?? "[]" }
        var entries: [(String, Int)] = []
        if let json = json, let data = json.data(using: .utf8),
           let array = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] {
            for item in array {
                if let k = item["k"] as? String, let p = (item["p"] as? NSNumber)?.intValue, !k.isEmpty, p >= 1, k != key {
                    entries.append((k, p))
                }
            }
        }
        entries.append((key, page))
        if entries.count > maxRemembered { entries = Array(entries.suffix(maxRemembered)) }
        let array: [[String: Any]] = entries.map { ["k": $0.0, "p": $0.1] }
        guard let data = try? JSONSerialization.data(withJSONObject: array),
              let text = String(data: data, encoding: .utf8) else { return "[]" }
        return text
    }

    static func recall(json: String?, key: String) -> Int {
        guard let json = json, let data = json.data(using: .utf8),
              let array = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] else { return 1 }
        for item in array {
            if (item["k"] as? String) == key, let p = (item["p"] as? NSNumber)?.intValue { return max(1, p) }
        }
        return 1
    }
}

enum ABookReadingStore {
    private static let prefsKey = "env.abook.reading.prefs.v1"
    private static let modeKey = "env.abook.reading.mode.v1"
    private static let lastNoteKey = "env.abook.reading.last-note.v1"
    private static let pdfPagesKey = "env.abook.reading.pdf-pages.v1"

    static func loadPrefs(_ defaults: UserDefaults = .standard) -> ABookReadingPrefs {
        ABookReadingPrefs.fromJSON(defaults.string(forKey: prefsKey))
    }
    static func savePrefs(_ prefs: ABookReadingPrefs, defaults: UserDefaults = .standard) {
        defaults.set(prefs.jsonString(), forKey: prefsKey)
    }
    static func mode(_ defaults: UserDefaults = .standard) -> ABookReadingMode {
        defaults.string(forKey: modeKey) == "read" ? .read : .write
    }
    static func saveMode(_ mode: ABookReadingMode, defaults: UserDefaults = .standard) {
        defaults.set(mode.rawValue, forKey: modeKey)
    }
    static func lastNoteID(_ defaults: UserDefaults = .standard) -> UUID? {
        defaults.string(forKey: lastNoteKey).flatMap { UUID(uuidString: $0) }
    }
    static func saveLastNoteID(_ id: UUID, defaults: UserDefaults = .standard) {
        defaults.set(id.uuidString, forKey: lastNoteKey)
    }
    static func pdfPage(key: String, defaults: UserDefaults = .standard) -> Int {
        ABookReadingPageMemory.recall(json: defaults.string(forKey: pdfPagesKey), key: key)
    }
    static func savePdfPage(key: String, page: Int, defaults: UserDefaults = .standard) {
        defaults.set(ABookReadingPageMemory.remember(json: defaults.string(forKey: pdfPagesKey), key: key, page: page), forKey: pdfPagesKey)
    }
}

// MARK: - Pure reading logic

struct ABookSelectionEdit: Equatable {
    var body: String
    var location: Int
    var length: Int
    var changed: Bool
}

struct ABookQuote: Equatable {
    var text: String
    var attribution: String
}

struct ABookAnnotations: Equatable {
    var highlights: [String]
    var quotes: [ABookQuote]
}

indirect enum ABookInline: Equatable {
    case plain(String)
    case strong([ABookInline])
    case emph([ABookInline])
    case mark([ABookInline])
    case code(String)
    case link(String, [ABookInline])
}

struct ABookListItem: Equatable {
    var content: [ABookInline]
    var checked: Bool?
}

indirect enum ABookBlock: Equatable {
    case heading(Int, [ABookInline])
    case paragraph([ABookInline])
    case list(ordered: Bool, items: [ABookListItem])
    case quote([ABookBlock])
    case codeBlock(String)
    case rule
}

enum ABookReadingLogic {
    static let maxInlineLine = 4000
    static let maxInlineDepth = 4
    static let maxBlockDepth = 3

    static func clampPage(_ page: Int, pageCount: Int) -> Int {
        pageCount < 1 ? 1 : min(pageCount, max(1, page))
    }

    // MARK: Highlights (UTF-16 offsets, matching NSRange and UITextView)

    /// Wraps the selection in ==highlight== markers per line, or removes them if already highlighted.
    static func toggleHighlight(body: String, location: Int, length: Int) -> ABookSelectionEdit {
        let unchanged = ABookSelectionEdit(body: body, location: location, length: length, changed: false)
        let u = Array(body.utf16)
        let a = location
        let b = location + length
        var from = max(0, min(a, b, u.count))
        var to = min(u.count, max(a, b))
        func isSpace(_ unit: UInt16) -> Bool {
            guard let scalar = Unicode.Scalar(unit) else { return false }
            return CharacterSet.whitespacesAndNewlines.contains(scalar)
        }
        func text(_ range: Range<Int>) -> String { String(decoding: u[range], as: UTF16.self) }
        while from < to && isSpace(u[from]) { from += 1 }
        while to > from && isSpace(u[to - 1]) { to -= 1 }
        if from >= to { return unchanged }

        let marker: [UInt16] = [61, 61]
        if from >= 2, to + 2 <= u.count, Array(u[(from - 2)..<from]) == marker, Array(u[to..<(to + 2)]) == marker {
            let next = text(0..<(from - 2)) + text(from..<to) + text((to + 2)..<u.count)
            return ABookSelectionEdit(body: next, location: from - 2, length: to - from, changed: true)
        }
        let selected = text(from..<to)
        let selectedUnits = Array(selected.utf16)
        if selectedUnits.count >= 5, Array(selectedUnits.prefix(2)) == marker, Array(selectedUnits.suffix(2)) == marker {
            let inner = String(decoding: selectedUnits[2..<(selectedUnits.count - 2)], as: UTF16.self)
            return ABookSelectionEdit(body: text(0..<from) + inner + text(to..<u.count), location: from, length: inner.utf16.count, changed: true)
        }
        let wrapped = selected
            .replacingOccurrences(of: "==", with: "")
            .components(separatedBy: "\n")
            .map { line -> String in
                let core = line.trimmingCharacters(in: .whitespacesAndNewlines)
                if core.isEmpty { return line }
                let lead = String(line.prefix(while: { $0.isWhitespace }))
                return lead + "==" + core + "=="
            }
            .joined(separator: "\n")
        return ABookSelectionEdit(body: text(0..<from) + wrapped + text(to..<u.count), location: from, length: wrapped.utf16.count, changed: true)
    }

    static func quoteMarkdown(_ text: String, name: String? = nil, page: Int? = nil) -> String {
        let normalized = text.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        let marked = normalized.replacingOccurrences(of: "\\n{2,}", with: "\u{1}", options: .regularExpression)
        let paragraphs = marked.components(separatedBy: "\u{1}")
            .map { paragraph -> String in
                paragraph
                    .replacingOccurrences(of: "\\s*\\n\\s*", with: " ", options: .regularExpression)
                    .replacingOccurrences(of: "[ \\t]+", with: " ", options: .regularExpression)
                    .trimmingCharacters(in: .whitespacesAndNewlines)
            }
            .filter { !$0.isEmpty }
        if paragraphs.isEmpty { return "" }
        var lines: [String] = []
        for (index, paragraph) in paragraphs.enumerated() {
            if index > 0 { lines.append(">") }
            lines.append("> " + paragraph)
        }
        let cleanName = (name ?? "")
            .replacingOccurrences(of: "[*_`\\[\\]]", with: "", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let pageOK = (page ?? 0) > 0
        if !cleanName.isEmpty || pageOK {
            var parts: [String] = []
            if !cleanName.isEmpty { parts.append(cleanName) }
            if pageOK, let page = page { parts.append("p. " + String(page)) }
            lines.append(">")
            lines.append("> — *" + parts.joined(separator: ", ") + "*")
        }
        return lines.joined(separator: "\n")
    }

    static func appendQuote(_ body: String, _ quote: String) -> String {
        if quote.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return body }
        var head = body
        while let last = head.last, last.isWhitespace { head.removeLast() }
        return [head, quote].filter { !$0.isEmpty }.joined(separator: "\n\n") + "\n"
    }

    private static func isFence(_ line: String) -> Bool {
        let t = line.drop(while: { $0.isWhitespace })
        return t.hasPrefix("```") || t.hasPrefix("~~~")
    }

    private static func isQuoteLine(_ line: String) -> Bool {
        line.drop(while: { $0.isWhitespace }).hasPrefix(">")
    }

    private static func stripQuoteMarker(_ line: String) -> String {
        var s = line.drop(while: { $0.isWhitespace })
        if s.hasPrefix(">") {
            s = s.dropFirst()
            if let first = s.first, first.isWhitespace { s = s.dropFirst() }
        }
        return String(s)
    }

    /// Finds ==highlight== spans in one line with a linear scan.
    static func findHighlights(_ line: String) -> [String] {
        let c = Array(line)
        var found: [String] = []
        var i = 0
        while i + 2 < c.count {
            if c[i] == "=" && c[i + 1] == "=" {
                let first = c[i + 2]
                if first != "=" && !first.isWhitespace {
                    var close = -1
                    var j = i + 3
                    while j + 1 < c.count {
                        if c[j] == "=" && c[j + 1] == "=" { close = j; break }
                        j += 1
                    }
                    if close < 0 { break }
                    let text = String(c[(i + 2)..<close]).trimmingCharacters(in: .whitespacesAndNewlines)
                    if !text.isEmpty { found.append(text) }
                    i = close + 2
                    continue
                }
            }
            i += 1
        }
        return found
    }

    static func extractAnnotations(_ body: String) -> ABookAnnotations {
        var highlights: [String] = []
        var quotes: [ABookQuote] = []
        var block: [String] = []
        func flush() {
            guard !block.isEmpty else { return }
            var clean = block.map { stripQuoteMarker($0) }
            var attribution = ""
            if let last = clean.last, last.hasPrefix("—") {
                let rest = last.dropFirst()
                if let first = rest.first, first.isWhitespace, rest.contains(where: { !$0.isWhitespace }) {
                    var value = String(rest.drop(while: { $0.isWhitespace }))
                    if value.count >= 2, value.hasPrefix("*"), value.hasSuffix("*") { value = String(value.dropFirst().dropLast()) }
                    attribution = value.trimmingCharacters(in: .whitespacesAndNewlines)
                    clean.removeLast()
                }
            }
            let text = clean.filter { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
                .joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines)
            if !text.isEmpty { quotes.append(ABookQuote(text: text, attribution: attribution)) }
            block = []
        }
        var inFence = false
        let lines = body.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n").components(separatedBy: "\n")
        for line in lines {
            if isFence(line) { inFence.toggle(); flush(); continue }
            if inFence { continue }
            if isQuoteLine(line) { block.append(line.trimmingCharacters(in: .whitespacesAndNewlines)); continue }
            flush()
            highlights.append(contentsOf: findHighlights(line))
        }
        flush()
        return ABookAnnotations(highlights: highlights, quotes: quotes)
    }

    static func countAnnotations(_ body: String) -> Int {
        let found = extractAnnotations(body)
        return found.highlights.count + found.quotes.count
    }

    static func buildAnnotationsMarkdown(title: String, notebook: String, body: String) -> String {
        let found = extractAnnotations(body)
        let cleanTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        var lines: [String] = ["# Annotations — " + (cleanTitle.isEmpty ? "Untitled note" : cleanTitle), "",
                               "Notebook: " + (notebook.isEmpty ? "Inbox" : notebook), ""]
        lines.append("## Highlights")
        lines.append("")
        if found.highlights.isEmpty { lines.append("_No highlights yet._") } else { for item in found.highlights { lines.append("- " + item) } }
        lines.append("")
        lines.append("## Quotes")
        lines.append("")
        if found.quotes.isEmpty {
            lines.append("_No quotes yet._")
            lines.append("")
        } else {
            for quote in found.quotes {
                lines.append("> " + quote.text)
                if !quote.attribution.isEmpty { lines.append(">"); lines.append("> — *" + quote.attribution + "*") }
                lines.append("")
            }
        }
        var text = lines.joined(separator: "\n")
        while text.contains("\n\n\n") { text = text.replacingOccurrences(of: "\n\n\n", with: "\n\n") }
        while let last = text.last, last.isWhitespace { text.removeLast() }
        return text + "\n"
    }

    // MARK: Markdown-lite parser (renders to SwiftUI text; never HTML or web views)

    private static func isSafeHref(_ href: String) -> Bool {
        let lower = href.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return lower.hasPrefix("http://") || lower.hasPrefix("https://") || lower.hasPrefix("mailto:")
    }

    private static func isASCIIAlnum(_ c: Character) -> Bool {
        c.isASCII && (c.isLetter || c.isNumber)
    }

    private static func find(_ needle: [Character], in hay: [Character], from start: Int) -> Int? {
        guard !needle.isEmpty, start >= 0, hay.count >= needle.count else { return nil }
        var i = start
        while i + needle.count <= hay.count {
            var matched = true
            for k in 0..<needle.count where hay[i + k] != needle[k] { matched = false; break }
            if matched { return i }
            i += 1
        }
        return nil
    }

    static func parseInline(_ source: String, depth: Int = 0) -> [ABookInline] {
        if source.count > maxInlineLine || depth > maxInlineDepth { return source.isEmpty ? [] : [.plain(source)] }
        let c = Array(source)
        var out: [ABookInline] = []
        var text = ""
        func push() { if !text.isEmpty { out.append(.plain(text)); text = "" } }
        var i = 0
        while i < c.count {
            let ch = c[i]
            if ch == "`" {
                if let close = find(["`"], in: c, from: i + 1), close > i + 1 {
                    push(); out.append(.code(String(c[(i + 1)..<close]))); i = close + 1; continue
                }
            }
            if ch == "=", i + 1 < c.count, c[i + 1] == "=" {
                if let close = find(["=", "="], in: c, from: i + 2), close > i + 2 {
                    push(); out.append(.mark(parseInline(String(c[(i + 2)..<close]), depth: depth + 1))); i = close + 2; continue
                }
            }
            if ch == "*", i + 1 < c.count, c[i + 1] == "*" {
                if let close = find(["*", "*"], in: c, from: i + 2), close > i + 2 {
                    push(); out.append(.strong(parseInline(String(c[(i + 2)..<close]), depth: depth + 1))); i = close + 2; continue
                }
            }
            if (ch == "*" || ch == "_"), i + 1 < c.count, c[i + 1] != ch, c[i + 1] != " " {
                let previous: Character = i > 0 ? c[i - 1] : " "
                let boundaryOK = ch == "*" || !isASCIIAlnum(previous)
                if boundaryOK, let close = find([ch], in: c, from: i + 1), close > i + 1, c[close - 1] != " " {
                    push(); out.append(.emph(parseInline(String(c[(i + 1)..<close]), depth: depth + 1))); i = close + 1; continue
                }
            }
            if ch == "[" {
                if let closeText = find(["]", "("], in: c, from: i + 1), let closeURL = find([")"], in: c, from: closeText + 2), closeURL > closeText {
                    let href = String(c[(closeText + 2)..<closeURL]).trimmingCharacters(in: .whitespacesAndNewlines)
                    if isSafeHref(href) {
                        push(); out.append(.link(href, parseInline(String(c[(i + 1)..<closeText]), depth: depth + 1))); i = closeURL + 1; continue
                    }
                }
            }
            text.append(ch)
            i += 1
        }
        push()
        return out
    }

    private static func isRule(_ line: String) -> Bool {
        let leading = line.prefix(while: { $0.isWhitespace }).count
        if leading > 3 { return false }
        let t = line.trimmingCharacters(in: .whitespacesAndNewlines)
        guard t.count >= 3, let marker = t.first, marker == "-" || marker == "*" || marker == "_" else { return false }
        var count = 0
        for ch in t {
            if ch == marker { count += 1 } else if !ch.isWhitespace { return false }
        }
        return count >= 3
    }

    private static func headingParts(_ line: String) -> (Int, String)? {
        let hashes = line.prefix(while: { $0 == "#" }).count
        guard hashes >= 1, hashes <= 6 else { return nil }
        let rest = line.dropFirst(hashes)
        guard let first = rest.first, first.isWhitespace else { return nil }
        return (hashes, String(rest).trimmingCharacters(in: .whitespacesAndNewlines))
    }

    private static func bulletContent(_ line: String) -> String? {
        let t = line.drop(while: { $0.isWhitespace })
        guard let marker = t.first, marker == "-" || marker == "*" || marker == "+" else { return nil }
        let rest = t.dropFirst()
        guard let first = rest.first, first.isWhitespace else { return nil }
        return String(rest.drop(while: { $0.isWhitespace }))
    }

    private static func numberedContent(_ line: String) -> String? {
        let t = line.drop(while: { $0.isWhitespace })
        let digits = t.prefix(while: { $0.isASCII && $0.isNumber })
        guard digits.count >= 1, digits.count <= 9 else { return nil }
        let rest = t.dropFirst(digits.count)
        guard let punct = rest.first, punct == "." || punct == ")" else { return nil }
        let after = rest.dropFirst()
        guard let first = after.first, first.isWhitespace else { return nil }
        return String(after.drop(while: { $0.isWhitespace }))
    }

    private static func taskParts(_ content: String) -> (Bool, String)? {
        let c = Array(content)
        guard c.count >= 4, c[0] == "[", c[1] == " " || c[1] == "x" || c[1] == "X", c[2] == "]", c[3].isWhitespace else { return nil }
        let rest = String(c[4...]).drop(while: { $0.isWhitespace })
        return (c[1] != " ", String(rest))
    }

    static func parseBlocks(_ body: String, depth: Int = 0) -> [ABookBlock] {
        let lines = body.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n").components(separatedBy: "\n")
        var blocks: [ABookBlock] = []
        var paragraph: [String] = []
        func flushParagraph() {
            if !paragraph.isEmpty { blocks.append(.paragraph(parseInline(paragraph.joined(separator: " ")))); paragraph = [] }
        }
        var index = 0
        while index < lines.count {
            let line = lines[index]
            if isFence(line) {
                flushParagraph()
                var code: [String] = []
                index += 1
                while index < lines.count && !isFence(lines[index]) { code.append(lines[index]); index += 1 }
                blocks.append(.codeBlock(code.joined(separator: "\n")))
                index += 1
                continue
            }
            if line.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { flushParagraph(); index += 1; continue }
            if let heading = headingParts(line) {
                flushParagraph()
                blocks.append(.heading(heading.0, parseInline(heading.1)))
                index += 1
                continue
            }
            if isRule(line) { flushParagraph(); blocks.append(.rule); index += 1; continue }
            if isQuoteLine(line) {
                flushParagraph()
                var quoted: [String] = []
                while index < lines.count && isQuoteLine(lines[index]) { quoted.append(stripQuoteMarker(lines[index])); index += 1 }
                if depth >= maxBlockDepth {
                    blocks.append(.quote([.paragraph(parseInline(quoted.joined(separator: " ")))]))
                } else {
                    blocks.append(.quote(parseBlocks(quoted.joined(separator: "\n"), depth: depth + 1)))
                }
                continue
            }
            let ordered = numberedContent(line) != nil
            if ordered || bulletContent(line) != nil {
                flushParagraph()
                var items: [ABookListItem] = []
                while index < lines.count {
                    guard var content = ordered ? numberedContent(lines[index]) : bulletContent(lines[index]) else { break }
                    var checked: Bool?
                    if !ordered, let task = taskParts(content) { checked = task.0; content = task.1 }
                    items.append(ABookListItem(content: parseInline(content), checked: checked))
                    index += 1
                }
                blocks.append(.list(ordered: ordered, items: items))
                continue
            }
            paragraph.append(line.trimmingCharacters(in: .whitespacesAndNewlines))
            index += 1
        }
        flushParagraph()
        return blocks
    }

    static func inlineToText(_ nodes: [ABookInline]) -> String {
        nodes.map { node -> String in
            switch node {
            case .plain(let text), .code(let text): return text
            case .strong(let children), .emph(let children), .mark(let children): return inlineToText(children)
            case .link(_, let children): return inlineToText(children)
            }
        }.joined()
    }

    static func blocksToPlainText(_ blocks: [ABookBlock]) -> String {
        var parts: [String] = []
        for block in blocks {
            switch block {
            case .heading(_, let content), .paragraph(let content): parts.append(inlineToText(content))
            case .list(_, let items): for item in items { parts.append(inlineToText(item.content)) }
            case .quote(let inner): parts.append(blocksToPlainText(inner))
            case .codeBlock, .rule: break
            }
        }
        return parts.filter { !$0.isEmpty }.joined(separator: "\n\n")
    }

    /// Splits text into short sentence-sized pieces; some speech engines cut off long utterances.
    static func splitForSpeech(_ text: String, maxLength: Int = 200) -> [String] {
        let normalized = text.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
        if normalized.isEmpty { return [] }
        let terminators: Set<Character> = [".", "!", "?", "…", "。", "！", "？"]
        var sentences: [String] = []
        var current = ""
        var sawTerminator = false
        for ch in normalized {
            if terminators.contains(ch) {
                current.append(ch)
                sawTerminator = true
            } else {
                if sawTerminator { sentences.append(current); current = ""; sawTerminator = false }
                current.append(ch)
            }
        }
        if !current.isEmpty { sentences.append(current) }
        var chunks: [String] = []
        for raw in sentences {
            var sentence = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if sentence.isEmpty || sentence.allSatisfy({ terminators.contains($0) }) { continue }
            while sentence.count > maxLength {
                let chars = Array(sentence)
                let upper = min(maxLength, chars.count - 1)
                var cut = -1
                var k = upper
                while k >= 0 { if chars[k] == " " { cut = k; break }; k -= 1 }
                if cut < maxLength / 2 { cut = maxLength }
                chunks.append(String(chars[0..<cut]).trimmingCharacters(in: .whitespacesAndNewlines))
                sentence = String(chars[cut...]).trimmingCharacters(in: .whitespacesAndNewlines)
            }
            if !sentence.isEmpty { chunks.append(sentence) }
        }
        return chunks
    }
}

// MARK: - On-device speech (never a cloud voice)

final class ABookSpeaker: NSObject, ObservableObject, AVSpeechSynthesizerDelegate {
    @Published var speaking = false
    @Published var message = ""
    private let synthesizer = AVSpeechSynthesizer()
    private var lastUtterance: AVSpeechUtterance?

    override init() {
        super.init()
        synthesizer.delegate = self
    }

    func speak(_ text: String) {
        let chunks = ABookReadingLogic.splitForSpeech(text)
        guard !chunks.isEmpty else { message = "There is no text to read aloud."; return }
        stop()
        message = ""
        do {
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
            try AVAudioSession.sharedInstance().setActive(true)
        } catch {
            // Speech still works with the default session; keep going.
        }
        let voice = AVSpeechSynthesisVoice(language: AVSpeechSynthesisVoice.currentLanguageCode())
        for (index, chunk) in chunks.enumerated() {
            let utterance = AVSpeechUtterance(string: chunk)
            utterance.voice = voice
            if index == chunks.count - 1 { lastUtterance = utterance }
            synthesizer.speak(utterance)
        }
        speaking = true
    }

    func stop() {
        lastUtterance = nil
        if synthesizer.isSpeaking { synthesizer.stopSpeaking(at: .immediate) }
        speaking = false
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        if utterance === lastUtterance {
            DispatchQueue.main.async { [weak self] in self?.speaking = false }
        }
    }
}

// MARK: - SwiftUI helpers

struct ABookRoundedCorners: Shape {
    var radius: CGFloat
    var corners: UIRectCorner
    func path(in rect: CGRect) -> Path {
        Path(UIBezierPath(roundedRect: rect, byRoundingCorners: corners, cornerRadii: CGSize(width: radius, height: radius)).cgPath)
    }
}

struct ABookRibbon: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.midX, y: rect.maxY - rect.height * 0.2))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.maxY))
        path.closeSubpath()
        return path
    }
}

enum ABookPageSide { case single, left, right }

/// Paper page: tinted sheet, edge line and a gutter shadow on the side facing the spine.
struct ABookPageStyle: ViewModifier {
    let palette: ABookReadingPalette
    let side: ABookPageSide

    private var corners: UIRectCorner {
        switch side {
        case .single: return .allCorners
        case .left: return [.topLeft, .bottomLeft]
        case .right: return [.topRight, .bottomRight]
        }
    }

    func body(content: Content) -> some View {
        let shape = ABookRoundedCorners(radius: 12, corners: corners)
        return content
            .background(palette.paper)
            .overlay(alignment: side == .left ? .trailing : .leading) {
                if side != .single {
                    LinearGradient(colors: [Color.black.opacity(0), Color.black.opacity(0.16)],
                                   startPoint: side == .left ? .leading : .trailing,
                                   endPoint: side == .left ? .trailing : .leading)
                        .frame(width: 22)
                        .allowsHitTesting(false)
                }
            }
            .clipShape(shape)
            .overlay(shape.stroke(palette.edge, lineWidth: 1))
    }
}

extension View {
    func abookPage(_ palette: ABookReadingPalette, side: ABookPageSide = .single) -> some View {
        modifier(ABookPageStyle(palette: palette, side: side))
    }
}

// MARK: - Reading bar

struct ABookReadingBarView: View {
    @Binding var prefs: ABookReadingPrefs
    @Binding var mode: ABookReadingMode
    let canHighlight: Bool
    let annotationCount: Int
    let speaking: Bool
    let message: String
    let onHighlight: () -> Void
    let onExport: () -> Void
    let onToggleSpeech: () -> Void
    @Environment(\.colorScheme) private var systemScheme

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Picker("Page mode", selection: $mode) {
                Text("Write").tag(ABookReadingMode.write)
                Text("Read").tag(ABookReadingMode.read)
            }
            .pickerStyle(.segmented)

            HStack(spacing: 10) {
                ForEach(ABookReadingTheme.allCases) { theme in
                    let swatch = theme.palette(systemDark: systemScheme == .dark)
                    Button { prefs.theme = theme } label: {
                        Circle()
                            .fill(swatch.paper)
                            .frame(width: 32, height: 32)
                            .overlay(Circle().stroke(prefs.theme == theme ? Color.envAccent : swatch.edge, lineWidth: prefs.theme == theme ? 3 : 1))
                            .frame(width: 44, height: 44)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(theme.label + " page")
                    .accessibilityAddTraits(prefs.theme == theme ? .isSelected : [])
                }
                Spacer()
            }

            DisclosureGroup("Aa · Text") {
                VStack(alignment: .leading, spacing: 10) {
                    Picker("Typeface", selection: $prefs.font) {
                        ForEach(ABookReadingFont.allCases) { Text($0.label).tag($0) }
                    }
                    .pickerStyle(.menu)
                    Stepper("Text size · " + String(prefs.size), value: $prefs.size, in: ABookReadingPrefs.sizeRange)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Line spacing · " + String(format: "%.2f", prefs.lineHeight)).font(.caption)
                        Slider(value: $prefs.lineHeight, in: ABookReadingPrefs.lineHeightRange, step: 0.05)
                    }
                    Picker("Margins", selection: $prefs.margin) {
                        ForEach(ABookReadingMargin.allCases) { Text($0.label).tag($0) }
                    }
                    .pickerStyle(.segmented)
                }
                .padding(.top, 6)
            }
            .font(.subheadline.weight(.medium))

            LazyVGrid(columns: [GridItem(.adaptive(minimum: 112), spacing: 8)], alignment: .leading, spacing: 8) {
                if mode == .write {
                    Button("Highlight", action: onHighlight).buttonStyle(.bordered).disabled(!canHighlight)
                }
                Button("Export notes" + (annotationCount > 0 ? " (" + String(annotationCount) + ")" : ""), action: onExport)
                    .buttonStyle(.bordered).disabled(annotationCount < 1)
                Button(speaking ? "Stop listening" : "Listen", action: onToggleSpeech).buttonStyle(.bordered)
            }
            if !message.isEmpty {
                Text(message).font(.caption).foregroundStyle(Color.envMuted).accessibilityLabel(message)
            }
        }
    }
}

// MARK: - Editor (UITextView so the selection can be highlighted on iOS 16)

struct ABookNoteTextView: UIViewRepresentable {
    @Binding var text: String
    @Binding var selection: NSRange
    let prefs: ABookReadingPrefs
    let palette: ABookReadingPalette
    let isEditable: Bool

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> UITextView {
        let view = UITextView()
        view.delegate = context.coordinator
        view.backgroundColor = .clear
        view.isScrollEnabled = true
        view.alwaysBounceVertical = true
        view.keyboardDismissMode = .interactive
        view.adjustsFontForContentSizeCategory = false
        view.textContainerInset = UIEdgeInsets(top: 12, left: 4, bottom: 12, right: 4)
        view.accessibilityLabel = "Note content"
        return view
    }

    func updateUIView(_ view: UITextView, context: Context) {
        context.coordinator.parent = self
        view.isEditable = isEditable
        let styleKey = prefs.font.rawValue + "|" + String(prefs.size) + "|" + String(prefs.lineHeight) + "|" + prefs.margin.rawValue + "|" + prefs.theme.rawValue
        let externalChange = view.text != text
        let needsStyle = context.coordinator.styleKey != styleKey || externalChange
        context.coordinator.updating = true
        if externalChange { view.text = text }
        if needsStyle {
            context.coordinator.styleKey = styleKey
            apply(to: view)
        }
        let length = (view.text as NSString).length
        let wanted = NSRange(location: min(selection.location, length), length: min(selection.length, max(0, length - min(selection.location, length))))
        // Selection is pushed into the view only when the text was replaced from outside (a highlight, a restore)
        // or the view is not being edited; while typing, the view is the source of truth.
        if view.selectedRange != wanted && (externalChange || !view.isFirstResponder) {
            view.selectedRange = wanted
        }
        context.coordinator.updating = false
    }

    private func apply(to view: UITextView) {
        let size = CGFloat(prefs.size)
        let base = UIFont.systemFont(ofSize: size)
        let descriptor = base.fontDescriptor.withDesign(prefs.font.uiDesign) ?? base.fontDescriptor
        let font = UIFont(descriptor: descriptor, size: size)
        let style = NSMutableParagraphStyle()
        style.lineSpacing = max(0, size * CGFloat(prefs.lineHeight - 1))
        let ink = UIColor(palette.ink)
        let attributes: [NSAttributedString.Key: Any] = [
            .font: font, .foregroundColor: ink, .paragraphStyle: style, .kern: prefs.font.tracking
        ]
        view.typingAttributes = attributes
        let full = NSRange(location: 0, length: (view.text as NSString).length)
        if full.length > 0 { view.textStorage.setAttributes(attributes, range: full) }
        view.tintColor = UIColor(palette.accent)
        let side = prefs.margin.padding
        view.textContainerInset = UIEdgeInsets(top: 12, left: side, bottom: 12, right: side)
    }

    final class Coordinator: NSObject, UITextViewDelegate {
        var parent: ABookNoteTextView
        var updating = false
        var styleKey = ""
        init(_ parent: ABookNoteTextView) { self.parent = parent }

        func textViewDidChange(_ textView: UITextView) {
            guard !updating else { return }
            parent.text = textView.text ?? ""
        }

        func textViewDidChangeSelection(_ textView: UITextView) {
            guard !updating else { return }
            parent.selection = textView.selectedRange
        }
    }
}

// MARK: - Read view

struct ABookReadingTextView: View {
    let body_: String
    let prefs: ABookReadingPrefs
    let palette: ABookReadingPalette

    init(body: String, prefs: ABookReadingPrefs, palette: ABookReadingPalette) {
        self.body_ = body
        self.prefs = prefs
        self.palette = palette
    }

    var body: some View {
        let limited = body_.count > 400_000 ? String(body_.prefix(400_000)) : body_
        let blocks = ABookReadingLogic.parseBlocks(limited)
        return VStack(alignment: .leading, spacing: 12) {
            if blocks.isEmpty {
                Text("Nothing to read yet. Switch to Write to start this page.")
                    .font(.footnote).foregroundStyle(palette.muted)
            } else {
                ForEach(Array(blocks.enumerated()), id: \.offset) { entry in
                    ABookBlockView(block: entry.element, prefs: prefs, palette: palette)
                }
            }
        }
        .padding(.horizontal, prefs.margin.padding)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Note, reading view")
    }
}

struct ABookBlockView: View {
    let block: ABookBlock
    let prefs: ABookReadingPrefs
    let palette: ABookReadingPalette

    private func font(scale: CGFloat = 1, weight: Font.Weight = .regular) -> Font {
        Font.system(size: CGFloat(prefs.size) * scale, weight: weight, design: prefs.font.design)
    }
    private var extraSpacing: CGFloat { CGFloat(prefs.size) * CGFloat(prefs.lineHeight - 1) }

    private func text(_ nodes: [ABookInline], scale: CGFloat = 1, weight: Font.Weight = .regular, color: Color? = nil) -> some View {
        Text(ABookBlockView.attributed(nodes, palette: palette))
            .font(font(scale: scale, weight: weight))
            .foregroundColor(color ?? palette.ink)
            .tracking(prefs.font.tracking)
            .lineSpacing(extraSpacing)
            .fixedSize(horizontal: false, vertical: true)
    }

    var body: some View {
        switch block {
        case .heading(let level, let content):
            text(content, scale: level <= 2 ? 1.5 : (level == 3 ? 1.28 : 1.1), weight: .semibold)
        case .paragraph(let content):
            text(content)
        case .rule:
            Divider().background(palette.edge)
        case .codeBlock(let code):
            Text(code)
                .font(.system(size: CGFloat(prefs.size) * 0.88, design: .monospaced))
                .foregroundColor(palette.ink)
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(palette.edge.opacity(0.35), in: RoundedRectangle(cornerRadius: 8))
        case .quote(let inner):
            HStack(alignment: .top, spacing: 10) {
                Rectangle().fill(palette.accent).frame(width: 3)
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(Array(inner.enumerated()), id: \.offset) { entry in
                        ABookBlockView(block: entry.element, prefs: prefs, palette: palette).italic()
                    }
                }
            }
        case .list(let ordered, let items):
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(items.enumerated()), id: \.offset) { entry in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(marker(index: entry.offset, ordered: ordered, checked: entry.element.checked))
                            .font(font()).foregroundColor(palette.ink)
                            .accessibilityHidden(true)
                        text(entry.element.content)
                            .accessibilityLabel((entry.element.checked == nil ? "" : (entry.element.checked == true ? "Done: " : "To do: ")) + ABookReadingLogic.inlineToText(entry.element.content))
                    }
                }
            }
        }
    }

    private func marker(index: Int, ordered: Bool, checked: Bool?) -> String {
        if let checked = checked { return checked ? "☑" : "☐" }
        return ordered ? String(index + 1) + "." : "•"
    }

    static func attributed(_ nodes: [ABookInline], palette: ABookReadingPalette) -> AttributedString {
        var out = AttributedString()
        for node in nodes {
            switch node {
            case .plain(let value):
                out.append(AttributedString(value))
            case .strong(let children):
                var part = attributed(children, palette: palette)
                addIntent(&part, .stronglyEmphasized)
                out.append(part)
            case .emph(let children):
                var part = attributed(children, palette: palette)
                addIntent(&part, .emphasized)
                out.append(part)
            case .mark(let children):
                var part = attributed(children, palette: palette)
                part.backgroundColor = palette.mark
                out.append(part)
            case .code(let value):
                var part = AttributedString(value)
                part.inlinePresentationIntent = .code
                part.backgroundColor = palette.edge.opacity(0.35)
                out.append(part)
            case .link(let href, let children):
                var part = attributed(children, palette: palette)
                if let url = URL(string: href) { part.link = url }
                part.foregroundColor = palette.accent
                out.append(part)
            }
        }
        return out
    }

    private static func addIntent(_ text: inout AttributedString, _ intent: InlinePresentationIntent) {
        for run in text.runs {
            var combined = run.inlinePresentationIntent ?? []
            combined.insert(intent)
            text[run.range].inlinePresentationIntent = combined
        }
    }
}

// MARK: - PDF book reader (PDFKit, local only)

final class ABookPDFReaderController: ObservableObject {
    weak var pdfView: PDFView?
    @Published var pageLabel = ""

    func next() { pdfView?.goToNextPage(nil) }
    func previous() { pdfView?.goToPreviousPage(nil) }

    func selectedText() -> String? {
        let value = pdfView?.currentSelection?.string?.trimmingCharacters(in: .whitespacesAndNewlines)
        return (value ?? "").isEmpty ? nil : value
    }

    private func visible() -> [PDFPage] {
        guard let view = pdfView, let document = view.document else { return [] }
        return view.visiblePages.sorted { document.index(for: $0) < document.index(for: $1) }
    }

    func firstVisiblePageNumber() -> Int {
        guard let document = pdfView?.document, let page = visible().first else { return 1 }
        return document.index(for: page) + 1
    }

    func visibleText() -> String {
        visible().compactMap { $0.string }.joined(separator: "\n\n").trimmingCharacters(in: .whitespacesAndNewlines)
    }

    func refreshLabel() {
        guard let document = pdfView?.document else { pageLabel = ""; return }
        let pages = visible().map { document.index(for: $0) + 1 }
        guard let first = pages.first else { pageLabel = ""; return }
        let last = pages.last ?? first
        pageLabel = first == last ? "Page " + String(first) + " of " + String(document.pageCount)
                                  : "Pages " + String(first) + "–" + String(last) + " of " + String(document.pageCount)
    }
}

struct ABookPDFKitView: UIViewRepresentable {
    let url: URL
    let pageKey: String
    let twoUp: Bool
    let background: UIColor
    let controller: ABookPDFReaderController

    func makeCoordinator() -> Coordinator { Coordinator(controller: controller, pageKey: pageKey) }

    func makeUIView(context: Context) -> PDFView {
        let view = PDFView()
        view.autoScales = true
        view.pageShadowsEnabled = true
        view.backgroundColor = background
        view.document = PDFDocument(url: url)
        configure(view)
        context.coordinator.twoUp = twoUp
        context.coordinator.attach(to: view)
        controller.pdfView = view
        DispatchQueue.main.async {
            if let document = view.document, document.pageCount > 0 {
                let wanted = ABookReadingLogic.clampPage(ABookReadingStore.pdfPage(key: pageKey), pageCount: document.pageCount)
                if let page = document.page(at: wanted - 1) { view.go(to: page) }
            }
            controller.refreshLabel()
        }
        return view
    }

    func updateUIView(_ view: PDFView, context: Context) {
        view.backgroundColor = background
        if context.coordinator.twoUp != twoUp {
            context.coordinator.twoUp = twoUp
            let current = view.currentPage
            configure(view)
            if let current = current { view.go(to: current) }
            controller.refreshLabel()
        }
    }

    static func dismantleUIView(_ uiView: PDFView, coordinator: Coordinator) {
        coordinator.detach()
    }

    private func configure(_ view: PDFView) {
        view.displayDirection = .horizontal
        if twoUp {
            view.usePageViewController(false, withViewOptions: nil)
            view.displayMode = .twoUp
            view.displaysAsBook = true
        } else {
            view.displayMode = .singlePage
            view.displaysAsBook = false
            view.usePageViewController(true, withViewOptions: nil)
        }
        view.autoScales = true
    }

    final class Coordinator: NSObject {
        let controller: ABookPDFReaderController
        let pageKey: String
        var twoUp = true
        private weak var view: PDFView?
        init(controller: ABookPDFReaderController, pageKey: String) {
            self.controller = controller
            self.pageKey = pageKey
        }
        func attach(to view: PDFView) {
            self.view = view
            NotificationCenter.default.addObserver(self, selector: #selector(pageChanged), name: .PDFViewPageChanged, object: view)
        }
        func detach() {
            NotificationCenter.default.removeObserver(self)
        }
        @objc private func pageChanged() {
            guard let view = view, let document = view.document, let page = view.currentPage else { return }
            let number = document.index(for: page) + 1
            ABookReadingStore.savePdfPage(key: pageKey, page: number)
            DispatchQueue.main.async { [weak self] in self?.controller.refreshLabel() }
        }
    }
}

struct ABookPDFBookReaderView: View {
    let url: URL
    let name: String
    let pageKey: String
    let theme: ABookReadingTheme
    let onQuote: (String, Int) -> Void
    let onClose: () -> Void

    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.colorScheme) private var systemScheme
    @StateObject private var controller = ABookPDFReaderController()
    @StateObject private var speaker = ABookSpeaker()
    @State private var spread = true
    @State private var message = ""

    private var palette: ABookReadingPalette { ABookReadingTheme.paper.palette(systemDark: systemScheme == .dark) }
    private var twoUp: Bool { sizeClass == .regular && spread }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Button { speaker.stop(); onClose() } label: { Label("Close", systemImage: "xmark.circle.fill") }
                    .buttonStyle(.bordered)
                VStack(alignment: .leading, spacing: 2) {
                    Text(name).font(.subheadline.weight(.semibold)).lineLimit(1).foregroundStyle(palette.ink)
                    Text(controller.pageLabel.isEmpty ? "Opening PDF locally…" : controller.pageLabel)
                        .font(.caption2).foregroundStyle(palette.muted)
                }
                Spacer()
            }
            .padding(12)

            ABookPDFKitView(url: url, pageKey: pageKey, twoUp: twoUp, background: backgroundColor, controller: controller)
                .modifier(ABookPDFThemeEffect(theme: theme))
                .accessibilityLabel("PDF pages")

            VStack(alignment: .leading, spacing: 8) {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 110), spacing: 8)], alignment: .leading, spacing: 8) {
                    Button("Previous") { controller.previous() }.buttonStyle(.bordered)
                    Button("Next") { controller.next() }.buttonStyle(.bordered)
                    if sizeClass == .regular {
                        Button(spread ? "One page" : "Two pages") { spread.toggle() }.buttonStyle(.bordered)
                    }
                    Button("Quote selection") { quoteSelection() }.buttonStyle(.bordered)
                    Button("Quote page") { quotePage() }.buttonStyle(.bordered)
                    Button(speaker.speaking ? "Stop listening" : "Listen") { toggleListening() }.buttonStyle(.bordered)
                }
                Text(message.isEmpty ? "Swipe to turn pages. Touch and hold text to select it. Pages are drawn on this device." : message)
                    .font(.caption2).foregroundStyle(palette.muted)
            }
            .padding(12)
        }
        .background(palette.paper.ignoresSafeArea())
        .onDisappear { speaker.stop() }
    }

    private var backgroundColor: UIColor {
        theme == .night ? UIColor(white: 0.88, alpha: 1) : UIColor(white: 0.93, alpha: 1)
    }

    private func quoteSelection() {
        guard let text = controller.selectedText() else {
            message = "Touch and hold text on the page to select it first, or use Quote page."
            return
        }
        onQuote(text, controller.firstVisiblePageNumber())
        message = "Quote added to your note."
    }

    private func quotePage() {
        let text = controller.visibleText()
        guard !text.isEmpty else {
            message = "No selectable text on this page. Use OCR in the PDF tools for scanned pages."
            return
        }
        onQuote(text, controller.firstVisiblePageNumber())
        message = "Page text added to your note as a quote."
    }

    private func toggleListening() {
        if speaker.speaking { speaker.stop(); return }
        let text = controller.visibleText()
        guard !text.isEmpty else { message = "No selectable text on this page to read aloud."; return }
        speaker.speak(text)
        if !speaker.message.isEmpty { message = speaker.message }
    }
}

/// Applies the chosen page colour to rendered PDF pages (night inverts, sepia tints).
struct ABookPDFThemeEffect: ViewModifier {
    let theme: ABookReadingTheme
    @ViewBuilder func body(content: Content) -> some View {
        switch theme {
        case .night: content.colorInvert()
        case .sepia: content.colorMultiply(Color.abookHex(0xF1E4C8))
        case .paper, .white: content
        }
    }
}
