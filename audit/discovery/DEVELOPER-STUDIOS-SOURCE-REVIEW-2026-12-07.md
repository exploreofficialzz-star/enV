# Developer Studios — source review and verification boundaries

**Review date:** 7 December 2026  
**Scope:** The 14 Developer Studio workspaces, their legacy tool routes, Web/Android/iOS operation dispatch, source-level constraints, and automated test evidence.  
**Evidence level:** Source review plus the recorded Developer Studios quality-gate run. This is not a full manual functional audit of every mode on every device.

## 1. What the catalogue actually represents

The Developer Studio catalogue defines **14 discoverable workspaces and 82 catalogue-defined mode entries**:

1. The World Lab
2. JSON Studio
3. JWT Studio
4. Regex Studio
5. Hash Studio
6. Encoding Studio
7. Time & Cron Studio
8. UUID Studio
9. SQL Studio
10. Markup & Style Studio
11. HTTP & API Studio
12. DevOps Config Studio
13. Diff & Inspect Studio
14. UX/UI Studio

These Studios are a discovery and workspace layer over existing tool records and operations. They do not represent fourteen wholly independent engine implementations. The source catalogue deliberately preserves existing public legacy slugs. Its tests check fourteen unique Studio records and verify that all 474 original Developer catalogue records continue to resolve to a valid Studio/mode. The current runtime Developer directory exposes fourteen Studio cards and 475 legacy utility cards (489 total); the one-record difference from the original source catalogue is the documented css-minifier-advanced category reclassification.

The Web route uses a shared multi-mode DeveloperStudioEngine shell and the shared DeveloperEngine renderer for the ordinary Studios. UX/UI Studio uses its dedicated editor implementation. The World Lab has its own dedicated route and workspace. Android and iOS have corresponding native Studio records and native operation dispatch; UX/UI and World Lab also have dedicated native workspace implementations.

**Discovery implication:** Describe the Developer area as a collection of specialist workspaces with many focused tools inside them. Do not imply that every legacy utility is a standalone professional suite, or that every Studio is an independently written engine.

## 2. Routing and compatibility evidence

The current source and tests establish the following:

- The fourteen Studio IDs and slugs are unique and searchable.
- The Developer category places the fourteen Studio cards before the individual legacy tools.
- Original legacy Developer URLs remain routable and map to a Studio mode instead of being deleted or silently replaced.
- The Developer source catalogue contains 474 original records; the runtime category test expects 475 legacy cards plus fourteen Studio cards.
- The Web, Android and iOS Studio catalogues are checked for matching Studio IDs and declared mode keys by scripts/check-developer-studio-platform-parity.mjs.
- The Web tool router sends UX/UI Studio to its dedicated editor, routes The World Lab to its dedicated workspace route, and uses the shared Studio shell for the other Developer Studio entries.

The parity script proves catalogue ID/mode-key agreement and checks important route call sites. **It does not prove that every operation produces equivalent output or has identical controls, error handling, accessibility, performance or processing behavior on all three platforms.**

## 3. Engine and capability observations

| Workspace | Source-level capability evidence | Important limits or wording guardrails |
|---|---|---|
| JSON Studio | Formatting, minification, validation, structural diff, JSON path queries, inspection, schema generation and CSV conversion are routed through local operations. Tests cover duplicate keys, unsafe integer tokens, heterogeneous arrays and structural paths. | Inspection output is bounded. Preserve the explicit warnings about JavaScript number precision and duplicate-key parser behavior. A schema inferred from samples is a draft inference, not proof that it matches a production API contract. |
| JWT Studio | Header/payload decoding, registered-claim inspection, expiry handling and payload preview are implemented. Tests cover out-of-range timestamps and raw large-integer claims. | Decoding is not signature verification. Do not describe a decoded token as trusted, authenticated or validly issued. Payload generation is a preview, not a signed authentication token. |
| Regex Studio | Test/assertion, benchmark, substitution-pipeline, source-format and flavor-hint modes are exposed by the native and Web Studio controls. Shared fixtures cover batch samples, expected outcomes, named/numbered captures and pipeline output. | The engines differ: Web uses JavaScript RegExp, Android uses java.util.regex, and iOS uses Foundation NSRegularExpression (ICU). Web can terminate a dedicated Worker and enforce a deadline. Android and iOS matching is synchronous and cannot promise a hard in-process cancellation; they use bounded inputs and conservative risk screening. Flavor hints are compatibility analysis, not execution under every regex flavor. |
| Hash Studio | Text and local-file hash operations, multi-digest calculation, digest comparison and file hashing are represented by distinct operations. Golden vectors cover MD5 and SHA-256. | A hash is not encryption and cannot be reversed. The Web whole-file path reads the file into memory and enforces a 256 MiB limit; do not imply unlimited streaming file hashing. |
| Encoding Studio | UTF-8-oriented Base64, URL, HTML, hex, binary, ASCII, Unicode and Data URI operations have reversible-path and malformed-input tests. | Encoding is not encryption. Supported character sets and text/byte interpretations differ by operation; retain the tool-specific limits and errors. |
| Time & Cron Studio | Timestamp conversion, five-field cron parsing/explanation, next-run calculation and presets are implemented locally. Tests cover wildcard-step semantics and upcoming runs. | Calculated runs are previews. enV does not contact or configure the user's scheduler. Time-zone and scheduler semantics must be stated on the relevant page. |
| UUID Studio | Batch UUID generation, canonical validation, version/variant inspection and special Nil/Max handling are represented and tested. | A UUID is an identifier, not an authentication secret. State which UUID versions are generated and which are merely accepted or inspected. |
| SQL Studio | Format/minify, parser feedback, query-builder and schema-generator operations are present. The Web interface offers explicit dialect choices. Tests include quoted strings, JOIN/GROUP clauses and dialect-aware formatting. | SQL is never executed. Web formatting uses its bundled dialect grammar; native formatting is described in source as a dialect-aware lexer, not a full SQL grammar parser. Basic parser feedback is not schema validation or query-safety analysis. |
| Markup & Style Studio | HTML, CSS, JavaScript, XML, YAML and Markdown modes route to local formatters, previews, inspectors and generators. | Some checks are intentionally structural/lightweight. The XML fallback uses tag-balance checks where DOMParser is unavailable; CSS validation checks basic structure; YAML checks shape/indentation rather than the entire YAML specification; GraphQL checks selection braces rather than schema/type validity. Do not label those paths full validators. |
| HTTP & API Studio | Status lookup, query-string handling, content types, header construction, CORS/CSP and cookie/User-Agent helpers are local operations. Tests cover repeated query parameters and header injection rejection. | The request builder creates a request-text preview; it does not send the request. Generated CORS/CSP examples need review and integration in the target server; they are not automatically installed middleware. User-Agent/device classification is heuristic. |
| DevOps Config Studio | Stack-specific Dockerfile presets and project configuration, Compose/Nginx, EditorConfig, environment examples, OpenAPI/GraphQL, README, license, Git, release and signing-related helpers are represented. Tests cover distinct Node/Python/Go/Java/Rust/Swift/static/Android Dockerfile outputs. | Generated files are starter templates that require review and adaptation. A generated Dockerfile or workflow does not build, deploy, publish or secure the target project by itself. Security-sensitive output must not be used without checking the selected configuration. |
| Diff & Inspect Studio | Text/JSON/YAML diff, structure inspection, previews, JSON tests and a bounded recipe runner are represented. Cross-platform golden tests cover structural paths and recipe behavior. | Array diffs are positional rather than move-aware. Recipe steps have input/output/operation budgets and reject unsupported operations; do not describe the runner as arbitrary code execution. |
| UX/UI Studio | Dedicated project editor implementations exist for Web, Android and iOS. Source checks cover device-target previews, layer metadata, icon lookup, PDF output and native editor launch paths. | Source checks and shared fixtures do not prove visual fidelity on every device size or that exported PDFs match all target printers/screens. Browser icon search is an explicit network interaction and must remain described as such. |
| The World Lab | Dedicated Web, Kotlin and Swift workspace paths and solver call sites exist. The platform parity gate checks native workspace launch and reference-model evaluation. | The Studio's own source description says full multiphysics remains in development. Do not market the current reference models as a full multiphysics simulator. |

## 4. Automated test evidence

The current source files contain **53 named Web engine tests, 37 Android Developer Studio unit tests and 36 iOS Developer Studio tests**. They include a meaningful set of cross-platform fixtures and edge cases; they are not a one-test-per-mode, one-test-per-input-boundary, one-test-per-device matrix.

On PR #237, GitHub Actions recorded the **Developer Studios quality-gate job as successful**:

- Workflow: Developer Studios quality gates
- Run: 47866925528
- Job: 146795640440 — Web parsers, golden tests, privacy and accessibility
- Tested head at that time: 33c2b3338fcde5f96a047128298f8c40117d1b47

That focused gate includes cross-platform recipe parity, golden fixture synchronization, catalogue/route checks, static privacy checks, focused Web engine tests, and a browser audit for payload privacy, output correctness, mobile layout and axe accessibility. It also runs a local formatter baseline. It is meaningful automated evidence, but it does not replace individual source review or separate full Android/iOS device interaction checks.

## 5. High-priority remaining verification

The next per-tool work should proceed by actual risk and capability breadth, not by the number of catalogue rows:

1. **JSON Studio:** exercise every visible mode with malformed input, duplicate keys, unsafe integers, deep/large structures, arrays of mixed shapes, invalid JSON paths and CSV edge cases on Web, Android and iOS.
2. **JWT Studio:** verify malformed Base64URL/JSON, absent or malformed claims, future/expired timestamps, unsafe integer preservation, and all decode-only warnings in the rendered UI.
3. **Regex Studio:** exercise all five modes on all three platforms with Unicode offsets, named groups, replacements, empty/global matches, near-miss high-risk patterns, timeout/cancellation, worker-unavailable paths and platform-specific syntax.
4. **SQL Studio:** compare dialect output and edge cases across Web and native. Verify quoted identifiers, nested expressions, comments, dollar-quoted strings, procedural syntax, unknown dialects and the explicit non-execution disclosure.
5. **HTTP & API / DevOps:** test malformed options, CRLF/header injection, wildcard credential policies, invalid CSP directives, untrusted identifiers, template presets and clear preview-versus-deployment messaging.
6. **Markup & Style / Diff & Inspect:** test parser fallbacks, malformed documents, quoted delimiters, deeply nested structures, truncated results, positional array diffs and recipe budget failures.
7. **UX/UI Studio and The World Lab:** continue responsive/device-size, keyboard/VoiceOver/TalkBack, export and solver-fixture checks on actual Web/Android/iOS runtime targets.

For each individual public tool and mode, the audit ledger must record the exact tool ID/slug, active route, engine operation, visible controls, input/output behavior, processing location, external requests, file/size limits, error states, accessibility checks and test evidence. Evidence must include the commit SHA and workflow run/job where applicable. Do not promote a catalogue record, mode mapping, static assertion or category count to a full functional pass.

## 6. Current disposition

- **Catalogue/routing source checks:** present and exercised by the focused quality gate.
- **Representative engine tests:** present across Web, Android and iOS.
- **Individual mode-by-mode source review:** incomplete.
- **Full browser interaction across every Studio/mode:** incomplete.
- **Full native device interaction across every Studio/mode:** incomplete.
- **Complete audit of the wider 10,013-tool runtime catalogue:** still outstanding.

This report records the evidence boundary and the next audit sequence. It does not mark all Developer tools, all Developer Studios or the 10,013-tool catalogue as fully verified.


## 7. Studio guide discovery coverage — 7 December 2026

The source-review continuation found that the fourteen canonical Studio guides had been falling back to shared generic Developer-family text. The documentation engine now provides a separate `studio-specific` guidance class for each of the fourteen workspace IDs.

Each Studio guide now has its own:
- **When to use this Studio** overview describing the workspace and its declared modes.
- Mode-based example describing the actual kind of input and output to inspect.
- **How to use the Studio** sequence with at least four steps.
- Input/output and capability limitations specific to that workspace.
- Correct Studio workspace engine label and a scope-aware purpose section.

The guidance covers all fourteen workspaces: The World Lab, JSON Studio, JWT Studio, Regex Studio, Hash Studio, Encoding Studio, Time & Cron Studio, UUID Studio, SQL Studio, Markup & Style Studio, HTTP & API Studio, DevOps Config Studio, Diff & Inspect Studio, and UX/UI Studio.

The generated SEO inventory now counts `studio-specific` separately from `operation-specific`, `engine-specific`, `category-guidance` and `catalogue-fallback`. The generated AI knowledge index marks Studio-specific guide text as authored for a workspace, rather than treating it as shared engine-family boilerplate. A unit test verifies all fourteen public Studio entries use the dedicated class, include tailored steps and limitations, and preserve critical caveats such as JWT decode-only behavior, SQL non-execution, Regex engine differences, and the unfinished World Lab multiphysics scope.

**Verification boundary:** This is authored source guidance and source-test coverage. It does not prove every Studio mode, every input edge case, or every Web/Android/iOS behavior has been manually exercised. The per-mode functional audit and physical-device checks remain open.
