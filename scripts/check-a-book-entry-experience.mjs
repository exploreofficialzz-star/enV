import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(path, "utf8");
const web = read("src/components/engines/a-book-engine.tsx");
const webCover = read("src/components/engines/a-book-cover.tsx");
const webRail = read("src/components/engines/a-book-rail.tsx");
const webCss = read("src/components/engines/a-book-book.css");
const android = read("apps/android/app/src/main/java/com/chastech/env/NativeABook.kt");
const androidBook = read("apps/android/app/src/main/java/com/chastech/env/NativeABookBook.kt");
const ios = read("apps/ios/enV/ToolViews.swift");
const iosBook = read("apps/ios/enV/NativeABookReading.swift");

// The entry is a closed book on every platform, with an Open action, a New page action and a way back.
assert.match(web, /aria-label="A book start page"/, "Web A book must open a dedicated entry page");
assert.match(web, /data-local-only="true"/);
assert.match(web, /<ABookCover/);
assert.match(web, /returnToEntry\(\)/, "Web workspace must provide a route back to the entry page");
assert.match(webCover, />Open</);
assert.match(webCover, />New page</);
assert.match(webRail, /label="Back to Notes"/);

assert.match(android, /var showWelcome by rememberSaveable\{mutableStateOf\(true\)\}/, "Android must start at the native entry page");
assert.match(android, /ABookClosedCover\(/);
assert.match(androidBook, /Text\("Open"\)/);
assert.match(androidBook, /Text\("New page"\)/);
assert.match(android, /showWelcome=true/, "Android workspace must return to the entry page");

assert.match(ios, /@State private var showWelcome = true/, "iOS must start at the native entry page");
assert.match(ios, /private var workspaceView: some View/, "iOS editor must be isolated from the welcome view for stable SwiftUI type checking");
assert.match(ios, /private func safeFilename\(_ value: String\) -> String/);
assert.match(ios, /accessibilityLabel\("A book start page"\)/);
assert.match(ios, /ABookClosedCoverView\(/);
assert.match(ios, /await autosave\(\)\s+if errorText\.isEmpty \{ showWelcome = true \}/, "iOS must not leave the editor when the local draft save fails");

// The book is the interface: cover board with tools, two facing pages on wide screens, one page on compact ones.
assert.match(web, /<ABookRail/);
assert.match(web, /abook-page-nav/);
assert.match(web, /abook-editor-paper/);
assert.match(webCss, /@media \(min-width: 768px\)/, "Web book must show two pages from tablet width");
assert.match(webCss, /@media \(max-width: 767px\)/, "Web book must adapt to phone width");
assert.match(androidBook, /ABookBoard\(/);
assert.match(android + androidBook, /screenWidthDp\s*>=\s*600/, "Android book must show two pages on wide screens");
assert.match(ios, /horizontalSizeClass == \.regular/, "iOS book must show two pages at regular width");
assert.match(ios, /ABookRailView\(/);
assert.match(iosBook, /struct ABookBoardStyle/);

// No explanatory copy on the book itself: the tool description already covers it.
const copy = [
  ["web", web + webCover + webRail],
  ["android", android.slice(android.indexOf("if(showWelcome)"), android.indexOf("}else{")) + androidBook],
  ["ios", ios.slice(ios.indexOf("private struct NativeABookView")) + iosBook],
];
const banned = [
  /enV workspace/i,
  /private\s*·\s*local only/i,
  /no cloud sync/i,
  /not uploaded/i,
  /stay on this device/i,
  /give every good idea/i,
  /one calm space/i,
  /your local library/i,
];
for (const [platform, source] of copy) {
  for (const pattern of banned) {
    assert.doesNotMatch(source, pattern, `${platform} A book must not carry explanatory copy matching ${pattern}`);
  }
}

console.log("A book entry experience PASS: Web, Android and iOS open on a closed book, turn into facing pages on wide screens, and carry no explanatory copy.");
