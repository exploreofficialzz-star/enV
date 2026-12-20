export const AI_MICRO_TOOL_IDS = [
  "alt-text-generator", "prompt-improver", "content-brief-generator", "blog-outline-generator",
  "resume-bullet-generator", "faq-generator", "prompt-generator", "meta-description-generator",
  "meeting-action-items", "feature-benefit-generator", "ai-meeting-agenda-generator", "pros-cons-generator",
  "youtube-title-helper", "product-title-generator", "youtube-description-helper", "social-hook-generator",
  "rewrite-helper", "call-to-action-generator", "product-description-generator", "ad-copy-generator",
  "email-generator", "bio-generator", "caption-generator", "shorten-helper", "expand-helper",
  "tiktok-caption-helper", "title-generator", "idea-generator",
] as const;

export type AiMicroToolId = (typeof AI_MICRO_TOOL_IDS)[number];
export type AiMicroToolTier = "A" | "B" | "C";

export type AiMicroToolExample = { label: string; input: string; output: string };
export type AiMicroToolCategoryLink = { label: string; href: string };
export type AiMicroToolFaq = { question: string; answer: string };
export type AiMicroToolSource = { label: string; url: string };
export type AiMicroToolPageCopy = {
  tier: AiMicroToolTier;
  cluster: string;
  seoTitle: string;
  seoDescription: string;
  intro: string;
  directAnswer: string;
  howTo: readonly string[];
  capabilities: readonly string[];
  example?: { label: string; input: string; output: string };
  /** Paper-aligned research fields are attached by getAiMicroToolSeoContent. */
  primaryKeyword?: string;
  supportingKeywords?: readonly string[];
  useCases?: readonly string[];
  useCaseNote?: string;
  examples?: readonly AiMicroToolExample[];
  relatedCategoryLinks?: readonly AiMicroToolCategoryLink[];
  limitations: readonly string[];
  processing: string;
  faqs: readonly AiMicroToolFaq[];
  related: readonly AiMicroToolId[];
  sources?: readonly AiMicroToolSource[];
};

export const AI_MICRO_TOOL_HUB_TITLE = "AI Micro-Tools & Short-Form Writing Utilities | enV";
export const AI_MICRO_TOOL_HUB_DESCRIPTION =
  "Explore 28 focused tools for short-form writing, prompt design, e-commerce copy, social publishing, meeting notes and content planning. Compare tasks and review each tool’s guidance before use.";

export const AI_MICRO_TOOL_HUB_FAQS = [
  {
    "question": "Does every AI micro-tool send content to an AI model?",
    "answer": "No. The directory contains different task workflows, and a category label does not describe one shared processing path. Read the processing notice shown beside the exact action before submitting text or files."
  },
  {
    "question": "What access requirements apply to these tools?",
    "answer": "Access conditions depend on the selected tool and action. Follow the enV access prompt shown on that tool page; do not infer access from the directory listing or from the word AI."
  },
  {
    "question": "What should I verify before using a generated draft?",
    "answer": "Check names, dates, quantities, citations, product specifications, rights, platform requirements and factual claims against reliable source material. Edit or remove anything that cannot be confirmed."
  },
  {
    "question": "Does Prompt Improver execute the prompt it prepares?",
    "answer": "No. Prompt Improver prepares clearer instructions for a separate model or workflow. Use the revised prompt in the system you choose, then evaluate that system's response independently."
  },
  {
    "question": "What is a practical workflow for planning a blog post?",
    "answer": "Start with a content brief, refine it into a blog outline, then prepare a meta description from the finished page. Research factual claims and verify the final copy separately before publication."
  },
  {
    "question": "How is Prompt Improver different from Developer Studio enhancers?",
    "answer": "Prompt Improver structures instructions for a separate model-based task. Developer Studio enhancers work with code- or data-oriented inputs such as JSON, SQL or regular expressions. Choose the tool whose inputs and output match the task."
  }
] as const;


export const AI_MICRO_TOOL_CORE_IDS: readonly AiMicroToolId[] = [
  "alt-text-generator",
  "prompt-improver",
  "content-brief-generator",
  "blog-outline-generator",
  "resume-bullet-generator",
  "faq-generator",
  "prompt-generator",
  "meta-description-generator",
];

export const AI_MICRO_TOOL_CLUSTERS = [
  {
    id: "seo-content-planning",
    title: "SEO & Accessibility",
    description: "Prepare image text alternatives and plan useful pages with briefs, outlines, FAQs and search descriptions that need editorial review.",
    tools: ["alt-text-generator", "content-brief-generator", "blog-outline-generator", "faq-generator", "meta-description-generator"],
  },
  {
    id: "llm-prompt-engineering",
    title: "LLM Prompt Engineering",
    description: "Turn a task into a more structured prompt, or improve a draft prompt with clearer context and constraints.",
    tools: ["prompt-generator", "prompt-improver"],
  },
  {
    id: "ecommerce-conversion-copy",
    title: "E-commerce & Conversion Copy",
    description: "Shape product descriptions, product titles, feature-to-benefit explanations, ad variations and calls to action.",
    tools: ["product-description-generator", "product-title-generator", "feature-benefit-generator", "ad-copy-generator", "call-to-action-generator"],
  },
  {
    id: "social-video-packaging",
    title: "Social Media & Video Packaging",
    description: "Prepare captions, opening hooks, YouTube titles and video descriptions for different publishing contexts.",
    tools: ["caption-generator", "tiktok-caption-helper", "social-hook-generator", "youtube-title-helper", "youtube-description-helper"],
  },
  {
    id: "workplace-career-decisions",
    title: "Workplace, Career & Decision Drafting",
    description: "Organize meeting notes, prepare emails, structure decisions and turn real experience into resume bullet drafts.",
    tools: ["email-generator", "ai-meeting-agenda-generator", "meeting-action-items", "pros-cons-generator", "resume-bullet-generator"],
  },
  {
    id: "text-transformation",
    title: "Text Transformation & Editing",
    description: "Refine supplied wording, expand short notes into a structured draft, or reduce text while keeping its key points.",
    tools: ["rewrite-helper", "expand-helper", "shorten-helper"],
  },
  {
    id: "ideation-headlines",
    title: "Broad Ideation & General Headlines",
    description: "Explore starting points for short bios, general headlines and topic-based ideas.",
    tools: ["bio-generator", "title-generator", "idea-generator"],
  },
] as const satisfies readonly {
  id: string;
  title: string;
  description: string;
  tools: readonly AiMicroToolId[];
}[];

const page = (
  tier: AiMicroToolTier,
  cluster: string,
  copy: Omit<AiMicroToolPageCopy, "tier" | "cluster">,
): AiMicroToolPageCopy => ({ tier, cluster, ...copy });

export const AI_MICRO_TOOL_SEO_CONTENT: Record<AiMicroToolId, AiMicroToolPageCopy> = {
  "alt-text-generator": page("A", "seo-content-planning", {
    seoTitle: "Alt Text Helper: Write Useful Image Descriptions | enV",
    seoDescription: "Draft concise, contextual image alt text from a written image description, with guidance for informative, functional and decorative images.",
    intro: "Alt Text Helper turns a written description of an image and its context into a draft text alternative. It is intended to help content authors describe the information or function an image contributes to a page, not to make an accessibility decision on their behalf.",
    directAnswer: "Describe what the image communicates and where it appears. The helper uses that written description to draft alt text; it does not inspect or identify the contents of an uploaded photograph in its primary workflow.",
    howTo: [
      "Describe the visible subject and the information the image adds to the page. Avoid relying on a filename or a list of visual details that do not matter to the page.",
      "Add the surrounding page context, such as whether the image explains a step, links to another page, or supports nearby text.",
      "Generate a draft and check that it communicates the image's purpose without repeating the surrounding copy.",
      "Decide whether the image is informative, functional or decorative, then edit the result to match that role before publishing.",
    ],
    capabilities: [
      "Drafts alt text from a written image description and supplied context.",
      "Supports editorial review of concise text alternatives.",
      "An optional, separate AI assist can accept an image upload; that is distinct from the main written-description workflow and requires the displayed consent before sending.",
    ],
    example: {
      label: "Example of a written description and a possible concise draft",
      input: "A screenshot showing the Save button at the lower right of a settings form. The button saves the selected notification preferences.",
      output: "Save notification preferences",
    },
    limitations: [
      "The primary helper does not scan an uploaded photo or independently determine what is visible in it.",
      "The tool cannot decide whether an image is decorative, informative or functional without page context and author review.",
      "Do not add details, names, text or actions that are not supported by the image and its surrounding content.",
      "A decorative image that adds no information should generally use an empty alternative (alt=\"\") rather than descriptive prose.",
    ],
    processing: "The main helper uses the written description you provide. A separate optional AI image-assist action may send a selected image to an external AI service after its explicit consent step. Read the notice beside that action before submitting.",
    faqs: [
      { question: "Does Alt Text Helper analyse an uploaded photo?", answer: "Not in its primary workflow. The main helper drafts from a written image description. A separate optional AI assist can accept an image upload and shows its own external-processing consent notice." },
      { question: "Should every image have descriptive alt text?", answer: "No. The appropriate text alternative depends on the image's purpose in context. A decorative image that conveys no information normally uses an empty alt attribute; a functional image should communicate its action or destination." },
      { question: "How long should alt text be?", answer: "Use the shortest wording that communicates the information or function needed in context. Avoid repeating nearby text or adding irrelevant visual details." },
      { question: "Does a generated draft prove a page is accessible?", answer: "No. Review the text alternative in the real page context and test the wider experience. A useful alt value is one part of an accessible interface, not a conformance certificate." },
    ],
    related: ["content-brief-generator", "blog-outline-generator", "faq-generator"],
    sources: [{ label: "W3C WAI: An alt decision tree", url: "https://www.w3.org/WAI/tutorials/images/decision-tree/" }],
  }),
  "prompt-improver": page("A", "llm-prompt-engineering", {
    seoTitle: "Prompt Improver: Refine an LLM Prompt | enV",
    seoDescription: "Turn a rough prompt into a clearer task with context, constraints and an expected output format. Review the revised prompt before using it.",
    intro: "Prompt Improver helps restructure an existing prompt so its task, context, constraints and requested output are easier to understand. It is a preparation step for work in a separate language-model product, not a model runner or a benchmark of the answer that follows.",
    directAnswer: "Paste the prompt you want to improve and use the revised wording as a clearer instruction for the model or workflow you plan to use next.",
    howTo: [
      "Start with the prompt you currently use, including the result you are trying to obtain.",
      "Identify missing context, the intended audience, constraints and any source material the next model should rely on.",
      "Review the revised prompt and check that it preserves your intent instead of adding new requirements.",
      "Copy the prompt into the target model, then evaluate that model's response against your original task and source facts.",
    ],
    capabilities: [
      "Reframes broad or unclear instructions into a more specific task.",
      "Makes context, constraints and output expectations easier to inspect.",
      "Provides a prompt draft that can be edited before it is used elsewhere.",
    ],
    example: {
      label: "Illustrative prompt refinement",
      input: "Write about customer support.",
      output: "Write a 150-word overview for first-time SaaS founders explaining three practical customer-support habits. Use plain language, avoid unsupported statistics, and end with a short checklist.",
    },
    limitations: [
      "It does not execute the revised prompt inside an external language model.",
      "A clearer prompt does not guarantee a correct, complete or unbiased model response.",
      "The tool cannot supply missing business facts or validate claims that were not provided.",
    ],
    processing: "Check the access and processing notice shown for the specific prompt action. Do not include confidential or personal information unless the displayed terms explicitly permit that use.",
    faqs: [
      { question: "Does Prompt Improver run the prompt?", answer: "No. It prepares revised prompt wording. Use that wording in the model or application you choose, then review the response separately." },
      { question: "What makes a prompt clearer?", answer: "A clear prompt names the task, supplies relevant context, states constraints and describes the output format or success criteria." },
      { question: "Will a better prompt guarantee a better answer?", answer: "No. The result still depends on the model, its available information, the prompt context and how the answer is checked." },
      { question: "Should I paste private information?", answer: "Only provide the information needed for the task and follow the processing and consent notice shown by the action. Avoid secrets and unnecessary personal data." },
    ],
    related: ["prompt-generator", "content-brief-generator", "rewrite-helper"],
  }),
  "content-brief-generator": page("A", "seo-content-planning", {
    seoTitle: "Content Brief Generator: Build a Content Plan | enV",
    seoDescription: "Create a structured content brief from a topic, audience and goal, with a clear editorial direction and points to verify.",
    intro: "Content Brief Generator turns a topic, intended audience and content goal into a reusable brief. Use it to align the purpose and angle of a page before drafting an outline, writing copy or assigning research.",
    directAnswer: "Provide the topic, audience and goal to produce a structured brief that states what the content should achieve and what the writer should cover.",
    howTo: [
      "Enter one specific topic rather than a broad industry label.",
      "Describe the intended reader and what they should understand or do after reading.",
      "State the content goal, then add important facts, constraints or points that must be covered.",
      "Review the resulting angle and scope. Replace assumptions with evidence and remove sections that do not serve the reader.",
      "Use the approved brief as the input for a blog outline or related content task.",
    ],
    capabilities: [
      "Organizes a supplied topic, audience and goal into a content brief.",
      "Helps clarify editorial angle, scope and points to address.",
      "Creates a planning document that can guide a separate writing process.",
    ],
    example: {
      label: "Illustrative brief input",
      input: "Topic: container gardening. Audience: apartment renters. Goal: help a beginner choose their first herb to grow.",
      output: "A beginner-focused brief about choosing one suitable herb for a small container garden, with practical selection criteria and a clear first step.",
    },
    limitations: [
      "It does not retrieve live search results, keyword volumes or competitor headings.",
      "It does not verify factual claims or establish search demand.",
      "A generated brief is a planning draft; research and editorial judgment are still required.",
    ],
    processing: "The workflow and access requirements are defined by the action currently shown on the page. Review its notice before submitting source text or other information.",
    faqs: [
      { question: "Does the brief include live keyword research?", answer: "No. The brief is generated from the topic, audience and goal supplied to the tool; it does not fetch live search-volume data or competitor pages." },
      { question: "What should a good content brief contain?", answer: "At minimum, define the topic, reader, goal, editorial angle, scope and facts that must be checked before publication." },
      { question: "Can I use a brief to create an outline?", answer: "Yes. Review and approve the brief first, then use its topic, audience, angle and confirmed points to prepare a blog outline." },
      { question: "Does a content brief guarantee rankings?", answer: "No. It organizes editorial planning. Search visibility depends on the final content, audience needs, technical conditions and many external factors." },
    ],
    related: ["blog-outline-generator", "meta-description-generator", "faq-generator"],
  }),
  "blog-outline-generator": page("A", "seo-content-planning", {
    seoTitle: "Blog Outline Generator: Structure an Article | enV",
    seoDescription: "Create a structured blog outline from a topic and audience, then add verified facts, examples and a useful reader next step.",
    intro: "Blog Outline Generator helps turn a topic and intended audience into an article structure. It gives writers a starting sequence for the opening, main sections, evidence, common questions and conclusion before they draft the full article.",
    directAnswer: "Enter the topic and audience, then refine the proposed sections so each one answers a real reader question and follows a logical order.",
    howTo: [
      "Choose a focused topic and describe the reader the article is intended to help.",
      "Set the article goal and editorial angle so the outline has a clear purpose.",
      "Add the verified facts, examples or points that the article must cover.",
      "Review the proposed headings, combine repeated sections and reorder them to match the reader's journey.",
      "Research and cite the evidence for each factual claim before turning the outline into a complete article.",
    ],
    capabilities: [
      "Builds a structured article outline from the supplied topic and audience.",
      "Provides a framework for arranging explanations, practical sections and a reader next step.",
      "Can incorporate points supplied by the writer for later verification.",
    ],
    example: {
      label: "Illustrative outline direction",
      input: "Topic: choosing herbs for a balcony. Audience: apartment renters. Goal: help a beginner start with one container.",
      output: "Opening problem → choosing a suitable herb → light and container considerations → first planting steps → common mistakes → next step.",
    },
    limitations: [
      "It does not crawl competitor pages or retrieve live search results.",
      "It cannot confirm that the outline covers every relevant question or that the article will rank.",
      "Headings and factual points require editorial review and supporting sources.",
    ],
    processing: "Review the action's current access and processing notice before submitting text. The category does not imply one shared processing method across all tools.",
    faqs: [
      { question: "Does the tool research competing articles?", answer: "No. It structures a draft from the topic and audience you provide. Research competing pages and authoritative sources separately when the assignment requires it." },
      { question: "How detailed should the topic be?", answer: "Use a topic narrow enough to identify a real reader problem. Add the audience and article goal so the outline can focus on that problem." },
      { question: "Can I publish the generated outline as an article?", answer: "An outline is a structure, not a finished article. Add accurate explanations, examples and sources, then edit it for completeness and readability." },
      { question: "Will the outline guarantee search rankings?", answer: "No. It does not measure search demand, evaluate competitors or guarantee ranking outcomes." },
    ],
    related: ["content-brief-generator", "meta-description-generator", "faq-generator"],
  }),
  "resume-bullet-generator": page("A", "workplace-career-decisions", {
    seoTitle: "Resume Bullet Generator: Turn Duties into Achievements | enV",
    seoDescription: "Turn a real job duty into a concise achievement-style resume bullet. Add genuine results and metrics before using the draft.",
    intro: "Resume Bullet Generator helps express a supplied job duty as a clearer, achievement-oriented resume bullet. It is intended to improve how real work is communicated, not to invent experience, outcomes, metrics or qualifications.",
    directAnswer: "Describe the work you actually performed, then edit the drafted bullet to include only responsibilities, actions and measurable results you can substantiate.",
    howTo: [
      "Write the duty in plain language and include the role or work context needed to understand it.",
      "Add the actions you personally took, the tools or processes involved and any verified result.",
      "Generate a draft and check that the wording accurately describes your contribution.",
      "Add numbers only when you have reliable records or another basis for the metric.",
      "Tailor the final bullet to the role you are applying for without changing the underlying facts.",
    ],
    capabilities: [
      "Reframes a supplied duty into an achievement-style bullet draft.",
      "Helps bring action and outcome wording to the front of a resume statement.",
      "Provides editable phrasing for a role-specific resume.",
    ],
    example: {
      label: "Illustrative duty and evidence-based bullet",
      input: "Duty: answered customer questions and updated order records. Verified result: handled about 30 cases each week.",
      output: "Resolved approximately 30 customer cases per week and maintained accurate order records.",
    },
    limitations: [
      "Do not invent figures, savings, performance improvements, team size or responsibilities.",
      "The tool does not verify employment history or check a resume against an employer's ATS.",
      "The result still needs to match the applicant's actual contribution and the target role.",
    ],
    processing: "Review the access and data-processing notice shown for the action before entering employment details. Avoid adding personal identifiers that are not needed to draft the bullet.",
    faqs: [
      { question: "Can it invent metrics to make a bullet stronger?", answer: "No. Metrics must reflect real, supportable results. Leave them out when you cannot verify them." },
      { question: "Does it check whether my resume passes an ATS?", answer: "No. It drafts wording for a resume bullet. It does not test an applicant-tracking system or guarantee that an employer's software will accept a resume." },
      { question: "What makes a resume bullet useful?", answer: "Use a clear action, relevant context and a real result where one exists. Keep the wording specific to the work you performed." },
      { question: "Should I use every generated phrase?", answer: "No. Keep only wording that is accurate, relevant to the role and easy to explain in an interview." },
    ],
    related: ["email-generator", "bio-generator", "rewrite-helper"],
  }),
  "faq-generator": page("A", "seo-content-planning", {
    seoTitle: "FAQ Generator: Draft Questions and Answers | enV",
    seoDescription: "Turn a topic and supplied key points into a structured FAQ draft. Check every answer against approved facts before publishing.",
    intro: "FAQ Generator organizes a topic and the key points you supply into a question-and-answer draft. It is useful for preparing customer help content, product explanations and article sections when the answers can be checked against reliable source material.",
    directAnswer: "Enter the topic and the facts or key points that should be covered. Review each question and confirm every answer against your product, policy or source documents.",
    howTo: [
      "Choose the topic and identify who will use the FAQ.",
      "List the key facts, policies or product details that are approved for inclusion.",
      "Generate the FAQ draft and check that each question reflects a genuine reader concern.",
      "Replace missing or placeholder answers with verified information; remove questions that are irrelevant or repetitive.",
      "Publish the final FAQ where readers can find it and keep it updated when the underlying facts change.",
    ],
    capabilities: [
      "Turns a topic and supplied key points into question-and-answer content.",
      "Helps organize repeated reader questions into a scannable structure.",
      "Supports drafting for product, service and informational pages.",
    ],
    example: {
      label: "Illustrative source point and FAQ draft",
      input: "Key point: orders are dispatched on business days after payment confirmation.",
      output: "Q: When is an order dispatched? A: Orders are dispatched on business days after payment has been confirmed.",
    },
    limitations: [
      "Answers must be checked against approved product facts, policies or authoritative sources.",
      "The tool does not guarantee that every question a reader may ask has been covered.",
      "Google Search no longer displays FAQ rich results for ordinary sites; an FAQ can still help readers, but should not be written on the promise of a Google FAQ dropdown.",
    ],
    processing: "Use the processing and access notice shown by the current action. Do not submit confidential customer information or unapproved internal policy details.",
    faqs: [
      { question: "Does FAQ Generator verify the answers?", answer: "No. It helps arrange supplied points into a Q&A draft. Check each answer against the current product, policy or authoritative source before publishing." },
      { question: "Will an FAQ page receive a Google FAQ rich result?", answer: "Do not expect that result. Google removed FAQ rich results from Search beginning May 7, 2026. A well-written FAQ can still answer readers' questions and support page clarity." },
      { question: "Should every question be answered automatically?", answer: "Only publish an answer when it is supported by verified information. Leave uncertain items for review rather than treating a generated response as evidence." },
      { question: "Where should I use the finished FAQ?", answer: "Place relevant questions near the product, service or article they explain, and keep answers aligned with the latest approved information." },
    ],
    related: ["content-brief-generator", "blog-outline-generator", "meta-description-generator"],
    sources: [{ label: "Google Search Central: Search updates", url: "https://developers.google.com/search/updates" }],
  }),
  "prompt-generator": page("A", "llm-prompt-engineering", {
    seoTitle: "Prompt Generator: Create Structured LLM Prompts | enV",
    seoDescription: "Draft a structured LLM prompt from a task description, with room to define context, constraints and the expected response.",
    intro: "Prompt Generator helps turn a short task description into a more structured prompt. Use it to make the intended task, relevant context and expected output easier to communicate to a separate language-model application.",
    directAnswer: "Describe the task you want another model to perform, then review the generated prompt and add the context and constraints that model will need.",
    howTo: [
      "Describe the task in a sentence and identify the intended audience or user.",
      "Add the source material, constraints and facts the next model should follow.",
      "Choose or refine the required response format, length and tone.",
      "Review the prompt for missing context, ambiguous instructions and unsupported assumptions.",
      "Use the prompt in your chosen model and validate its response independently.",
    ],
    capabilities: [
      "Creates a structured prompt draft from a supplied task.",
      "Helps clarify context, instructions and expected output.",
      "Provides editable wording that can be used in a separate model workflow.",
    ],
    example: {
      label: "Illustrative task and structured prompt",
      input: "Task: explain a monthly budget to a teenager.",
      output: "Explain the parts of a monthly budget to a teenager using plain language. Include income, fixed costs, variable costs and savings. Give one clearly labelled fictional example and finish with three review questions.",
    },
    limitations: [
      "It does not execute the generated prompt or select a model for you.",
      "A prompt does not guarantee the factual accuracy or suitability of the next model's response.",
      "The prompt may need to be adapted for the target model, available tools and task.",
    ],
    processing: "Check the access and processing notice shown by the current action. Include only the task context necessary for the prompt you are preparing.",
    faqs: [
      { question: "Does Prompt Generator run an LLM?", answer: "It prepares prompt wording. The prompt is intended for use in a separate model or application." },
      { question: "What should I include in a prompt?", answer: "State the task, context, constraints, source material and the form of the response you need." },
      { question: "Can I use the prompt with any model?", answer: "You can adapt the wording for different models, but syntax, context limits and available capabilities vary. Check the target product's requirements." },
      { question: "Does a structured prompt guarantee correct output?", answer: "No. Review the generated answer against reliable evidence and the requirements of the task." },
    ],
    related: ["prompt-improver", "content-brief-generator", "rewrite-helper"],
  }),
  "meta-description-generator": page("A", "seo-content-planning", {
    seoTitle: "Meta Description Generator: Draft Search Snippets | enV",
    seoDescription: "Draft a concise meta description from a page summary. Keep it accurate and useful, knowing search engines may generate a different snippet.",
    intro: "Meta Description Generator turns a page summary into a concise description draft for the page's metadata. The description should accurately represent the page and give a searcher a useful reason to choose it, without adding promises the page does not fulfil.",
    directAnswer: "Summarize the page's actual purpose and key value, then use the generated description as an editable draft for the page's meta description.",
    howTo: [
      "Summarize what the page contains and who it is intended to help.",
      "Include the main subject and the most useful distinction or outcome supported by the page.",
      "Generate a description and check that every statement is accurate.",
      "Remove repeated keywords, exaggerated promises and details that do not appear on the page.",
      "Add the approved description to the page metadata and inspect how search engines present the page over time.",
    ],
    capabilities: [
      "Drafts a search description from a supplied page summary.",
      "Helps focus the snippet on the page's subject and reader value.",
      "Produces wording that can be edited before adding it to page metadata.",
    ],
    example: {
      label: "Illustrative page summary and description",
      input: "Page: a guide to choosing a first herb for a small balcony garden.",
      output: "Learn how to choose a beginner-friendly herb for a small balcony, with practical tips on light, containers and getting started.",
    },
    limitations: [
      "Search engines may generate a different snippet from page content.",
      "The tool does not retrieve live search results, measure ranking potential or guarantee that a description will be displayed.",
      "The description must match visible page content and should not contain unsupported product claims.",
    ],
    processing: "Review the processing and access notice shown by the action before submitting page text. Use a public-facing summary where possible rather than confidential drafts.",
    faqs: [
      { question: "Will Google always show my meta description?", answer: "No. Search engines may select a different snippet from the page when it better matches a particular query." },
      { question: "What should a meta description say?", answer: "Describe the page accurately, identify its main subject and communicate a useful distinction for the intended reader." },
      { question: "Should I repeat the same keyword several times?", answer: "No. Keep the description natural and specific. Repetition does not make an inaccurate or unhelpful snippet better." },
      { question: "Does this tool guarantee ranking improvements?", answer: "No. It drafts metadata text. It does not evaluate search competition or guarantee clicks, indexing or ranking changes." },
    ],
    related: ["content-brief-generator", "blog-outline-generator", "faq-generator"],
  }),
  "meeting-action-items": page("B", "workplace-career-decisions", {
    seoTitle: "Meeting Action Item Formatter | enV",
    seoDescription: "Turn rough meeting notes into a structured action list with owners, actions, due dates and priorities for review.",
    intro: "Meeting Action Item Formatter organizes rough action notes into a list that is easier to assign and follow up. A consistent structure makes missing owners and dates visible instead of hiding them in an unstructured paragraph.",
    directAnswer: "Provide action notes, preferably using Owner | Action | Due date | Priority, and review each row with the people responsible.",
    howTo: ["Enter one action per line.", "Where possible, use Owner | Action | Due date | Priority.", "Review any missing owner or date and confirm it with the team.", "Share the approved action list and update status separately as work progresses."],
    capabilities: ["Formats meeting action notes into structured entries.", "Keeps owner, action, due date and priority fields distinct.", "Leaves status unassigned rather than inferring completion."],
    example: { label: "Illustrative action note", input: "Sam | Draft launch brief | Friday | High", output: "Owner: Sam · Action: Draft launch brief · Due: Friday · Priority: High" },
    limitations: ["It does not know who accepted an action unless the note says so.", "It does not infer progress or completion status.", "Owners and deadlines must be confirmed with the team."],
    processing: "Review the current action's access and processing notice before entering meeting notes. Remove confidential details that are not needed to structure the tasks.",
    faqs: [
      { question: "Can it assign owners automatically?", answer: "Only owners included in the notes can be carried into the formatted action list. Confirm ownership with the people involved." },
      { question: "Does it track task status?", answer: "No. Status is not inferred from the notes; update progress in the team's task system." },
    ],
    related: ["ai-meeting-agenda-generator", "email-generator", "pros-cons-generator"],
  }),
  "feature-benefit-generator": page("B", "ecommerce-conversion-copy", {
    seoTitle: "Feature to Benefit Converter | enV",
    seoDescription: "Turn supplied product features into customer-facing benefit drafts, with evidence prompts to keep claims supportable.",
    intro: "Feature To Benefit Converter helps explain why a product feature matters to a customer. It pairs a supplied feature with the customer outcome you provide, while keeping the need for evidence visible.",
    directAnswer: "List a product feature and the real outcome it creates for the customer. Review the wording and support the resulting claim with product evidence.",
    howTo: ["Enter the product or service and intended audience.", "List one feature per line.", "Add the actual customer outcome for each feature in the same order.", "Check that each benefit is supported by evidence before publishing."],
    capabilities: ["Pairs product features with supplied customer outcomes.", "Makes gaps visible when an outcome has not been provided.", "Prompts the writer to add evidence for customer-facing claims."],
    example: { label: "Illustrative feature/outcome pair", input: "Feature: shared project workspace. Actual outcome: everyone works from the same project view.", output: "Feature: Shared project workspace · Customer outcome: Everyone works from the same project view · Evidence: add a verified product example." },
    limitations: ["A feature does not automatically prove a customer benefit.", "The tool does not measure customer outcomes or verify product performance.", "Do not publish unsupported claims or guaranteed results."],
    processing: "Check the access and processing notice displayed by the action before submitting product information.",
    faqs: [
      { question: "What is the difference between a feature and a benefit?", answer: "A feature describes what a product includes or does. A benefit describes the relevant customer outcome, which should be supported by evidence." },
      { question: "Can it invent customer results?", answer: "Do not treat generated wording as proof. Supply and verify the actual outcome before publishing a claim." },
    ],
    related: ["product-description-generator", "product-title-generator", "call-to-action-generator"],
  }),
  "ai-meeting-agenda-generator": page("B", "workplace-career-decisions", {
    seoTitle: "AI Meeting Agenda Generator | enV",
    seoDescription: "Build a focused meeting agenda from a goal, duration and discussion topics, with time allocated across the items.",
    intro: "AI Meeting Agenda Generator structures a meeting around a stated goal and a list of topics. It helps turn a broad meeting intention into an ordered agenda with a time allocation that participants can review.",
    directAnswer: "Enter the meeting goal, planned duration and topics. Review the proposed time for each topic and adjust the agenda to match the meeting's real priorities.",
    howTo: ["State the decision or outcome the meeting should achieve.", "Enter the planned duration in minutes.", "Add one discussion topic per line.", "Review the time allocation and reserve time for decisions, owners and next steps."],
    capabilities: ["Creates an ordered agenda from a goal and topics.", "Allocates the requested duration across the listed topics.", "Includes a closing check for decisions, owners and deadlines."],
    example: { label: "Illustrative agenda request", input: "Goal: choose a launch date. Duration: 30 minutes. Topics: progress; decision.", output: "Progress — 15 min · Decision — 15 min · Close — confirm owners and next steps." },
    limitations: ["Time allocation is a planning suggestion, not a prediction of discussion length.", "It does not know participant availability or calendar conflicts.", "The meeting owner should adjust the agenda to the real discussion."],
    processing: "Review the action's current access and processing notice before submitting meeting details.",
    faqs: [
      { question: "How is the meeting time divided?", answer: "The workflow distributes the requested duration across the topics entered. Review the proposed split and change it when a topic needs more time." },
      { question: "Does it schedule the meeting?", answer: "No. It prepares an agenda; it does not create a calendar invitation or check participant availability." },
    ],
    related: ["meeting-action-items", "email-generator", "pros-cons-generator"],
  }),
  "pros-cons-generator": page("B", "workplace-career-decisions", {
    seoTitle: "Pros and Cons Generator: Structure a Decision | enV",
    seoDescription: "Create a neutral decision worksheet from supplied advantages, risks and criteria, keeping assumptions separate from evidence.",
    intro: "Pros And Cons Generator turns a decision topic into a neutral worksheet. It gives supplied advantages, risks and decision criteria separate places so a comparison is easier to inspect.",
    directAnswer: "Describe the decision, list known upsides and risks, and define the criteria that matter. Use the worksheet to organize your thinking rather than to delegate the decision.",
    howTo: ["Name the options or decision being considered.", "List observed upsides and expected benefits.", "Add known risks, costs and trade-offs.", "Write the criteria that would make one option more suitable.", "Separate measured evidence from assumptions before deciding."],
    capabilities: ["Structures supplied advantages and risks into separate sections.", "Includes decision criteria for comparison.", "Flags blank sections so an empty list is not mistaken for proof that no risks exist."],
    example: { label: "Illustrative decision inputs", input: "Decision: launch now or wait. Upside: reach early users. Risk: support load may increase. Criterion: weekly active use.", output: "Upside to verify: reach early users · Risk to check: support load may increase · Criterion: weekly active use." },
    limitations: ["It does not know the full context or relative importance of each criterion.", "It does not make a recommendation based on verified evidence.", "Use relevant professional judgment for consequential decisions."],
    processing: "Review the current action's access and processing notice before entering decision notes or business information.",
    faqs: [
      { question: "Does it choose the best option?", answer: "No. It organizes the factors you supply. You must weigh the evidence, assumptions and trade-offs." },
      { question: "What if I have no risks to list?", answer: "Do not assume that a blank section means there are no risks. Identify what still needs checking before making the decision." },
    ],
    related: ["ai-meeting-agenda-generator", "meeting-action-items", "content-brief-generator"],
  }),
  "youtube-title-helper": page("B", "social-video-packaging", {
    seoTitle: "YouTube Title Helper: Draft Video Titles | enV",
    seoDescription: "Create YouTube title options from a topic and angle, then check each title against the actual video and platform requirements.",
    intro: "YouTube Title Helper produces title options from a video topic and angle. Use the suggestions to explore different ways to describe the video, then choose wording that accurately reflects what viewers will find.",
    directAnswer: "Enter the topic, audience, keyword or video angle requested by the form, then review the title candidates and their character lengths.",
    howTo: ["Describe the video topic and intended audience.", "Add the primary keyword or specific video angle when relevant.", "Generate title options and compare their wording.", "Confirm that the selected title accurately represents the video and stays within YouTube's title-length requirements."],
    capabilities: ["Produces title candidates from a supplied topic.", "The tool record identifies template-based suggestions and an optional AI-assisted action.", "The title workflow checks candidates against a 100-character limit."],
    example: { label: "Illustrative topic and title idea", input: "Topic: learning SQL. Audience: analysts. Angle: practical reporting guide.", output: "Learning SQL for Analysts: A Practical Reporting Guide" },
    limitations: ["A character limit does not guarantee that a title will perform well.", "The tool does not analyse audience retention or forecast views.", "Avoid misleading titles that promise content the video does not contain."],
    processing: "Template-based title suggestions are documented for this tool, with optional AI assistance exposed separately. Follow the access and consent notice shown for the action you choose.",
    faqs: [
      { question: "Does the helper guarantee more views?", answer: "No. It drafts title options. Audience interest, video quality, relevance and distribution affect performance." },
      { question: "How long can a YouTube title be?", answer: "The workflow caps its suggested titles at 100 characters. Check YouTube's current creator guidance before publishing." },
    ],
    related: ["youtube-description-helper", "tiktok-caption-helper", "social-hook-generator"],
  }),
  "product-title-generator": page("B", "ecommerce-conversion-copy", {
    seoTitle: "Product Title Generator: Draft Product Names | enV",
    seoDescription: "Create product title variations from a product topic, benefit, audience and primary keyword.",
    intro: "Product Title Generator creates title variations from a product or topic and the details supplied with it. Use it to explore clearer product naming options, then check that the final wording identifies the actual item.",
    directAnswer: "Enter the product subject, primary keyword, target customer and a specific benefit where available. Review the options for clarity and accuracy.",
    howTo: ["Describe the product or item.", "Add the primary keyword and intended customer if the form provides those fields.", "Supply a specific product benefit that is supported by the product facts.", "Generate title options and remove wording that exaggerates or misidentifies the product."],
    capabilities: ["Creates product title variations from supplied information.", "Can use a keyword, benefit and customer context where those fields are provided.", "Produces editable options for a product listing or catalogue."],
    example: { label: "Illustrative product title input", input: "Product: daily planner. Benefit: organize a calmer day. Audience: remote teams.", output: "Daily Planner — Organize a Calmer Day" },
    limitations: ["It does not check stock, prices, product feeds or marketplace requirements.", "Do not claim product capabilities that are not present in the source information.", "Search or marketplace performance is not guaranteed."],
    processing: "Review the access and processing notice for the selected action before submitting product information.",
    faqs: [
      { question: "What information should I provide?", answer: "Start with the product name or type, then add a real benefit, audience or keyword where relevant." },
      { question: "Can I publish any generated title?", answer: "No. Confirm that each title describes the actual product and complies with the destination marketplace's rules." },
    ],
    related: ["product-description-generator", "feature-benefit-generator", "ad-copy-generator"],
  }),
  "youtube-description-helper": page("B", "social-video-packaging", {
    seoTitle: "YouTube Description Helper: Draft Video Details | enV",
    seoDescription: "Structure a YouTube video description from its topic, audience, key points, chapters, links and viewer next step.",
    intro: "YouTube Description Helper organizes supplied video details into a description draft. It can structure learning points, chapter timestamps, resource links and a viewer next step so the finished description is easier to review.",
    directAnswer: "Enter the video topic and audience, then add key points, optional chapters, links and a clear next step from the viewer.",
    howTo: ["Describe the video topic and intended audience.", "Add the points the video actually covers.", "Include chapter timestamps only when they match the published video.", "Add verified resource links and a relevant viewer action.", "Review every fact, time and link before publishing."],
    capabilities: ["Creates a description structure from supplied video details.", "Can include points, chapters, resource links and a viewer next step.", "Keeps the final copy editable before publication."],
    example: { label: "Illustrative description outline", input: "Topic: urban gardening. Points: tools; planning. Chapter: 0:00 Introduction. Link: a verified growing guide.", output: "Opening summary · What you'll learn · Chapters · Links and resources · Next step." },
    limitations: ["It does not inspect the video to verify the description or timestamps.", "Links and factual statements must be checked by the publisher.", "A description draft does not guarantee search or recommendation placement."],
    processing: "Check the current access and processing notice before submitting unpublished video details or resource information.",
    faqs: [
      { question: "Does the tool create chapter timestamps from the video?", answer: "No. Add timestamps that you have checked against the finished video; the helper can include the details you supply." },
      { question: "Can I use generated links without checking them?", answer: "No. Verify each URL and confirm that the resource is appropriate and available before publishing." },
    ],
    related: ["youtube-title-helper", "caption-generator", "social-hook-generator"],
  }),
  "social-hook-generator": page("B", "social-video-packaging", {
    seoTitle: "Social Hook Generator: Draft Opening Lines | enV",
    seoDescription: "Create opening-line ideas for short-form content, then check that each hook matches the message and audience.",
    intro: "Social Hook Generator focuses on the opening line of short-form content. A useful hook gives the audience a clear reason to continue without misrepresenting the point of the post or video.",
    directAnswer: "Use the tool to explore opening hooks for a supplied content topic, then edit the strongest option so it accurately introduces the message.",
    howTo: ["Start with the main point the post or video will deliver.", "Enter the topic and any audience or tone details requested by the form.", "Generate opening-line ideas.", "Choose wording that creates interest without using a false claim or misleading promise."],
    capabilities: ["Creates short-form content opening hooks from a topic.", "Provides alternative ways to introduce the same central message.", "Supports editing before a post or video is published."],
    limitations: ["The tool does not measure engagement or predict reach.", "Do not use a hook that promises content the post or video does not provide.", "Check platform, audience and brand requirements before publishing."],
    processing: "Follow the access and processing notice shown by the selected action before entering draft or campaign information.",
    faqs: [
      { question: "What is a social hook?", answer: "It is the opening line or idea intended to orient an audience and encourage them to continue with the content." },
      { question: "Should a hook use a surprising claim?", answer: "Only when the claim is accurate and supported by what follows. Avoid misleading or exaggerated openings." },
    ],
    related: ["caption-generator", "tiktok-caption-helper", "youtube-title-helper"],
  }),
  "rewrite-helper": page("B", "text-transformation", {
    seoTitle: "Rewrite Helper: Refine Supplied Text | enV",
    seoDescription: "Rewrite supplied wording into a chosen tone while preserving the meaning you intend to communicate.",
    intro: "Rewrite Helper reshapes wording you provide into a different tone or phrasing. It is intended to help with clarity and style while leaving the original meaning and facts for you to verify.",
    directAnswer: "Paste the text you want to revise, choose the tone or style available in the form, then compare the rewritten draft with the original.",
    howTo: ["Paste the passage you want to rewrite.", "Choose a tone or style that suits the intended reader.", "Generate the revised wording.", "Check that names, dates, conditions and factual meaning have not changed."],
    capabilities: ["Rephrases supplied text using template-based rewriting.", "Supports tone-oriented editing.", "Provides an editable draft for further review."],
    limitations: ["A rewrite can change nuance or omit important conditions.", "It does not fact-check the source text.", "Check quotations, specialist wording and required legal or policy terms against the original."],
    processing: "The documented rewrite workflow uses template-based transformations. Read the current page's access notice before submitting text, especially where it contains private or sensitive information.",
    faqs: [
      { question: "Will rewriting preserve every detail?", answer: "Not automatically. Compare the result with the source and restore any important detail or qualification that changed." },
      { question: "Can the rewritten text be published immediately?", answer: "Review accuracy, tone, rights and intended meaning before using it in a public or consequential setting." },
    ],
    related: ["shorten-helper", "expand-helper", "prompt-improver"],
  }),
  "call-to-action-generator": page("B", "ecommerce-conversion-copy", {
    seoTitle: "Call to Action Generator: Draft CTA Copy | enV",
    seoDescription: "Create concise calls to action for a product or post using a specific requested action and supportable benefit.",
    intro: "Call To Action Generator creates concise wording that asks a reader to take a next step. The strongest call to action tells the reader what to do and avoids promising a benefit that the product or page cannot support.",
    directAnswer: "Provide the topic and action you want the reader to take, then add a specific benefit only when it is accurate and supportable.",
    howTo: ["Describe the product, service or content.", "Enter the action the reader should take.", "Add a concrete benefit only when the page or product supports it.", "Review the variations for clarity, accuracy and fit with the destination."],
    capabilities: ["Creates short CTA variations.", "Uses the requested action and any supplied benefit.", "Prompts caution where a specific benefit has not been provided."],
    limitations: ["It does not measure conversion rate or run an experiment.", "A CTA cannot compensate for an unclear offer or broken destination.", "Do not make unsupported outcome or urgency claims."],
    processing: "Review the access and processing notice shown by the selected action before entering campaign or product details.",
    faqs: [
      { question: "What makes a CTA clear?", answer: "Use a specific action verb and make the next step easy to understand." },
      { question: "Should a CTA promise a result?", answer: "Only state a benefit when it is real, relevant and supported by the product or page." },
    ],
    related: ["product-title-generator", "product-description-generator", "ad-copy-generator"],
  }),
  "product-description-generator": page("B", "ecommerce-conversion-copy", {
    seoTitle: "Product Description Generator: Draft Product Copy | enV",
    seoDescription: "Draft product descriptions from a product name and supplied features, then verify every detail before publishing.",
    intro: "Product Description Generator helps turn a product name and its supplied features into readable product copy. The description should communicate the actual item clearly and avoid adding technical details, guarantees or outcomes that were not provided.",
    directAnswer: "Enter the product name and verified features, then review the description line by line against the product's actual specifications.",
    howTo: ["Enter the product name or type.", "List the features and relevant product details that have been confirmed.", "Generate a draft and check that it describes the same item.", "Remove any unsupported performance, compatibility, material, warranty or delivery claim."],
    capabilities: ["Creates product copy from a name and supplied features.", "Organizes feature details into customer-facing wording.", "Provides a draft that can be edited for a product page or catalogue."],
    limitations: ["It does not connect to a store or retrieve live product data.", "It cannot verify specifications, availability, pricing or warranties.", "Use only claims supported by current product information."],
    processing: "Check the access and processing notice for the selected action before submitting non-public product details.",
    faqs: [
      { question: "Does the tool import product data from my store?", answer: "No store connection is documented for this workflow. Provide the product facts you want used and verify them before publication." },
      { question: "Can I use generated copy as the product specification?", answer: "No. Confirm all specifications, compatibility and claims from the authoritative product information." },
    ],
    related: ["product-title-generator", "feature-benefit-generator", "call-to-action-generator"],
  }),
  "ad-copy-generator": page("B", "ecommerce-conversion-copy", {
    seoTitle: "Ad Copy Generator: Create Short Ad Variations | enV",
    seoDescription: "Create short template-based advertising copy variations from a product or campaign topic and review each claim before use.",
    intro: "Ad Copy Generator creates short advertising copy variations to help shape a campaign message. The output is a starting draft: the offer, audience, product claims and destination still need to be checked by the advertiser.",
    directAnswer: "Enter the product or campaign topic, review the available copy variations and keep only messages that accurately describe the offer.",
    howTo: ["Define the product or offer being promoted.", "Identify the audience and the main message the ad should communicate.", "Generate short copy variations using the fields available on the page.", "Check every claim, offer condition and destination before using the copy in a campaign."],
    capabilities: ["Creates short template-based advertising copy variations.", "Helps explore different ways to phrase a campaign message.", "Provides editable copy for review before placement."],
    limitations: ["It does not launch ads, connect to an advertising account or measure campaign performance.", "It cannot verify an offer, price, claim or required disclosure.", "Check platform policy and applicable advertising rules before publishing."],
    processing: "The documented ad-copy workflow is template-based. Follow the access notice shown by the current action and avoid entering confidential campaign data unnecessarily.",
    faqs: [
      { question: "Does it publish or manage ads?", answer: "No. It prepares short copy variations; campaign setup and measurement happen separately." },
      { question: "Can it create performance claims?", answer: "Only use claims that you can substantiate. Verify the offer, evidence and required disclosures before an ad goes live." },
    ],
    related: ["call-to-action-generator", "product-description-generator", "social-hook-generator"],
  }),
  "email-generator": page("B", "workplace-career-decisions", {
    seoTitle: "Email Draft Generator: Turn Points into an Email | enV",
    seoDescription: "Turn an email purpose and supplied points into a short draft that you can review and personalize before sending.",
    intro: "Email Draft Generator turns a purpose and a set of points into a short email draft. It helps organize the message, but the sender remains responsible for its accuracy, recipient, tone and any commitments it contains.",
    directAnswer: "State why you are writing and list the points the recipient needs to know. Review the resulting draft and personalize it before sending.",
    howTo: ["Enter the purpose of the email.", "List the facts, requests or decisions the recipient needs to see.", "Generate the draft and check the subject and opening against the purpose.", "Confirm names, dates, links and commitments before sending."],
    capabilities: ["Creates a short email draft from a purpose and supplied points.", "Helps arrange information into a readable message.", "Provides editable wording for a later send step."],
    limitations: ["It does not send the email or verify recipient addresses.", "It cannot confirm whether a promise or deadline is authorized.", "Personalize the draft and check all facts before sending."],
    processing: "Review the access and data-processing notice before submitting message content. Do not include credentials or unnecessary personal information.",
    faqs: [
      { question: "Does Email Draft Generator send messages?", answer: "No. It prepares wording for review; sending takes place in your email application." },
      { question: "Can I paste a confidential email thread?", answer: "Only provide information permitted by the action's current processing and access notice. Remove unnecessary sensitive details." },
    ],
    related: ["rewrite-helper", "bio-generator", "meeting-action-items"],
  }),
  "bio-generator": page("B", "ideation-headlines", {
    seoTitle: "Bio Generator: Draft a Short Professional Bio | enV",
    seoDescription: "Draft a short bio from a role and tone, then verify that every detail reflects the person being described.",
    intro: "Bio Generator helps prepare a short introduction from a role and selected tone. It can provide a starting structure for a profile, portfolio or social account, but the facts and personal voice must come from the person described.",
    directAnswer: "Supply the role or identity details requested by the form, choose the intended tone and edit the draft to match the person's real experience.",
    howTo: ["Identify where the bio will appear and who will read it.", "Enter the person's real role, focus or relevant details.", "Choose a suitable tone and generate a draft.", "Remove invented achievements and confirm names, affiliations and qualifications."],
    capabilities: ["Creates short bios from a role and tone.", "Provides a starting point for profile or introduction copy.", "Supports editing for the intended platform and audience."],
    limitations: ["It does not verify a person's identity, employment or credentials.", "Do not present invented qualifications or achievements as facts.", "Check platform length and style requirements before publishing."],
    processing: "Follow the access and processing notice shown for the selected action. Provide only the personal details needed for the bio.",
    faqs: [
      { question: "Can I use the bio for a professional profile?", answer: "Yes, after verifying every role, skill, qualification and achievement and adapting the wording to the destination." },
      { question: "Does it verify profile details?", answer: "No. The person or publisher must confirm that the details are true and current." },
    ],
    related: ["resume-bullet-generator", "caption-generator", "email-generator"],
  }),
  "caption-generator": page("B", "social-video-packaging", {
    seoTitle: "Caption Generator: Draft Social Media Captions | enV",
    seoDescription: "Create social caption drafts from a topic and intended audience, then review the message and platform fit before publishing.",
    intro: "Caption Generator helps prepare social post wording from a supplied topic. Review the message for audience fit and make sure it reflects the actual image, video, announcement or offer being published.",
    directAnswer: "Enter the subject and the details requested by the form, then compare the caption drafts and edit the selected version for the destination platform.",
    howTo: ["Describe the post topic and intended audience.", "Choose the tone and options available in the form.", "Generate caption ideas and select the version that fits the content.", "Check claims, tags, links and platform-specific requirements before posting."],
    capabilities: ["Creates social caption drafts from a topic.", "Supports a starting message that can be edited for a platform.", "Helps organize short-form post copy."],
    limitations: ["It does not publish posts or measure engagement.", "The caption must match the actual media and message.", "Platform character, hashtag and disclosure rules may change."],
    processing: "Review the current action's access and processing notice before submitting campaign or audience information.",
    faqs: [
      { question: "Does it publish captions to social platforms?", answer: "No. It prepares text for you to review and use in the platform's publishing workflow." },
      { question: "Should every caption include hashtags?", answer: "Use tags only when they are relevant and allowed by the platform and the post's purpose." },
    ],
    related: ["social-hook-generator", "tiktok-caption-helper", "youtube-description-helper"],
  }),
  "shorten-helper": page("C", "text-transformation", {
    seoTitle: "Shorten Text Helper: Make Supplied Text More Concise | enV",
    seoDescription: "Create a shorter version of supplied text using a target length, then review what was retained or removed.",
    intro: "Shorten Text Helper reduces supplied wording to a more concise draft. Use it when you need a shorter passage, but check the result carefully because removing words can also remove qualifications or context.",
    directAnswer: "Paste the text, set the requested target length and review the shortened result against the original.",
    howTo: ["Paste the passage you want to shorten.", "Set a target word count where the form offers that option.", "Generate the shorter version.", "Compare it with the original and restore any essential conditions or meaning."],
    capabilities: ["Creates a concise version of supplied text.", "Uses a target word count and sentence boundaries in the documented workflow.", "Keeps the result available for further editing."],
    limitations: ["Shortening can remove nuance, caveats or important context.", "It does not decide which legal, technical or safety details are essential.", "Always compare the result with the original before using it."],
    processing: "The current implementation uses a deterministic text-shortening operation. Check the access prompt shown by enV before running the action.",
    faqs: [
      { question: "Will the shortened text keep every important detail?", answer: "Not automatically. Compare it with the original and restore qualifications or conditions that are required for accuracy." },
      { question: "Can I use it for legal or technical text?", answer: "Treat the output as an editing draft. Have the relevant expert review any wording where a small change could alter meaning." },
    ],
    related: ["rewrite-helper", "expand-helper", "email-generator"],
  }),
  "expand-helper": page("C", "text-transformation", {
    seoTitle: "Expand Text Helper: Develop Short Notes into a Draft | enV",
    seoDescription: "Turn short notes into a fuller structured draft using context, examples and next steps supplied by the writer.",
    intro: "Expand Text Helper gives short notes a fuller structure by organizing context, supporting detail and a next step. It works best when you supply the facts and examples that should appear in the expanded draft.",
    directAnswer: "Enter the notes, add the context and supporting example you want included, then replace any prompts that still need real information.",
    howTo: ["Enter the original note or short passage.", "Supply why it matters and who the draft is for.", "Add a real example or supporting detail and the next step.", "Review the result and replace every placeholder with verified information."],
    capabilities: ["Turns short notes into a fuller structured draft.", "Organizes context, audience, example and next step.", "Makes missing details visible for the writer to complete."],
    limitations: ["It does not research or verify missing facts.", "Placeholders are prompts, not evidence or finished copy.", "Do not publish bracketed instructions or invented supporting details."],
    processing: "Review the access and processing notice shown by the selected action before submitting source text.",
    faqs: [
      { question: "Does expansion add researched facts?", answer: "No. Supply the context and examples you want included, and verify every factual statement yourself." },
      { question: "What should I do with placeholders?", answer: "Replace them with real supporting details or remove the section. Do not publish a placeholder as factual content." },
    ],
    related: ["rewrite-helper", "shorten-helper", "blog-outline-generator"],
  }),
  "tiktok-caption-helper": page("C", "social-video-packaging", {
    seoTitle: "TikTok Caption Helper: Draft Short Video Captions | enV",
    seoDescription: "Draft TikTok caption variations from a topic, audience, tone, hook and call to action, then check platform fit.",
    intro: "TikTok Caption Helper prepares short caption variations around a supplied topic and opening angle. Review each option against the video itself so the caption accurately sets expectations and fits the intended audience.",
    directAnswer: "Describe the video topic, audience and tone, then add an opening angle and a call to action where the form asks for them.",
    howTo: ["Enter the video topic and intended audience.", "Choose a tone and provide an opening angle if requested.", "Add a relevant viewer action and choose how many options to create.", "Review the caption against the video and the platform's current rules."],
    capabilities: ["Creates short caption variants from a topic.", "Can use an opening hook, tone and call to action.", "Provides editable options for short-form video posts."],
    limitations: ["It does not publish videos or predict views.", "The caption must not misrepresent the video.", "Check current platform limits and disclosure requirements before posting."],
    processing: "Follow the access and processing notice shown by the selected action before submitting unpublished content details.",
    faqs: [
      { question: "Is this the same as the general Caption Generator?", answer: "It is a separate category entry with a TikTok-focused workflow. Choose the tool whose fields and intended publishing context match the content." },
      { question: "Does it check TikTok trends?", answer: "No live trend analysis is documented for this workflow. Supply a relevant topic and verify platform context separately." },
    ],
    related: ["caption-generator", "social-hook-generator", "youtube-title-helper"],
  }),
  "title-generator": page("C", "ideation-headlines", {
    seoTitle: "Title Generator: Explore Headline Options | enV",
    seoDescription: "Explore general headline options from a topic, then choose wording that accurately describes the content.",
    intro: "Title Generator provides general headline ideas from a topic. It is intended for early exploration when you want several ways to introduce a piece of content before choosing a more specific format.",
    directAnswer: "Enter the topic and review the proposed headline options, then edit the selected title to match the content and audience.",
    howTo: ["Enter the main topic.", "Provide any audience or tone details requested by the form.", "Generate headline options.", "Choose a title that accurately describes the finished content."],
    capabilities: ["Generates general headline options from a topic.", "Provides an initial set of phrasings to compare.", "Supports editing before publication."],
    limitations: ["This is a broad headline workflow and may overlap with platform-specific title tools.", "It does not measure search demand or predict engagement.", "Check the title against the content before publishing."],
    processing: "Review the access and processing notice shown by the action before submitting text.",
    faqs: [
      { question: "When should I use the general Title Generator?", answer: "Use it to explore broad headline wording. Use a platform-specific helper when the content needs that platform's particular constraints." },
      { question: "Does it check title performance?", answer: "No. It produces wording options and does not run a headline experiment or predict engagement." },
    ],
    related: ["youtube-title-helper", "social-hook-generator", "product-title-generator"],
  }),
  "idea-generator": page("C", "ideation-headlines", {
    seoTitle: "Idea Generator: Explore Topic-Based Ideas | enV",
    seoDescription: "Generate structured idea prompts from a topic and audience, then evaluate each suggestion against the real brief.",
    intro: "Idea Generator provides starting points for exploring a topic. Use its suggestions as prompts for further thinking, then assess them against the audience, available resources and purpose of the project.",
    directAnswer: "Enter a topic and the intended audience, review the suggested directions and choose only ideas that fit the actual brief.",
    howTo: ["Enter the subject you want to explore.", "Describe the audience or context where the ideas will be used.", "Generate suggestions and group similar directions.", "Select a feasible idea and validate it with research or practical testing."],
    capabilities: ["Generates structured idea prompts from a topic and audience.", "Provides starting directions for brainstorming.", "Helps organize early-stage exploration."],
    limitations: ["Suggestions are not market research or evidence of demand.", "The tool does not validate feasibility, novelty or originality.", "Check relevant constraints and sources before investing resources."],
    processing: "Review the current action's access and processing notice before submitting project or business information.",
    faqs: [
      { question: "Are generated ideas validated?", answer: "No. Treat them as brainstorming prompts and validate feasibility, originality and audience demand independently." },
      { question: "How do I choose among ideas?", answer: "Compare each idea with the objective, audience need, available resources, risks and evidence you can gather." },
    ],
    related: ["content-brief-generator", "prompt-generator", "social-hook-generator"],
  }),
};


const AI_MICRO_TOOL_INTRO_CONTEXT: Record<string, string> = {
  "seo-content-planning": "It is most useful when a page has a defined reader and purpose but still needs structured editorial material. Pair the result with source checks and the next content step rather than treating a draft as publish-ready evidence.",
  "llm-prompt-engineering": "Use it when preparing instructions for a separate model or workflow. The value is in making the task, context, constraints and requested output inspectable before the next system responds.",
  "ecommerce-conversion-copy": "Use it to explore commercial wording from real product and campaign details. Confirm specifications, compatibility, prices, claims and promotional conditions against the approved product information before publication.",
  "social-video-packaging": "Use it to prepare supporting copy for an actual post or video. Check that the opening, caption and description accurately match the media, the intended audience and the current rules of the publishing platform.",
  "workplace-career-decisions": "Use it to organize supplied responsibilities, meeting details and decisions. Confirm names, owners, dates, results and commitments with the people or records responsible for them before sharing the draft.",
  "text-transformation": "Use it when supplied wording needs a clearer structure, a different tone or a different length. Compare the result with the original so qualifications, facts and important context are not lost or added.",
  "ideation-headlines": "Use it early in a creative brief when you need several possible directions. Select ideas that fit the real audience and brief, then check originality, accuracy and brand fit before using them."
};

const AI_MICRO_TOOL_HOWTO_ADDENDUM =
  "Before generating, check each field label and example placeholder, then provide only details relevant to the task. After generation, compare the result with the original input, correct unsupported additions, and remove placeholder text before copying, exporting or publishing. Where an audience, platform or format matters, validate the draft against its current requirements.";

const AI_MICRO_TOOL_CAPABILITY_ADDENDUM = [
  "Uses the fields exposed for this task to organize the supplied subject, audience, tone, constraints or source material.",
  "Keeps the requested output type distinct from other drafting tasks rather than treating every brief as the same format.",
  "Allows you to inspect and edit the resulting wording before moving it into a document, page or other workflow.",
  "Makes the draft easier to compare with the source notes, intended audience and next step.",
  "Supports a repeatable handoff by keeping the chosen output aligned with the original task and its stated constraints.",
];

const AI_MICRO_TOOL_LIMITATION_ADDENDUM = [
  "A polished draft is not validation: independently verify names, dates, figures, citations, rights, product specifications, platform rules and accessibility requirements that matter to the task.",
  "Do not use placeholder values or inferred claims as facts; replace them with information confirmed from the original source or remove them before reuse.",
];

const AI_MICRO_TOOL_USE_CASES: Record<string, readonly string[]> = {
  "seo-content-planning": [
    "An editor has a confirmed topic and audience but needs a clearer brief before delegating research or drafting.",
    "A writer needs to turn an approved brief into a logical article outline and identify which claims still need reliable sources.",
    "A site owner wants draft FAQ questions or a page description that can be checked against the finished page before publishing.",
  ],
  "llm-prompt-engineering": [
    "A team member has a broad instruction and wants to specify the task, source context, constraints and required response format.",
    "A student or analyst needs a reusable prompt for a recurring task and wants to inspect assumptions before passing it to another model.",
    "A developer is preparing a prompt for a separate coding or analysis workflow and needs the request to be easier to test.",
  ],
  "ecommerce-conversion-copy": [
    "A merchant is preparing a first draft from confirmed product features and needs to check every specification before it reaches a product page.",
    "A campaign owner wants alternative ad or call-to-action wording that can be reviewed against the actual offer and its conditions.",
    "A catalogue editor needs a clearer product title or feature-to-benefit explanation for a specific audience and channel.",
  ],
  "social-video-packaging": [
    "A creator has finished a video and needs title, caption or description options that accurately represent its subject and content.",
    "A social manager wants to adapt an opening hook to a campaign while keeping the claim consistent with the post itself.",
    "A publisher is preparing several assets and needs a consistent set of supporting copy before checking platform-specific limits.",
  ],
  "workplace-career-decisions": [
    "A job seeker wants to express a real responsibility more clearly and needs to confirm every metric and achievement before adding it to a CV.",
    "A facilitator is preparing a meeting and needs a time-boxed agenda that can be checked with participants before it is shared.",
    "A team is organizing follow-up notes or comparing options and needs owners, dates, assumptions and unresolved questions made explicit.",
  ],
  "text-transformation": [
    "A writer needs to tighten a long passage without removing essential caveats, quantities or conditions.",
    "A colleague wants to restructure rough notes into a fuller draft while supplying the facts and examples that must remain accurate.",
    "An editor needs alternative wording for a specific audience while preserving the original meaning and any required qualifications.",
  ],
  "ideation-headlines": [
    "A creator needs starting points for a headline before choosing a format-specific title tool.",
    "A small team is exploring possible content directions and wants ideas to compare against an approved brief.",
    "A writer needs to move from a broad subject to a shortlist of concepts that can be researched and developed further.",
  ],
};

const AI_MICRO_TOOL_CATEGORY_LINKS: Record<string, readonly AiMicroToolCategoryLink[]> = {
  "seo-content-planning": [
    { label: "Marketing tools", href: "/tools/marketing" },
    { label: "Personal Utilities", href: "/tools/personal" },
  ],
  "llm-prompt-engineering": [
    { label: "Developer tools", href: "/tools/developer" },
    { label: "Productivity tools", href: "/tools/productivity" },
  ],
  "ecommerce-conversion-copy": [
    { label: "E-commerce tools", href: "/tools/ecommerce" },
    { label: "Marketing tools", href: "/tools/marketing" },
  ],
  "social-video-packaging": [
    { label: "Social media tools", href: "/tools/social" },
    { label: "Creators & music tools", href: "/tools/creators" },
  ],
  "workplace-career-decisions": [
    { label: "Career tools", href: "/tools/career" },
    { label: "Productivity tools", href: "/tools/productivity" },
  ],
  "text-transformation": [
    { label: "Text tools", href: "/tools/text" },
    { label: "Personal Utilities", href: "/tools/personal" },
  ],
  "ideation-headlines": [
    { label: "Marketing tools", href: "/tools/marketing" },
    { label: "Creators & music tools", href: "/tools/creators" },
  ],
};

const example = (label: string, input: string, output: string): AiMicroToolExample => ({ label, input, output });

export const AI_MICRO_TOOL_RESEARCH_TARGETS: Record<AiMicroToolId, {
  primaryKeyword: string;
  supportingKeywords: readonly string[];
  additionalExamples?: readonly AiMicroToolExample[];
}> = {
  "alt-text-generator": {
    primaryKeyword: "alt text generator",
    supportingKeywords: ["image alt text", "write image descriptions", "WCAG image alternatives"],
    additionalExamples: [
      example("Product image with verified details", "A product photo shows a blue ceramic mug with a wide handle. The page already names the product.", "Blue ceramic mug with a wide handle"),
    ],
  },
  "prompt-improver": {
    primaryKeyword: "prompt improver",
    supportingKeywords: ["improve AI prompts", "rewrite a prompt", "prompt clarity and constraints"],
    additionalExamples: [
      example("Structured task prompt", "Help me prepare a lesson.", "Create a 30-minute beginner lesson on fractions for 10–12-year-old learners. Include one learning objective, a worked example, three practice questions and a short understanding check."),
    ],
  },
  "content-brief-generator": {
    primaryKeyword: "content brief generator",
    supportingKeywords: ["SEO content brief", "editorial brief template", "content planning"],
    additionalExamples: [
      example("A focused service-page brief", "Topic: bicycle repair service. Audience: commuters. Goal: explain what to prepare before booking.", "A commuter-focused service-page brief covering common repair needs, what details to provide when booking, what to ask the workshop and which claims need confirmation."),
    ],
  },
  "blog-outline-generator": {
    primaryKeyword: "blog outline generator",
    supportingKeywords: ["article outline", "blog post structure", "SEO article outline"],
    additionalExamples: [
      example("Outline for a practical comparison", "Topic: paper notebooks versus digital notes. Audience: university students.", "Opening question → decision criteria → paper workflow → digital workflow → accessibility and search considerations → trade-offs → practical checklist."),
    ],
  },
  "resume-bullet-generator": {
    primaryKeyword: "resume bullet generator",
    supportingKeywords: ["achievement resume bullets", "CV bullet points", "resume action statements"],
    additionalExamples: [
      example("Responsibility with a verified result", "Duty: reconciled weekly supplier invoices. Verified result: reduced unresolved entries from 18 to 5.", "Reconciled weekly supplier invoices and reduced unresolved entries from 18 to 5 through a documented review process."),
    ],
  },
  "faq-generator": {
    primaryKeyword: "FAQ generator",
    supportingKeywords: ["frequently asked questions", "FAQ questions and answers", "product FAQ draft"],
    additionalExamples: [
      example("Questions with approved answers", "Question: Which file types can I upload? Approved answer: PDF and DOCX up to the stated limit.", "Q: Which file types can I upload?\\nA: PDF and DOCX files are accepted within the upload limit shown on the page."),
    ],
  },
  "prompt-generator": {
    primaryKeyword: "prompt generator",
    supportingKeywords: ["AI prompt template", "create a structured prompt", "prompt writing"],
    additionalExamples: [
      example("Prompt with a clear output format", "Task: compare two project plans.", "Compare Plan A and Plan B using only the supplied documents. Present a table of goals, dependencies, costs, risks and open questions. Cite the source passage for each factual comparison and identify missing information."),
    ],
  },
  "meta-description-generator": {
    primaryKeyword: "meta description generator",
    supportingKeywords: ["SEO meta description", "search snippet description", "page description draft"],
    additionalExamples: [
      example("Description for a real service page", "Page: a bicycle repair workshop that accepts bookings for brake, gear and tyre checks.", "Book a bicycle service for brake, gear and tyre checks. Review the workshop's service details and prepare the information needed for your visit."),
    ],
  },
  "meeting-action-items": {
    primaryKeyword: "meeting action items formatter",
    supportingKeywords: ["meeting action item list", "meeting follow-up notes", "owner and due date tracker"],
    additionalExamples: [
      example("Turn an informal note into an action", "Nora | Confirm the venue capacity | 12 May | High", "Owner: Nora | Action: Confirm the venue capacity | Due: 12 May | Priority: High"),
    ],
  },
  "feature-benefit-generator": {
    primaryKeyword: "feature to benefit converter",
    supportingKeywords: ["product feature benefits", "value proposition draft", "customer benefit copy"],
    additionalExamples: [
      example("Feature with a customer outcome", "Feature: downloadable invoices. Supplied outcome: finance teams can attach the invoice to an expense record.", "Feature: Downloadable invoices\\nCustomer outcome: Finance teams can attach an invoice to an expense record.\\nEvidence to support the claim: Confirm the exported format and supported invoice fields."),
    ],
  },
  "ai-meeting-agenda-generator": {
    primaryKeyword: "meeting agenda generator",
    supportingKeywords: ["meeting agenda template", "timed meeting agenda", "agenda by meeting goal"],
    additionalExamples: [
      example("Time-boxed project check-in", "Goal: agree the next release milestone. Duration: 30 minutes. Topics: progress, blockers, dependencies, decision.", "Progress — 8 min\\nBlockers — 8 min\\nDependencies — 7 min\\nDecision and owners — 7 min"),
    ],
  },
  "pros-cons-generator": {
    primaryKeyword: "pros and cons generator",
    supportingKeywords: ["decision matrix prompts", "compare options", "decision risks and benefits"],
    additionalExamples: [
      example("Compare two supplier options", "Option: Supplier B. Upside: shorter delivery distance. Risk: no confirmed weekend support.", "UPSIDE TO VERIFY\\n• Shorter delivery distance\\nRISKS / COSTS TO CHECK\\n• Weekend support is unconfirmed\\nDECISION CRITERIA\\n• Compare delivery commitments and service response in writing"),
    ],
  },
  "youtube-title-helper": {
    primaryKeyword: "YouTube title helper",
    supportingKeywords: ["YouTube title ideas", "video title drafts", "video headline options"],
    additionalExamples: [
      example("Title ideas from a clear video topic", "Topic: how to clean a laptop keyboard. Audience: first-time laptop owners.", "How to Clean a Laptop Keyboard Safely\\nA Beginner's Checklist for Cleaning a Laptop Keyboard"),
    ],
  },
  "product-title-generator": {
    primaryKeyword: "product title generator",
    supportingKeywords: ["ecommerce product titles", "product name ideas", "product listing title"],
    additionalExamples: [
      example("Product name options from supplied details", "Product: stainless steel water bottle. Benefit: insulated. Audience: commuters.", "Insulated Stainless Steel Water Bottle for Daily Commuting\\nStainless Steel Water Bottle: Insulated Everyday Design"),
    ],
  },
  "youtube-description-helper": {
    primaryKeyword: "YouTube description helper",
    supportingKeywords: ["YouTube video description", "video description template", "video description outline"],
    additionalExamples: [
      example("Description structure for a tutorial", "Topic: replace a bicycle inner tube. Points: remove wheel, remove tube, check tyre, fit replacement.", "Tutorial overview\\nWhat you will need\\n1. Remove the wheel\\n2. Check the tyre\\n3. Fit the replacement tube\\nAdd verified links and chapters before publishing."),
    ],
  },
  "social-hook-generator": {
    primaryKeyword: "social media hook generator",
    supportingKeywords: ["social post opening lines", "caption hooks", "opening hook ideas"],
    additionalExamples: [
      example("A hook grounded in the post", "Topic: planning a weekly grocery list. Audience: busy households.", "A weekly grocery list can start with three simple checks: what is already in the fridge, what meals are planned and what needs replacing."),
    ],
  },
  "rewrite-helper": {
    primaryKeyword: "rewrite text online",
    supportingKeywords: ["rewrite text for clarity", "change writing tone", "paraphrase supplied text"],
    additionalExamples: [
      example("Make a notice clearer", "Original: We need you to send the document before we can do anything.", "Please send the document so we can continue with your request."),
    ],
  },
  "call-to-action-generator": {
    primaryKeyword: "call to action generator",
    supportingKeywords: ["CTA copy examples", "button text ideas", "marketing call to action"],
    additionalExamples: [
      example("Use a specific next step", "Action: View the course outline. Benefit: understand the modules before enrolling.", "View the course outline to review the modules before enrolling."),
    ],
  },
  "product-description-generator": {
    primaryKeyword: "product description generator",
    supportingKeywords: ["ecommerce product description", "product copywriting", "product details draft"],
    additionalExamples: [
      example("Product copy from confirmed features", "Product: desk lamp. Features: adjustable arm, USB-C power input, three brightness levels.", "A desk lamp with an adjustable arm, USB-C power input and three selectable brightness levels. Confirm the supported power specifications and brightness settings before publishing."),
    ],
  },
  "ad-copy-generator": {
    primaryKeyword: "ad copy generator",
    supportingKeywords: ["advertising copy examples", "short ad copy", "campaign headline ideas"],
    additionalExamples: [
      example("A restrained campaign draft", "Offer: free delivery on orders over $50. Product: reusable lunch containers.", "Keep lunch organized with reusable containers. Orders over $50 qualify for the stated delivery offer; check the terms before publishing."),
    ],
  },
  "email-generator": {
    primaryKeyword: "email draft generator",
    supportingKeywords: ["email writing template", "business email draft", "email from key points"],
    additionalExamples: [
      example("Concise appointment follow-up", "Purpose: confirm a consultation. Points: Thursday, 10:00, bring the project brief.", "Subject: Consultation confirmed\\n\\nHello,\\n\\nThis is to confirm our consultation on Thursday at 10:00. Please bring the project brief so we can review the details together.\\n\\nRegards,"),
    ],
  },
  "bio-generator": {
    primaryKeyword: "short bio generator",
    supportingKeywords: ["professional bio draft", "creator biography", "short profile description"],
    additionalExamples: [
      example("A role-based profile", "Role: independent photographer. Audience: small businesses. Verified detail: product and event photography.", "Independent photographer creating product and event images for small businesses."),
    ],
  },
  "caption-generator": {
    primaryKeyword: "caption generator",
    supportingKeywords: ["social media caption ideas", "short post captions", "caption writing"],
    additionalExamples: [
      example("A caption grounded in the post", "Topic: a team completing a community garden. Tone: warm. Audience: local residents.", "A shared space grows through small contributions. Thank you to everyone who helped prepare the community garden."),
    ],
  },
  "shorten-helper": {
    primaryKeyword: "shorten text",
    supportingKeywords: ["shorten a paragraph", "make writing concise", "reduce word count"],
    additionalExamples: [
      example("Shorten a status update", "The team has completed the first review. Two issues remain open. We will confirm the revised delivery date after checking the supplier response.", "The first review is complete. Two issues remain; we will confirm delivery after the supplier responds."),
    ],
  },
  "expand-helper": {
    primaryKeyword: "expand text",
    supportingKeywords: ["expand notes into a draft", "develop short notes", "add context to writing"],
  },
  "tiktok-caption-helper": {
    primaryKeyword: "TikTok caption ideas",
    supportingKeywords: ["TikTok video caption", "short video captions", "TikTok hook and CTA"],
  },
  "title-generator": {
    primaryKeyword: "title ideas",
    supportingKeywords: ["headline ideas", "general title generator", "content headline suggestions"],
  },
  "idea-generator": {
    primaryKeyword: "idea generator",
    supportingKeywords: ["topic ideas", "brainstorm prompts", "content idea starters"],
  },
};

export type AiMicroToolIndexPolicy = {
  indexable: boolean;
  canonicalToolId?: AiMicroToolId;
  companionToolIds: readonly AiMicroToolId[];
  rationale: string;
};

export const AI_MICRO_TOOL_INDEX_POLICY: Partial<Record<AiMicroToolId, AiMicroToolIndexPolicy>> = {
  "shorten-helper": {
    indexable: false,
    companionToolIds: ["rewrite-helper"],
    rationale: "Tier C companion workflow; retain it in the category directory without a separate search landing page.",
  },
  "expand-helper": {
    indexable: false,
    companionToolIds: ["rewrite-helper"],
    rationale: "Tier C companion workflow; retain it as a companion route linked from Rewrite Helper.",
  },
  "tiktok-caption-helper": {
    indexable: false,
    canonicalToolId: "caption-generator",
    companionToolIds: ["caption-generator"],
    rationale: "Tier C platform variant; canonicalize to the general caption page unless distinct TikTok-specific logic is established.",
  },
  "title-generator": {
    indexable: false,
    companionToolIds: ["youtube-title-helper", "product-title-generator", "blog-outline-generator"],
    rationale: "Tier C navigation entry; direct users to more specific headline workflows.",
  },
  "idea-generator": {
    indexable: false,
    companionToolIds: ["prompt-generator", "content-brief-generator"],
    rationale: "Tier C navigation entry; retain as a directory discovery link without an independent SEO campaign.",
  },
};

export function isAiMicroToolIndexable(toolId: string): boolean {
  const content = getAiMicroToolSeoContent(toolId);
  if (!content) return true;
  return content.tier !== "C" && (AI_MICRO_TOOL_INDEX_POLICY[toolId as AiMicroToolId]?.indexable ?? true);
}

export function getAiMicroToolIndexPolicy(toolId: string): AiMicroToolIndexPolicy {
  const content = getAiMicroToolSeoContent(toolId);
  return AI_MICRO_TOOL_INDEX_POLICY[toolId as AiMicroToolId] ?? {
    indexable: !content || content.tier !== "C",
    companionToolIds: [],
    rationale: "Priority AI micro-tool page.",
  };
}

export function getAiMicroToolResearchTarget(toolId: string) {
  if (!Object.hasOwn(AI_MICRO_TOOL_SEO_CONTENT, toolId)) return undefined;
  const id = toolId as AiMicroToolId;
  const content = AI_MICRO_TOOL_SEO_CONTENT[id];
  const target = AI_MICRO_TOOL_RESEARCH_TARGETS[id];
  return {
    primaryKeyword: target.primaryKeyword,
    supportingKeywords: target.supportingKeywords,
    useCases: AI_MICRO_TOOL_USE_CASES[content.cluster] ?? [],
    examples: [
      ...(content.example ? [content.example] : []),
      ...(target.additionalExamples ?? []),
    ],
    relatedCategoryLinks: AI_MICRO_TOOL_CATEGORY_LINKS[content.cluster] ?? [],
  };
}

const AI_MICRO_TOOL_INTRO_COMMON =
  "Use the fields shown in the form to supply relevant facts, audience details and constraints. Compare the result with the source material before reusing it.";

const AI_MICRO_TOOL_ANSWER_COMMON =
  "Review the result against the original brief and the destination requirements; a well-structured draft still needs human checking for missing context and unsupported statements.";

const AI_MICRO_TOOL_HOWTO_COMMON =
  "Before generating, check each field label and example placeholder, then provide only details relevant to the task. After generation, compare the result with the original input, correct unsupported additions, and remove placeholder text before copying, exporting or publishing. Where an audience, platform or format matters, validate the draft against its current requirements.";

const AI_MICRO_TOOL_PROCESSING_COMMON =
  "The action notice is the source of truth for the selected operation and deployment. Check it for any external service, consent step, file handling, format or size limit, and applicable retention conditions before submitting; avoid sensitive material when those details are not clear.";

const AI_MICRO_TOOL_USE_CASE_NOTE =
  "For each use, confirm the intended audience, source details, output format and approval requirements. Treat the suggestion as a draft, keep a copy of important source material, and check factual or consequential claims before sharing.";

export function getAiMicroToolSeoContent(toolId: string): AiMicroToolPageCopy | undefined {
  if (!Object.hasOwn(AI_MICRO_TOOL_SEO_CONTENT, toolId)) return undefined;
  const id = toolId as AiMicroToolId;
  const content = AI_MICRO_TOOL_SEO_CONTENT[id];
  const research = getAiMicroToolResearchTarget(id);
  if (!research || content.tier === "C") {
    return {
      ...content,
      ...research,
      related: content.related,
    };
  }
  return {
    ...content,
    ...research,
    useCaseNote: AI_MICRO_TOOL_USE_CASE_NOTE,
    intro: [content.intro, AI_MICRO_TOOL_INTRO_CONTEXT[content.cluster], AI_MICRO_TOOL_INTRO_COMMON].join(" "),
    directAnswer: [content.directAnswer, AI_MICRO_TOOL_ANSWER_COMMON].join(" "),
    howTo: [...content.howTo, AI_MICRO_TOOL_HOWTO_COMMON],
    capabilities: content.tier === "A"
      ? [...content.capabilities, ...AI_MICRO_TOOL_CAPABILITY_ADDENDUM]
      : [...content.capabilities, ...AI_MICRO_TOOL_CAPABILITY_ADDENDUM.slice(0, 4)],
    limitations: [...content.limitations, ...AI_MICRO_TOOL_LIMITATION_ADDENDUM],
    processing: [content.processing, AI_MICRO_TOOL_PROCESSING_COMMON].join(" "),
    faqs: content.faqs,
    related: content.related,
  };
}

export function getAiMicroToolSeoContent(toolId: string): AiMicroToolPageCopy | undefined {
  return Object.hasOwn(AI_MICRO_TOOL_SEO_CONTENT, toolId)
    ? AI_MICRO_TOOL_SEO_CONTENT[toolId as AiMicroToolId]
    : undefined;
}
