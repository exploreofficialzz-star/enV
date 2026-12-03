import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import test from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (path) => readFile(resolve(root, path), "utf8");
const [
  web, android, ios, androidWallet, iosWallet, server, identityRoute,
  publicFeed, publicIndex, publicDetail, toolRoute, footer, seoGenerator, seoMetadata,
  toolShell, androidDetail, avatarComponent, avatarRoute, accountRoute, styles, header,
] = await Promise.all([
  read("src/components/tools/tool-community-panel.tsx"),
  read("apps/android/app/src/main/java/com/chastech/env/NativeToolCommunityPanel.kt"),
  read("apps/ios/enV/ToolViews.swift"),
  read("apps/android/app/src/main/java/com/chastech/env/billing/OfflineWalletNativeApi.kt"),
  read("apps/ios/enV/OfflineWalletNativeAPI.swift"),
  read("src/lib/community/community.server.ts"),
  read("server/routes/api/community/identity.get.ts"),
  read("src/lib/community/public-feed.functions.ts"),
  read("src/routes/community/index.tsx"),
  read("src/routes/community/tools/$category/$slug.tsx"),
  read("src/routes/tools/$category/$slug.tsx"),
  read("src/components/layout/footer.tsx"),
  read("scripts/generate-seo-artifacts.mjs"),
  read("src/lib/seo-metadata.ts"),
  read("src/components/tools/tool-shell.tsx"),
  read("apps/android/app/src/main/java/com/chastech/env/MainActivity.kt"),
  read("src/components/community/comment-author-avatar.tsx"),
  read("server/routes/api/community/avatar.get.ts"),
  read("src/routes/account.tsx"),
  read("src/styles.css"),
  read("src/components/layout/header.tsx"),
]);

function assertOrdered(source, like, comments, dislike, platform) {
  const positions = [source.indexOf(like), source.indexOf(comments), source.indexOf(dislike)];
  assert.ok(positions.every((position) => position >= 0), platform + " exposes Like, Comments and Dislike controls");
  assert.ok(positions[0] < positions[1] && positions[1] < positions[2], platform + " keeps Dislike in the third action position");
}

test("Web, Android and iOS use the compact Like / Comments / Dislike action order", () => {
  assertOrdered(web, 'aria-label={"Like, " + likes}', 'aria-label={"Open " + commentCount + " comments"}', 'aria-label={"Dislike, " + dislikes}', "Web");
  assertOrdered(android, 'onClick = { sendReaction("like") }', "showComments = true", 'onClick = { sendReaction("dislike") }', "Android");
  assertOrdered(ios, 'await react("like")', "showingComments = true", 'await react("dislike")', "iOS");
});

test("views are visible once in the compact engagement row without a duplicate stats strip", () => {
  assert.doesNotMatch(web, /aria-label=\{compactCount\(likes \+ dislikes\) \+ " reactions"\}/);
  assert.doesNotMatch(android, /Text\("💬.*👁/);
  assert.match(web, /grid grid-cols-4 gap-2/);
  assert.match(web, /aria-label=\{compactCount\(views\) \+ " views"\}/);
  assert.equal((web.match(/<Eye\b/g) ?? []).length, 1, "Web renders one visible eye metric");
  assert.match(android, /👁 .*current\?\.views \?: 0/);
  assert.equal((android.match(/👁 .*current\?\.views \?: 0/g) ?? []).length, 1, "Android renders one view metric");
  const iosPanel = ios.split("struct ToolCommunityPanel: View")[1]?.split("struct ToolDestinationView: View")[0] ?? "";
  assert.match(iosPanel, /Label\(compactCount\(feed\?\.counts\.views \?\? 0\), systemImage: "eye"\)/);
  assert.equal((iosPanel.match(/systemImage: "eye"/g) ?? []).length, 1, "iOS renders one visible eye metric");
});
test("engagement controls are combined with each platform's tool-interface card", () => {
  const webCardStart = toolShell.indexOf('<section\n        ref={toolInterfaceRef}');
  const webCardEnd = toolShell.indexOf('\n      </section>', webCardStart);
  const webPanelAt = toolShell.indexOf('<ToolCommunityPanel');
  assert.ok(webCardStart >= 0 && webPanelAt > webCardStart && webPanelAt < webCardEnd,
    "Web engagement panel is inside the tool-interface card");
  assert.match(web, /className="mt-5 border-t border-border pt-4"/);
  assert.equal((toolShell.match(/<ToolCommunityPanel/g) ?? []).length, 1,
    "Web renders one engagement panel per tool detail page");

  assert.match(androidDetail,
    /NativeRewardedToolAccessGate\(tool, onOpenWallet\) \{\s*NativeToolInterfaceContent\(\s*tool,\s*backend,\s*supported,\s*onRelatedTool,\s*\)\s*\}\s*if \(!isFullscreen\) NativeToolCommunityPanel\(tool\.id\)/,
    "Android keeps execution inside the rewarded-access gate and places the single community panel after it inside the same tool card");
  assert.equal((androidDetail.match(/NativeToolCommunityPanel\(tool\.id\)/g) ?? []).length, 1,
    "Android mounts engagement once inside the tool card");
  assert.match(android, /Column\(\s*modifier = Modifier\.fillMaxWidth\(\)\.padding\(top = 12\.dp\)/);
  assert.doesNotMatch(android, /CardDefaults\.cardColors/);

  const iosToolInterface = ios.split("private var toolInterface: some View {")[1]?.split("private func toolHeading")[0] ?? "";
  assert.match(iosToolInterface, /if !isToolFullscreen\s*\{\s*ToolCommunityPanel\(toolID: tool\.id\)/);
  assert.equal((ios.match(/ToolCommunityPanel\(toolID: tool\.id\)/g) ?? []).length, 1,
    "iOS mounts engagement once inside the tool card");
  const iosPanel = ios.split("struct ToolCommunityPanel: View")[1]?.split("struct ToolDestinationView: View")[0] ?? "";
  assert.doesNotMatch(iosPanel, /\.background\(Color\.envCard, in: RoundedRectangle\(cornerRadius: 16\)\)/,
    "iOS engagement does not create a second nested card");
});

test("comments open in overlays with replies and moderation controls", () => {
  assert.match(web, /role="dialog" aria-modal="true"/);
  assert.match(web, /event\.key !== "Tab"/, "Web comments dialog traps keyboard focus");
  assert.match(web, /previousFocus\?\.focus\(\)/, "Web comments dialog restores focus on close");
  assert.match(android, /DialogProperties\(usePlatformDefaultWidth = false\)/);
  assert.match(ios, /\.fullScreenCover\(isPresented: \$showingComments\)\s*\{\s*commentsOverlay\s*\}/);
  for (const source of [web, android, ios]) {
    assert.match(source, /Reply/);
    assert.match(source, /Report/);
  }
  assert.ok(!web.includes("Share feedback and discuss this tool with other users."));
  assert.ok(!android.includes('Text("Community")'));
  assert.ok(!ios.includes('enVCharacterSpacedText("Community")'));
});

test("signed-in commenters can select account name or Anonymous; guests are always Anonymous", () => {
  assert.match(web, /useCurrentUserState/);
  assert.match(web, /accountUser/);
  assert.match(web, /setIdentityMode\(accountUser \? "public" : "anonymous"\)/);
  assert.match(web, /const publicAccountIdentity = Boolean\(accountUser && identityMode === "public"\)/);
  assert.match(web, /identityMode: publicAccountIdentity \? "public" : "anonymous"/);
  assert.doesNotMatch(web, /Choose a display name/);
  assert.match(web, /identityMode: publicAccountIdentity \? "public" : "anonymous"/);
  assert.match(web, /aria-label="Display identity">Anonymous/);

  assert.match(android, /NativeCommunityApi\.identity\(\)/);
  assert.match(android, /accountSignedIn/);
  assert.match(android, /communityBearerToken\(context\)/);
  assert.match(android, /val publicAccountIdentity = accountSignedIn && publicIdentity/);
  assert.match(android, /if \(publicAccountIdentity\) "public" else "anonymous"/);
  assert.match(androidWallet, /fun communityBearerToken\(context: Context\)/);
  assert.match(android, /Display as/);
  assert.doesNotMatch(android, /Text\("Display name"\)/);

  const iosPanel = ios.split("struct ToolCommunityPanel: View")[1]?.split("struct ToolDestinationView: View")[0] ?? "";
  const iosClient = ios.split("private enum NativeCommunityClient")[1]?.split("private enum NativeCommunityIdentity")[0] ?? "";
  assert.match(iosClient, /static func identity\(\)/);
  assert.match(iosClient, /communityBearerToken\(\)/);
  assert.match(iosPanel, /accountSignedIn/);
  assert.match(iosPanel, /if accountSignedIn/);
  assert.match(iosPanel, /let publicAccountIdentity = accountSignedIn && publicIdentity/);
  assert.match(iosPanel, /"identityMode": publicAccountIdentity \? "public" : "anonymous"/);
  assert.doesNotMatch(iosPanel, /Button\("Display name"\)/);
  assert.doesNotMatch(iosPanel, /Choose a public display name/);
  assert.match(iosWallet, /static func communityBearerToken\(\)/);

  assert.match(identityRoute, /getCommunityIdentity/);
  assert.match(server, /async function communityUserId/);
  assert.match(server, /requireOfflineBillingUser/);
  assert.match(server, /select name from "user"/);
  assert.match(server, /const identityMode = userId && body\.identityMode === "public" \? "public" : "anonymous"/);
  assert.match(server, /const displayName = identityMode === "public" && userId \? await accountDisplayName\(userId\) : null/);
  assert.match(server, /actorDigest,userId,identityMode,displayName,body\.body/);
});

test("comment composers disclose public visibility before submission on every product", () => {
  const notice = "Comments are public and may appear in search results. Do not include private information.";
  assert.ok(web.includes(notice));
  assert.ok(android.includes(notice));
  assert.ok(ios.includes(notice));
});

test("public discussion index and per-tool pages expose public comments for search discovery", () => {
  assert.match(publicFeed, /loadPublicCommunityIndex/);
  assert.match(publicFeed, /loadPublicCommunityToolFeed/);
  assert.match(publicIndex, /CollectionPage/);
  assert.match(publicIndex, /Public tool discussions/);
  assert.match(publicIndex, /<AppShell>/);
  assert.match(publicDetail, /<AppShell>/);
  assert.doesNotMatch(publicIndex, /<main/);
  assert.doesNotMatch(publicDetail, /<main/);
  assert.match(publicDetail, /CollectionPage/);
  assert.match(publicDetail, /"@type": "Comment"/);
  // Tool navigation deliberately keeps community requests out of the blocking route loader.
  // The separate indexable discussion URL renders the server-loaded public comments for discovery.
  assert.match(toolRoute, /return \{ communityFeed: null \}/);
  assert.doesNotMatch(toolRoute, /loadPublicCommunityToolFeed/);
  assert.match(toolRoute, /initialCommunityFeed=\{communityFeed\}/);
  assert.match(web, /fetch\("\/api\/community\?toolId=/);
  assert.match(web, /discussionHref/);
  assert.doesNotMatch(footer, /to: "\/community", label: "Public discussions"/, "The Explore footer remains limited to legal links; community discovery is provided by the indexed discussion routes and sitemap.");
  assert.match(seoGenerator, /"\/community"/);
  assert.match(seoGenerator, /Public tool discussions/);
});

test("public comment text is safely escaped before JSON-LD is embedded in HTML", () => {
  assert.match(seoMetadata, /children: structuredDataJson/);
  assert.ok(seoMetadata.includes(String.raw`.replace(/</g, "\\u003c")`));
  assert.ok(seoMetadata.includes(String.raw`.replace(/>/g, "\\u003e")`));
  assert.ok(seoMetadata.includes(String.raw`.replace(/&/g, "\\u0026")`));
  assert.ok(seoMetadata.includes(String.raw`.replace(/\u2028/g, "\\u2028")`));
  assert.ok(seoMetadata.includes(String.raw`.replace(/\u2029/g, "\\u2029")`));
});

test("likes and dislikes update optimistically before the server responds on every platform", () => {
  assert.match(web, /setFeed\(\{ \.\.\.previous, myReaction: nextReaction, counts: \{ \.\.\.previous\.counts, likes, dislikes \} \}\)/);
  assert.match(android, /feed = previous\.copy\(myReaction = nextReaction, likes = nextLikes, dislikes = nextDislikes\)/);
  assert.match(android, /var reactionPending by rememberSaveable/);
  const iosPanel = ios.split("struct ToolCommunityPanel: View")[1]?.split("struct ToolDestinationView: View")[0] ?? "";
  assert.match(iosPanel, /feed = NativeCommunityFeedData\(toolId: previous\.toolId, counts: optimisticCounts, myReaction: nextReaction, comments: previous\.comments\)/);
  assert.match(iosPanel, /@State private var isReacting = false/);
  assert.match(iosPanel, /guard !isReacting, let previous = feed else \\{ return \\}/);
  assert.equal((iosPanel.match(/\\.disabled\\(loading \\|\\| isReacting\\)/g) ?? []).length, 2, "iOS disables both reaction controls while a request is in flight");
  assert.match(web, /setFeed\(previous\)/);
  assert.match(android, /feed = previous\s*\n\s*error = failure\.message/);
  assert.match(iosPanel, /feed = previous\s*\n\s*errorMessage = error\.localizedDescription/);
});

test("view counts increment immediately and reconcile against server deduplication", () => {
  assert.match(web, /views: current\.counts\.views \+ 1/);
  assert.match(android, /feed = serverFeed\.copy\(views = serverFeed\.views \+ 1\)/);
  const iosPanel = ios.split("struct ToolCommunityPanel: View")[1]?.split("struct ToolDestinationView: View")[0] ?? "";
  assert.match(iosPanel, /views: data\.counts\.views \+ 1/);
  assert.match(iosPanel, /feed = data\s*\n\s*throw error/);
});

test("comment text and counters appear immediately, with rollback on failure", () => {
  assert.match(web, /counts: \{ \.\.\.previous\.counts, comments: previous\.counts\.comments \+ 1 \}/);
  assert.match(android, /commentCount = previous\.commentCount \+ 1/);
  assert.match(android, /feed = previous\s*\n\s*commentText = submittedBody/);
  const iosPanel = ios.split("struct ToolCommunityPanel: View")[1]?.split("struct ToolDestinationView: View")[0] ?? "";
  assert.match(iosPanel, /comments: previous\.counts\.comments \+ 1/);
  assert.match(iosPanel, /comments: previous\.comments \+ \[optimisticComment\]/);
  assert.match(iosPanel, /if let previous \\{\\s*feed = previous\\s*\\}\\s*commentText = text/);
});

test("engagement counters remain wired to likes, dislikes, comments and views", () => {
  assert.match(web, /counts\.likes/);
  assert.match(web, /counts\.dislikes/);
  assert.match(web, /counts\.comments/);
  assert.match(web, /counts\.views/);
  assert.match(android, /optInt\("likes"\)/);
  assert.match(android, /optInt\("dislikes"\)/);
  assert.match(android, /optInt\("comments"\)/);
  assert.match(android, /optInt\("views"\)/);
  const iosPanel = ios.split("struct ToolCommunityPanel: View")[1]?.split("struct ToolDestinationView: View")[0] ?? "";
  assert.match(iosPanel, /counts\.likes/);
  assert.match(iosPanel, /counts\.dislikes/);
  assert.match(iosPanel, /counts\.comments/);
  assert.match(iosPanel, /counts\.views/);
  assert.match(server, /views:num\(views\[0\]\?\.total\)/);
  assert.match(server, /views30Days:num\(views\[0\]\?\.recent\)/);
});


test("tool comments show account photos only for explicitly public identities", () => {
  assert.match(web, /CommentAuthorAvatar/);
  assert.match(publicDetail, /CommentAuthorAvatar/);
  assert.match(publicFeed, /authorAvatarUrl: string \| null/);
  assert.match(server, /identityMode === "anonymous"[\s\S]*?authorAvatarUrl/);
  assert.match(server, /hasProfileAvatar/);
  assert.match(server, /safePublicProfileImage/);
  assert.match(avatarRoute, /identity_mode\s*=\s*'public'/);
  assert.match(avatarRoute, /moderation_status\s*=\s*'visible'/);
  assert.match(avatarRoute, /createProfileMediaEtag/);
  assert.match(avatarRoute, /cross-origin-resource-policy/);
  assert.match(avatarComponent, /identityMode === "public"/);
  assert.match(avatarComponent, /referrerPolicy="no-referrer"/);
  assert.match(avatarComponent, /env-shimmer/);
});

test("account page uses a shimmer loading skeleton and reduced-motion-aware photo shimmer", () => {
  // Auth status is reactive rather than a blocking route loader; the screen owns its pending state.
  assert.match(accountRoute, /if \(sessionPending && !sessionTimedOut\) return <AccountProfileSkeleton \/>/);
  assert.match(accountRoute, /function AccountProfileSkeleton/);
  assert.match(accountRoute, /function ShimmerProfileImage/);
  assert.match(accountRoute, /<ShimmerProfileImage/);
  assert.match(styles, /\.env-shimmer\s*\{/);
  assert.match(styles, /prefers-reduced-motion:\s*reduce/);
});


test("profile shimmer is the only visible state until an account photo is resolved", () => {
  assert.ok(accountRoute.includes("useState<string | null>(null)"));
  assert.ok(accountRoute.includes("const activeAvatarUrl = sameLoadedIdentity ? avatarUrl : null"));
  assert.ok(accountRoute.includes("setAvatarResolving(!cachedAvatar)"));
  assert.ok(accountRoute.includes("avatarResolving ?"));
  assert.ok(!accountRoute.includes("useState<string | null>(loadedUser?.profileImageUrl"));
  assert.ok(header.includes("resolvedUserId"));
  assert.ok(header.includes("env-shimmer absolute inset-0"));
  assert.ok(header.includes("(resolved ? user.profileImageUrl : null)"));
  assert.ok(!header.includes("?? user.profileImageUrl"));
});


test("cover photo picker matches the avatar camera size and remains at the original cover corner", () => {
  const coverStart = accountRoute.indexOf('aria-label="Change cover photo"');
  const coverEnd = accountRoute.indexOf('aria-label="Select cover image"', coverStart);
  assert.ok(coverStart >= 0 && coverEnd > coverStart, "Cover photo action and file input remain present");
  const coverControl = accountRoute.slice(coverStart - 350, coverEnd + 120);
  assert.ok(coverControl.includes("onClick={() => coverInput.current?.click()}"));
  assert.ok(coverControl.includes('className="absolute right-4 top-4 z-20 grid size-12'));
  assert.ok(coverControl.includes("border-4 border-card bg-surface-2 text-fg"));
  assert.ok(coverControl.includes("<Camera size={22} aria-hidden=\"true\" />"));
  assert.ok(accountRoute.includes('className="absolute bottom-1 right-0 grid size-12 place-items-center rounded-full border-4 border-card bg-surface-2 text-fg shadow-md transition hover:scale-105 disabled:opacity-60"'));
  assert.equal((coverControl.match(/size-12/g) ?? []).length, 1);
});

test("profile cover stays inside the same 160px frame on every viewport and preserves the source photo ratio", () => {
  assert.ok(accountRoute.includes('className="relative h-40 w-full overflow-hidden bg-gradient-to-br from-neutral-800 via-neutral-700 to-neutral-950"'));
  assert.ok(accountRoute.includes('className="absolute inset-0 h-full w-full [&_img]:object-center"'));
  assert.ok(accountRoute.includes('className="pointer-events-none absolute inset-x-0 bottom-0 z-10 hidden h-16 bg-gradient-to-b from-transparent to-surface sm:block"'));
  assert.ok(accountRoute.includes("bg-gradient-to-b from-transparent to-surface sm:block"));
  assert.ok(accountRoute.includes("relative block overflow-hidden"));
  assert.ok(accountRoute.includes("object-cover transition-opacity duration-200"));
  assert.ok(accountRoute.includes('className="env-shimmer relative h-40 w-full overflow-hidden"'));
  assert.ok(!accountRoute.includes("sm:aspect-[16/5]"));
  assert.ok(!accountRoute.includes("sm:h-auto"));
  assert.ok(accountRoute.includes("relative z-10 mx-auto -mt-[76px] w-fit"));
  assert.ok(!accountRoute.includes("sm:-mt-[92px]"));
  assert.ok(accountRoute.includes("size-32 rounded-full border-[5px] border-card"));
  assert.ok(!accountRoute.includes("sm:size-40"));
  assert.ok(accountRoute.includes('<h1 className="relative z-20 mx-auto mt-4 block min-h-8'));
  assert.ok(accountRoute.includes("truncate whitespace-nowrap text-center text-2xl font-bold leading-8"));
  assert.ok(accountRoute.includes("env-shimmer mx-auto mt-4 h-8 w-44 rounded-lg"));
});
