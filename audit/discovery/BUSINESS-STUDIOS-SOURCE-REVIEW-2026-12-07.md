# Business Studios — source review and verification boundaries

**Review date:** 7 December 2026  
**Scope:** Document Studio, Finance Metrics Studio, Naming Studio and Ops Studio; legacy Business route mapping; Web/Android/iOS engine sources and tests; generated PDF and text outputs.  
**Evidence level:** Source review, checked-in tests and source-contract audit. This is not a claim of current-head full device/runtime verification.

## 1. Studio catalogue, routes and modes

The Business area has **four workspace families**:

| Studio | Visible modes | Entry anchor |
|---|---:|---|
| Document Studio | 5 — Invoice, Receipt, Quotation, Estimate, Purchase order | `invoice-generator` |
| Finance Metrics Studio | 15 — Break-even, Cash flow, Commission, CAC, LTV, ROI, Pricing, Markup, Recurring revenue, Expense, Inventory, Discount, Margin, Profit, Salary | `break-even-estimator` |
| Naming Studio | 6 — Business, Company, Brand, Product, Slogan, SKU | `business-name-generator` |
| Ops Studio | 4 — Agenda, Minutes, Signature, Payslip demo | `meeting-agenda-generator` |

The route catalogue accepts **32 operation strings** because Ops also accepts the two legacy `agenda` and `minutes` aliases in addition to the visible `meeting-agenda` and `meeting-minutes` values. Those aliases do not add two more visible tabs.

The source mapping and its tests establish:

- All **104** records in the Business category map to one of the four Studios and a mode allowed by that Studio.
- The four workspace anchor slugs and default modes are explicitly tested.
- Representative legacy slugs for invoices, receipts, estimates, purchase orders, finance, naming, agendas, minutes, signatures and payslip remain present and map to their expected modes.
- `docs/business-studios-slug-map.csv` contains 105 mappings: the 104 Business-category records plus the cross-category `break-even-calculator` compatibility route.
- The Business category page exposes the four Studio entry cards before its legacy tool list; old routes remain available.

The Studios are a workspace layer on existing Business operations. They do not replace the underlying catalogue or imply that every legacy slug is a separate large product.

## 2. Cross-platform implementation

| Surface | Implementation evidence | Verification boundary |
|---|---|---|
| Web | `src/components/engines/business-engine.tsx` contains the four Studio mode-tab groups, mode overrides, forms, calculations, naming helpers, agenda/minutes output, email signature output and document generation. | Source and test contracts do not prove every browser input sequence or rendered export is correct on every browser/device. |
| Android | `NativeBusinessEngine.kt` is a Kotlin native engine with explicit supported-operation checks; the native form exposes operation-specific fields, mode overrides and local export. `NativeBusinessPdfExporter.kt` uses Android `PdfDocument`. | Android JUnit source exists; full Gradle execution and real-device PDF/file-save/touch behavior must be measured on the current build. |
| iOS | `NativeBusinessEngine.swift` is a Swift native engine with explicit supported-operation checks; native views provide Studio mode selection and local export. The PDF path uses `UIGraphicsPDFRenderer`. | XCTest source exists; full Xcode/XCTest execution and real-device PDF/file-save/touch behavior must be measured on the current build. |
| Shared route mapping | `business-studios-catalog.ts` and `$category/$slug.tsx` map existing Business paths to the correct workspace and mode. | Mapping parity does not prove identical field behavior, formula rounding, output layout, accessibility or performance across platforms. |

The PDF implementations are intentionally not described as identical: Web uses a richer PDF-Lib document flow, while native Android/iOS use platform PDF APIs and text-first document layouts. A matching title or filename is not evidence of matching pagination, typography or logo fidelity.

## 3. Mode-level source observations and limitations

### Document Studio
The Web engine supports invoices, receipts, quotations, estimates and purchase orders. Its form includes business and recipient/supplier details, document number/date, currency, multi-line item descriptions, quantities, unit prices, discount and tax percentages, and an optional local logo. The document-total helper normalizes negative/non-finite line inputs, applies a bounded discount rate, calculates tax on the discounted taxable amount and returns a final total. Web PDF export uses PDF-Lib in the browser. Native engines support multiple line-item text rows and native local PDF export.

**Guardrails:** a generated document is a draft, not proof of a transaction or an accounting-system record. The Studio does not collect payment or determine local tax compliance. The tax field is a simple percentage, not a jurisdiction-specific tax engine. Check required identifiers, currency, tax, legal wording, payment terms and totals before issuing a document. Native PDF layouts are text-first and should not be represented as visually identical to the richer Web document.

### Finance Metrics Studio
The engine exposes fifteen modes: break-even, cash flow, commission, CAC, LTV, ROI, pricing/markup, recurring revenue, expenses, inventory, discount, margin/profit and gross salary conversion. The current source includes finite/non-negative input handling for many values, bounded percentage operations, explicit zero-denominator states, a selling-price/variable-cost impossible case, target-profit units and CAC payback only when the required inputs are present.

**Guardrails:** results are estimates from user-entered assumptions, not imported accounting data or forecasts. The simple LTV calculation is revenue-based. The SaaS LTV model assumes constant ARPU, margin and churn and excludes discounting, expansion and cohort effects. LTV:CAC bands are directional planning heuristics, not universal benchmarks. Salary output is gross pay before tax. Recurring-revenue growth is user-entered, not an automatic forecast. The UI itself disclaims accounting, tax, legal and investment advice.

### Naming Studio
The six modes generate business/company/brand/product name candidates, slogans and SKU identifiers from local deterministic templates, seed words, styles, length limits, exclusion words and generation offsets.

**Guardrails:** outputs are suggestions, not trademark, company-register, domain or social-handle availability checks. A generated SKU is a local sequence and is not reserved or checked against an external inventory. Review meaning, pronunciation, cultural context, rights and availability through the appropriate official services before adoption.

### Ops Studio
The modes prepare meeting agendas, meeting minutes, email signatures and a clearly marked payslip demo. Agenda output includes meeting details and accepted timed topics; current source restricts individual agenda durations to positive values from 1 through 480 minutes. Minutes are assembled from discussion notes, decisions, action-item owner/task/due-date rows and next-meeting text. Email signature output escapes user text and only promotes HTTP/HTTPS website links to clickable anchors. The payslip path calculates a gross/deduction/net illustration and is labelled a demo.

**Guardrails:** the agenda and minutes are generated text, not calendar/meeting-system records. HTML signature rendering can differ between email clients; Gmail/Outlook compatibility remains a separate integration check. The payslip demo does not implement any jurisdiction's payroll, tax, pension or statutory rules and must not be represented as a payroll service.

## 4. Existing verification evidence

The current source contains:
- **15 Android JUnit test methods** in `NativeBusinessEngineTest.kt`.
- **16 iOS XCTest methods** in `NativeBusinessEngineTests.swift`.
- Three focused catalogue mapping tests in `business-studios-catalog.test.ts`.
- `scripts/check-business-studios.mjs`, which inspects the Web/Kotlin/Swift engines, platform views, PDF exporters, the 105-row slug map, mode override hooks, local logo/line-item/export controls and representative calculation fixtures.

The native test sources cover Studio mode overrides, impossible break-even cases, target-profit calculations, CAC/LTV/payback boundaries, multi-line document totals, blank-line guards, payslip-demo wording, naming filters, agenda timing, email-signature escaping and recurring-revenue/expense boundaries.

Older implementation records report successful focused source/golden checks, but their local stubs and historical dates are not proof of current-head platform CI. Current PR workflow results must be checked at the exact tested commit before the implementation can be called verified. Full native builds and physical-device behavior remain distinct evidence gates.

## 5. Business Studio guide discovery

The canonical entry guides now use a dedicated `studio-specific` guidance class for these four anchors:

- `invoice-generator` — Document Studio
- `break-even-estimator` — Finance Metrics Studio
- `business-name-generator` — Naming Studio
- `meeting-agenda-generator` — Ops Studio

The guides describe the full workspace and its visible modes, tailored first-use steps, input/output behavior and limitations. The SEO inventory and AI knowledge index classify this as workspace-specific guidance rather than shared generic Business category advice. The guide test verifies all four anchors and important accuracy boundaries.

This is authored discovery documentation and source-test coverage. It does not prove every mode, every legacy record, or every native export works end to end on all devices.

## 6. Remaining verification

1. Exercise the five Document modes with empty rows, zero/negative/non-finite inputs, high precision, long descriptions, multiple pages, image/logo boundaries, tax/discount combinations, PDF inspection and print/save on Web/Android/iOS.
2. Exercise every Finance mode at zero denominators, extreme values, negative inputs, percent boundaries, mismatched period assumptions and rounding differences; compare each platform's output for the same fixtures.
3. Exercise all Naming styles with multi-word and Unicode seeds, blacklist collisions, length boundaries, pagination and empty-result cases; verify that no UI implies domain/trademark checks.
4. Exercise Ops agenda limits and invalid rows, minutes/action serialization, empty/long fields, email HTML output in Gmail/Outlook, URL-scheme rejection and the payslip demo warning on all platforms.
5. Run the current-head Web, Android and iOS authoritative workflows; inspect generated PDFs and text files on real targets; perform keyboard, touch, TalkBack and VoiceOver checks on devices.
6. Keep the 104 Business IDs, four Studio groups, 30 visible modes, 32 accepted operation aliases and the cross-category break-even compatibility route reconciled after future catalogue changes.

For each canonical route/mode, record the exact tool ID, selected operation, inputs, outputs, processing location, export type, edge-case behavior, accessibility findings and test evidence. Include commit SHA and workflow run/job IDs. Do not count a Studio mapping, a page card, a generated guide or an assertion as a full functional pass.
