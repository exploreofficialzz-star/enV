import type { CategoryId, CategoryMeta } from "@/types/tool";

export const CATEGORIES: CategoryMeta[] = [
  { id: "accessibility", name: "Accessibility", description: "Review websites, documents and interfaces for common accessibility issues, then use practical checks to improve readability and access.", blurb: "Check contrast, labels and keyboard access.", icon: "Accessibility" },
  {
    id: "ai",
    name: "AI micro-tools",
    description: "Explore focused writing and content utilities for captions, titles, bios, prompts, product copy, email drafts, outlines, agendas and text refinement. Each tool documents its own inputs and intended output.",
    blurb: "Draft and improve short-form content.",
    icon: "Sparkles",
  },
  {
    id: "audio",
    name: "Audio",
    description: "Work with audio through tools for conversion, editing, analysis, recording, stem workflows and practice. Processing requirements depend on the selected tool.",
    blurb: "Convert, edit, inspect and prepare audio.",
    icon: "AudioLines",
  },
  {
    id: "business",
    name: "Business",
    description: "Prepare business documents and work with common business figures, including invoices, receipts, quotations, pricing, cash flow and inventory.",
    blurb: "Documents, finance and business operations.",
    icon: "Briefcase",
  },
  {
    id: "calculators",
    name: "Calculators",
    description: "Solve everyday maths problems and estimate financial, geometric, construction and science values using the inputs and assumptions shown by each calculator.",
    blurb: "Calculate, compare and estimate values.",
    icon: "Calculator",
  },
  { id: "career", name: "Career", description: "Prepare CVs, resumes, cover letters and portfolios, practise interview questions, and review job-search or salary information.", blurb: "Prepare applications and career materials.", icon: "BriefcaseBusiness" },
  { id: "celebrations", name: "Celebrations", description: "Create invitations, cards, countdowns and shareable pages for birthdays, anniversaries, graduations and other occasions.", blurb: "Make cards, invitations and celebration pages.", icon: "PartyPopper" },
  { id: "communication", name: "Communication", description: "Write and organize messages, emails, meeting materials, signatures, invitations and other everyday communications.", blurb: "Prepare messages and meeting materials.", icon: "MessageCircle" },
  {
    id: "creators",
    name: "Creators & music",
    description: "Plan creator content and review tools for platform earnings estimates, thumbnails, captions, audio tempo and royalty calculations.",
    blurb: "Plan content and review creator metrics.",
    icon: "Clapperboard",
  },
  {
    id: "datetime",
    name: "Date & time",
    description: "Calculate ages and durations, convert timestamps, compare time zones, and work with countdowns and calendar-related values.",
    blurb: "Work with dates, times and time zones.",
    icon: "Calendar",
  },
  {
    id: "design",
    name: "Design",
    description: "Create and inspect colors, palettes, gradients, CSS values and visual styles, with supporting checks for contrast and interface design.",
    blurb: "Create palettes and interface styles.",
    icon: "Palette",
  },
  {
    id: "developer",
    name: "Developer",
    description: "Format, validate, encode, decode and inspect common data formats, web standards and developer values. Check each tool's guidance before using results in production.",
    blurb: "Format and inspect common developer data.",
    icon: "Code2",
  },
  { id: "ecommerce", name: "E-commerce", description: "Prepare product and catalogue data, review prices and discounts, and work with inventory, orders, shipping and store operations.", blurb: "Products, pricing, inventory and orders.", icon: "ShoppingCart" },
  {
    id: "education",
    name: "Education",
    description: "Calculate grades and study-related values, organize study time, and work with common academic planning tasks.",
    blurb: "Support study planning and academic calculations.",
    icon: "GraduationCap",
  },
  { id: "events", name: "Events", description: "Prepare event invitations, RSVP pages, countdowns, schedules, agendas and ticket or check-in mockups for different kinds of events.", blurb: "Prepare invitations, schedules and event pages.", icon: "Calendar" },
  {
    id: "files",
    name: "Files",
    description: "Convert, inspect, organize, compare, search and archive files. Available formats and processing methods vary by tool.",
    blurb: "Convert, organize, search and compare files.",
    icon: "Folder",
  },
  {
    id: "fitness",
    name: "Fitness & health",
    description: "Calculate common fitness measurements and training values, including body-mass estimates, nutrition targets and activity pace. Results are estimates, not medical advice.",
    blurb: "Review fitness and training estimates.",
    icon: "HeartPulse",
  },
  { id: "food", name: "Food & Cooking", description: "Scale recipes, convert kitchen measurements, estimate ingredient amounts and organize meal-planning tasks.", blurb: "Recipes, measurements and meal planning.", icon: "Utensils" },
  { id: "gaming", name: "Gaming", description: "Create game characters and scenarios, generate random choices, organize tournaments and review scores or streaming-related values.", blurb: "Create, calculate and organize game content.", icon: "Gamepad2" },
  {
    id: "generators",
    name: "Generators",
    description: "Generate common values and reusable content, such as sample text, test records, passwords and document templates. Review each generator's options and intended use.",
    blurb: "Generate text, values and sample content.",
    icon: "Wand2",
  },
  {
    id: "image",
    name: "Image",
    description: "Resize, compress, convert, crop, annotate and adjust images using the operations available in each image tool.",
    blurb: "Prepare and adjust images for different uses.",
    icon: "Image",
  },
  { id: "interactive", name: "Interactive Experiences", description: "Create interactive pages, quizzes, reveals, invitations and other shareable experiences using the available layouts and controls.", blurb: "Build pages, quizzes and interactive content.", icon: "Sparkles" },
  { id: "marketing", name: "Marketing", description: "Plan campaigns and content, prepare marketing copy, review pricing and organize common marketing workflows.", blurb: "Plan campaigns and prepare marketing content.", icon: "Megaphone" },
  {
    id: "mockups",
    name: "Mockups",
    description: "Create sample chat, social post and interface mockups for storytelling, demonstrations and design prototypes.",
    blurb: "Create clearly identified sample interfaces.",
    icon: "MessageSquare",
  },
  {
    id: "pdf",
    name: "PDF & documents",
    description: "Work with PDF files and supported document formats. Merge, split, reorder, rotate, extract or convert content using the operations each tool provides.",
    blurb: "Organize, convert and prepare documents.",
    icon: "FileText",
  },
  { id: "personal", name: "Personal Utilities", description: "Organize personal tasks, plan routines and goals, compare everyday choices, and prepare for common life events.", blurb: "Plan routines, goals and everyday tasks.", icon: "UserRound" },
  { id: "photography", name: "Photography", description: "Work with photo dimensions, print sizes, exposure, camera settings and image planning using the controls available in each tool.", blurb: "Plan, measure and prepare photographs.", icon: "Camera" },
  {
    id: "productivity",
    name: "Productivity",
    description: "Manage time with timers and countdowns, organize focus sessions, and calculate values used in everyday planning.",
    blurb: "Manage time, focus and daily plans.",
    icon: "Timer",
  },
  {
    id: "qr",
    name: "QR & barcodes",
    description: "Create QR codes and supported barcodes for links, Wi-Fi details, contact cards and product identifiers, or read codes with the scanning tools available.",
    blurb: "Create and read supported QR codes and barcodes.",
    icon: "QrCode",
  },
  {
    id: "random",
    name: "Random & fun",
    description: "Generate random names, numbers, choices, prompts and lists, or use wheels and dice for simple selection activities.",
    blurb: "Generate random choices and useful lists.",
    icon: "Dices",
  },
  { id: "relationships", name: "Relationships & Social", description: "Create conversation prompts, messages, quizzes and light interactive experiences for friends, couples and social occasions.", blurb: "Create prompts, messages and shared activities.", icon: "Heart" },
  {
    id: "screenshots",
    name: "Screenshots & devices",
    description: "Place screenshots in browser, phone, tablet and desktop frames, then prepare annotated or presentation-ready layouts where supported.",
    blurb: "Present screenshots in device and browser frames.",
    icon: "Smartphone",
  },
  {
    id: "security",
    name: "Security & privacy",
    description: "Use defensive tools to generate passwords, inspect password strength, calculate hashes and review or remove supported file metadata.",
    blurb: "Password, hash and metadata utilities.",
    icon: "Shield",
  },
  {
    id: "seo",
    name: "SEO & web",
    description: "Prepare and inspect common website search metadata, social tags, structured data, robots rules and sitemap files.",
    blurb: "Prepare and inspect search-facing page data.",
    icon: "Search",
  },
  {
    id: "social",
    name: "Social media",
    description: "Prepare social media images and draft captions, bios, hashtags and profile or post content for supported platforms.",
    blurb: "Prepare images and social media copy.",
    icon: "Share2",
  },
  { id: "streaming", name: "Streaming", description: "Plan livestreams and audio or video delivery with tools for bitrate, resolution, timing, titles, overlays and creator estimates.", blurb: "Plan streams and review media settings.", icon: "Radio" },
  {
    id: "testdata",
    name: "Test data",
    description: "Create clearly fictional sample records and structured payloads for testing applications, forms, APIs and data workflows.",
    blurb: "Generate sample data for testing and demos.",
    icon: "Database",
  },
  {
    id: "text",
    name: "Text",
    description: "Count, clean, sort, compare and transform text, including case changes and common formatting operations.",
    blurb: "Count, compare and transform text.",
    icon: "Type",
  },
  { id: "travel", name: "Travel", description: "Plan trip details and estimate travel budgets, distances, fuel, time differences, packing needs and itinerary information.", blurb: "Plan trips and estimate travel details.", icon: "Plane" },
  {
    id: "converters",
    name: "Unit converters",
    description: "Convert measurements across common categories such as length, mass, area, volume, temperature, speed, time and data storage.",
    blurb: "Convert measurements and compare units.",
    icon: "ArrowLeftRight",
  },
  {
    id: "video",
    name: "Video",
    description: "Calculate video dimensions, aspect ratios, frame rates, bitrates and estimated file sizes using the values and options shown by each tool.",
    blurb: "Calculate video settings and file estimates.",
    icon: "Video",
  },
  { id: "webdesign", name: "Web Design", description: "Build and review web interface elements, including CSS, layouts, typography scales, responsive structures and design tokens.", blurb: "Create layouts and reusable interface styles.", icon: "PanelsTopLeft" },
  {
    id: "network",
    name: "Web & network",
    description: "Inspect and calculate common network and web values, including IP addresses, subnets, CIDR ranges, URLs and HTTP headers.",
    blurb: "Work with IP, subnet, URL and HTTP data.",
    icon: "Globe",
  },
];

export const CATEGORY_DISCOVERY_ORDER: CategoryId[] = [
  "developer", "design", "webdesign", "accessibility", "business", "ecommerce",
  "marketing", "creators", "social", "audio", "video", "image", "photography",
  "streaming", "interactive", "mockups", "screenshots", "files", "pdf", "testdata",
  "seo", "network", "productivity", "communication", "career", "education",
  "events", "celebrations", "gaming", "security", "qr", "text", "calculators",
  "converters", "datetime", "fitness", "food", "travel", "personal", "generators",
  "ai", "random", "relationships",
];

const CATEGORY_DISCOVERY_RANK = new Map(
  CATEGORY_DISCOVERY_ORDER.map((id, index) => [id, index] as const),
);

/** Orders the public tools directory from substantial work areas to focused utilities. */
export function orderCategoriesForDiscovery<T extends CategoryMeta>(categories: readonly T[]): T[] {
  return [...categories].sort((left, right) => {
    const leftRank = CATEGORY_DISCOVERY_RANK.get(left.id) ?? Number.MAX_SAFE_INTEGER;
    const rightRank = CATEGORY_DISCOVERY_RANK.get(right.id) ?? Number.MAX_SAFE_INTEGER;
    return leftRank - rightRank || left.name.localeCompare(right.name);
  });
}

export const CATEGORY_MAP = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c]),
) as Record<CategoryId, CategoryMeta>;
