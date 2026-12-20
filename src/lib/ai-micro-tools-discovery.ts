export const AI_MICRO_TOOLS_HUB_TITLE = "AI Micro-Tools for Writing & Content | enV";
export const AI_MICRO_TOOLS_HUB_DESCRIPTION = "Explore focused tools for drafting and refining emails, captions, prompts, product copy, meeting materials, titles and other short-form content.";
export const AI_MICRO_TOOLS_HUB_DIRECT_ANSWER = "enV AI Micro-Tools are focused writing and content utilities for specific tasks, including captions, email drafts, product copy, prompts, outlines, meeting notes and text editing. Choose a tool by the output you need, enter the details that matter, generate a draft, and review it before using or publishing it.";

export const AI_MICRO_TOOL_IDS = [
  "ad-copy-generator", "ai-meeting-agenda-generator", "alt-text-generator", "bio-generator",
  "blog-outline-generator", "call-to-action-generator", "caption-generator", "content-brief-generator",
  "email-generator", "expand-helper", "faq-generator", "feature-benefit-generator", "idea-generator",
  "meeting-action-items", "meta-description-generator", "product-description-generator",
  "product-title-generator", "prompt-generator", "prompt-improver", "pros-cons-generator",
  "resume-bullet-generator", "rewrite-helper", "shorten-helper", "social-hook-generator",
  "tiktok-caption-helper", "title-generator", "youtube-description-helper", "youtube-title-helper",
] as const;

export type AiMicroToolId = (typeof AI_MICRO_TOOL_IDS)[number];
export interface AiMicroToolFaq { question: string; answer: string }
export interface AiMicroToolDiscoveryEntry {
  name: string;
  cluster: string;
  primaryKeyword: string;
  supportingKeywords: string[];
  seoTitle: string;
  metaDescription: string;
  cardDescription: string;
  directAnswer: string;
  howTo: string[];
  useCases: string[];
  limitations: string;
  faqs: AiMicroToolFaq[];
  related: AiMicroToolId[];
}
export interface AiMicroToolCluster {
  id: string;
  title: string;
  description: string;
  toolIds: AiMicroToolId[];
}

export const AI_MICRO_TOOL_CLUSTERS: AiMicroToolCluster[] = [
  { id: "marketing-copy", title: "Marketing and social copy", description: "Prepare promotional messages, social captions, calls to action, bios and opening hooks.", toolIds: ["ad-copy-generator", "bio-generator", "call-to-action-generator", "caption-generator", "social-hook-generator", "tiktok-caption-helper"] },
  { id: "content-planning", title: "Content planning and structure", description: "Turn topics and supplied facts into outlines, briefs, questions and practical idea lists.", toolIds: ["blog-outline-generator", "content-brief-generator", "faq-generator", "idea-generator"] },
  { id: "product-and-search-copy", title: "Product and search copy", description: "Draft product descriptions, product titles, customer benefits and search snippets.", toolIds: ["feature-benefit-generator", "meta-description-generator", "product-description-generator", "product-title-generator"] },
  { id: "writing-and-editing", title: "Writing and text editing", description: "Prepare email drafts, professional summaries, resume bullets and revisions to existing text.", toolIds: ["email-generator", "expand-helper", "resume-bullet-generator", "rewrite-helper", "shorten-helper"] },
  { id: "prompts-and-instructions", title: "Prompt writing", description: "Create a task prompt or improve an existing instruction with clearer context and constraints.", toolIds: ["prompt-generator", "prompt-improver"] },
  { id: "meetings-and-decisions", title: "Meetings and decisions", description: "Organize agendas, action items and balanced decision worksheets from supplied details.", toolIds: ["ai-meeting-agenda-generator", "meeting-action-items", "pros-cons-generator"] },
  { id: "video-publishing", title: "Video publishing", description: "Prepare titles and descriptions for videos using the topic, audience and details supplied.", toolIds: ["title-generator", "youtube-description-helper", "youtube-title-helper"] },
  { id: "accessibility-writing", title: "Image text alternatives", description: "Draft an image text alternative from the visual description and context you provide.", toolIds: ["alt-text-generator"] },
];

const faq = (question: string, answer: string): AiMicroToolFaq => ({ question, answer });

export const AI_MICRO_TOOL_DISCOVERY: Record<AiMicroToolId, AiMicroToolDiscoveryEntry> = {
  "ad-copy-generator": {
    name: "Ad Copy Generator", cluster: "marketing-copy", primaryKeyword: "ad copy generator",
    supportingKeywords: ["advertising copy variations", "short promotional copy", "product ad wording"],
    seoTitle: "Ad Copy Generator | enV", metaDescription: "Create short advertising copy variations for a product, service, offer or campaign using the details you provide.",
    cardDescription: "Create short advertising copy variations for a product, service, offer or campaign.",
    directAnswer: "The enV Ad Copy Generator creates short promotional copy variations from a topic, audience and benefit. Use the drafts to explore different ways to present an offer, then confirm that every product detail and claim is accurate.",
    howTo: ["Enter the product, service or campaign topic.", "Describe the audience and a benefit you can support.", "Generate variations and edit the wording for the intended placement."],
    useCases: ["Draft alternative opening lines for a campaign.", "Compare concise ways to explain a product benefit."],
    limitations: "The tool works from the details entered. It does not verify product claims, campaign performance, legal requirements or platform advertising rules.",
    faqs: [
      faq("What should I enter in an ad copy generator?", "Provide the offer, intended audience and a specific benefit or action. Include only details that are accurate and approved for use."),
      faq("Can I use the output in a live advertisement?", "Treat each result as a draft. Check claims, pricing, required disclosures, brand voice and platform rules before publishing."),
      faq("How can I get more relevant variations?", "Describe the audience and offer precisely, and replace broad benefits with a specific, supportable reason to act."),
    ],
    related: ["call-to-action-generator", "social-hook-generator", "caption-generator"],
  },
  "ai-meeting-agenda-generator": {
    name: "AI Meeting Agenda Generator", cluster: "meetings-and-decisions", primaryKeyword: "meeting agenda generator",
    supportingKeywords: ["meeting agenda template", "agenda from meeting topics", "timed meeting agenda"],
    seoTitle: "Meeting Agenda Generator | enV", metaDescription: "Build a focused meeting agenda from a goal, topics and planned duration, with time allocated across the discussion.",
    cardDescription: "Create a focused meeting agenda from a goal, topics and planned duration.",
    directAnswer: "The enV Meeting Agenda Generator turns a meeting goal and a list of topics into a structured agenda. Add the duration and discussion points, then review the time allocation and adjust it to match the decisions and participants.",
    howTo: ["Enter the meeting goal or decision to be reached.", "Add one discussion topic per line and set the planned duration.", "Generate the agenda, then revise topic order and time allocations."],
    useCases: ["Prepare a short team check-in.", "Organize a planning session around several decisions."],
    limitations: "The agenda is a proposed structure. It does not know participant availability, meeting dependencies or the time a discussion will actually require.",
    faqs: [
      faq("What information makes a meeting agenda useful?", "Start with the outcome the meeting should achieve, then list the topics and decisions that support it."),
      faq("Can the agenda include time limits?", "Enter a planned duration and the topics. Review the suggested allocation and adjust it for the importance of each item."),
      faq("Does the generated agenda record decisions?", "No. It prepares the agenda before the meeting. Record decisions, owners and follow-up actions separately."),
    ],
    related: ["meeting-action-items", "pros-cons-generator", "email-generator"],
  },
  "alt-text-generator": {
    name: "Alt Text Helper", cluster: "accessibility-writing", primaryKeyword: "alt text generator",
    supportingKeywords: ["image alt text examples", "write image descriptions", "alternative text for images"],
    seoTitle: "Alt Text Helper | enV", metaDescription: "Draft concise image alternative text from a visual description and page context, then review it for relevance.",
    cardDescription: "Draft image alternative text from a visual description and its intended context.",
    directAnswer: "The enV Alt Text Helper drafts alternative text from the image description and context you enter. Focus on information the image contributes to the page, then review the draft against the surrounding content and the image's purpose.",
    howTo: ["Describe the meaningful visual content of the image.", "Add the page context or explain why the image is being used.", "Generate a draft and edit it to match the image's purpose in that location."],
    useCases: ["Draft alternative text for an editorial image.", "Prepare a first version for a product or instructional image."],
    limitations: "The tool uses the description you supply; it does not independently inspect the image in this workflow or certify accessibility. Decorative images may need an empty alt attribute.",
    faqs: [
      faq("What should good alt text describe?", "Describe the meaningful information the image adds in its current context. Avoid repeating nearby text or adding irrelevant decorative detail."),
      faq("Should every image have descriptive alt text?", "No. Images used only for decoration generally use an empty alt attribute. Functional images need text that communicates the action or destination."),
      faq("Does generated alt text prove a page is accessible?", "No. Review the text in context and assess the complete experience, including structure, controls and assistive-technology behavior."),
    ],
    related: ["content-brief-generator", "rewrite-helper", "faq-generator"],
  },
  "bio-generator": {
    name: "Bio Generator", cluster: "marketing-copy", primaryKeyword: "bio generator",
    supportingKeywords: ["professional bio writer", "short personal bio", "social media bio ideas"],
    seoTitle: "Bio Generator | enV", metaDescription: "Draft short personal or professional bio variations from a role, audience and preferred tone.",
    cardDescription: "Create short personal or professional bio drafts from a role and tone.",
    directAnswer: "The enV Bio Generator drafts short bios from the role or work you describe, the intended audience and a selected tone. Supply the facts you want included, then check names, qualifications and achievements before using a draft.",
    howTo: ["Enter the person's role, responsibilities or area of work.", "Choose the intended audience and tone.", "Generate alternatives and keep only details that accurately describe the person."],
    useCases: ["Draft a short profile for a social account.", "Prepare a concise speaker or team introduction."],
    limitations: "The tool does not verify identity, credentials, employment history or achievements. Do not treat suggested wording as evidence of a qualification.",
    faqs: [
      faq("What information should I include in a short bio?", "Start with the person's role, area of work and intended audience. Add only relevant achievements or credentials that can be verified."),
      faq("Can I use a bio on different platforms?", "Adapt its length, tone and details to the platform's format and the purpose of the profile."),
      faq("Should a bio be written in first or third person?", "Choose the voice that fits the context. First person often suits personal profiles; third person is common for introductions."),
    ],
    related: ["resume-bullet-generator", "caption-generator", "email-generator"],
  },
  "blog-outline-generator": {
    name: "Blog Outline Generator", cluster: "content-planning", primaryKeyword: "blog outline generator",
    supportingKeywords: ["article outline maker", "blog post structure", "content outline by topic"],
    seoTitle: "Blog Outline Generator | enV", metaDescription: "Build a structured blog outline from a topic, audience, goal and supplied editorial points.",
    cardDescription: "Build a structured blog outline from a topic, audience and editorial goal.",
    directAnswer: "The enV Blog Outline Generator organizes a topic into a practical article structure using the audience, goal and editorial angle you provide. Add verified facts or key points so the outline reflects the material the finished article must cover.",
    howTo: ["Enter the article topic and intended audience.", "Describe the reader outcome and editorial angle.", "Add required facts or points, generate the outline and check that it answers the reader's question."],
    useCases: ["Plan an explanatory article.", "Organize a step-by-step guide before drafting."],
    limitations: "An outline is not completed research. Verify factual statements, add reliable sources and remove sections that do not serve the reader's intent.",
    faqs: [
      faq("What makes a useful blog outline?", "A useful outline reflects one reader need, arranges sections logically and identifies the evidence or examples needed."),
      faq("Should I add keywords before generating an outline?", "Add the main query and relevant questions when they help define reader intent. Do not add unrelated terms."),
      faq("Does the outline replace research?", "No. Verify claims, gather sources and add examples before turning the outline into a published article."),
    ],
    related: ["content-brief-generator", "faq-generator", "meta-description-generator"],
  },
  "call-to-action-generator": {
    name: "Call To Action Generator", cluster: "marketing-copy", primaryKeyword: "call to action generator",
    supportingKeywords: ["CTA copy ideas", "marketing call to action examples", "button text generator"],
    seoTitle: "Call to Action Generator | enV", metaDescription: "Create concise call-to-action variations for a product, page or post using a requested action and stated benefit.",
    cardDescription: "Create concise call-to-action variations for a product, page or post.",
    directAnswer: "The enV Call To Action Generator creates short calls to action around the action you want a reader to take. Add a specific benefit where appropriate, then check that the wording accurately describes what happens after the click.",
    howTo: ["Describe the topic, product or page.", "Enter the action the reader should take.", "Add a specific benefit if it can be supported, generate variations and select the clearest wording."],
    useCases: ["Draft button labels for a landing page.", "Prepare alternative next-step lines for a campaign."],
    limitations: "The generated copy does not verify the destination, product benefit, conversion rate or availability of the action being described.",
    faqs: [
      faq("What makes a clear call to action?", "Use a direct action verb and make the next step understandable. Include a benefit only when the destination provides it."),
      faq("How long should CTA text be?", "Keep the action easy to scan. The appropriate length depends on the control and surrounding explanation."),
      faq("Can I use the same CTA everywhere?", "Adapt the wording to the context and actual next step. Purchase, sign-up, download and contact actions are different."),
    ],
    related: ["ad-copy-generator", "social-hook-generator", "caption-generator"],
  },
  "caption-generator": {
    name: "Caption Generator", cluster: "marketing-copy", primaryKeyword: "social media caption generator",
    supportingKeywords: ["social post caption ideas", "caption writer", "caption variations for posts"],
    seoTitle: "Social Media Caption Generator | enV", metaDescription: "Draft social media caption variations from a topic and audience, then adapt the wording to the post and platform.",
    cardDescription: "Create social media caption drafts from a topic and audience.",
    directAnswer: "The enV Caption Generator creates social caption drafts from a topic and audience. Give it the subject and message the post should communicate, then revise the result to fit the actual image, video, platform and brand voice.",
    howTo: ["Enter the subject or message of the post.", "Describe who the post is intended to reach.", "Generate caption options and edit them to match the media and platform."],
    useCases: ["Prepare captions for a product announcement.", "Explore different ways to introduce an informational post."],
    limitations: "A draft cannot see the final post context unless you describe it. Check platform limits, factual details, hashtags and links before publishing.",
    faqs: [
      faq("What should I enter for a relevant caption?", "Describe the post, who should read it and the main point you want the caption to communicate."),
      faq("Should a caption always include hashtags?", "No. Use hashtags only when they are relevant and appropriate for the platform and audience."),
      faq("Can the same caption be used on every social platform?", "Review tone, length, formatting and audience expectations for each platform before reusing it."),
    ],
    related: ["tiktok-caption-helper", "social-hook-generator", "call-to-action-generator"],
  },
  "content-brief-generator": {
    name: "Content Brief Generator", cluster: "content-planning", primaryKeyword: "content brief generator",
    supportingKeywords: ["content brief template", "editorial brief builder", "content planning brief"],
    seoTitle: "Content Brief Generator | enV", metaDescription: "Build a reusable content brief from a topic, audience and goal to guide a writing or publishing task.",
    cardDescription: "Build a reusable content brief from a topic, audience and goal.",
    directAnswer: "The enV Content Brief Generator organizes the topic, audience and goal you provide into a reusable brief. Use the result to align a writer or team on the intended reader, scope and expected deliverable before drafting begins.",
    howTo: ["Enter the topic and the audience the content should serve.", "State the outcome the content should achieve.", "Generate the brief, then add sources, required facts, constraints and approval details."],
    useCases: ["Prepare a brief for a freelance writer.", "Align a team before creating a campaign asset."],
    limitations: "The brief is a planning document. It does not perform keyword research, validate market demand or supply evidence unless those details are provided and checked separately.",
    faqs: [
      faq("What belongs in a content brief?", "Include audience, purpose, main question, scope, expected format, key points, evidence requirements and publishing constraints."),
      faq("Is a content brief the same as a blog outline?", "A brief defines the assignment and requirements. An outline arranges the sections of the finished piece."),
      faq("Can this generator research my topic?", "Use the output as a planning structure. Add independently verified sources and findings before treating claims as established facts."),
    ],
    related: ["blog-outline-generator", "idea-generator", "faq-generator"],
  },
  "email-generator": {
    name: "Email Draft Generator", cluster: "writing-and-editing", primaryKeyword: "email draft generator",
    supportingKeywords: ["write an email from bullet points", "professional email draft", "email wording helper"],
    seoTitle: "Email Draft Generator | enV", metaDescription: "Turn an email purpose and key points into a short draft that you can review and personalize before sending.",
    cardDescription: "Create a short email draft from its purpose and key points.",
    directAnswer: "The enV Email Draft Generator turns an email purpose and supplied key points into a short message draft. Add the recipient context and outcome you need, then verify names, dates, attachments and commitments before sending.",
    howTo: ["State why the email is being sent.", "Add the points the message must cover.", "Generate a draft, then personalize the greeting, context, dates and closing."],
    useCases: ["Draft a project update.", "Prepare a concise follow-up after a conversation."],
    limitations: "The tool does not send email or verify recipient details. Review every statement and commitment before copying the draft into an email client.",
    faqs: [
      faq("What information should I provide to draft an email?", "Describe the purpose, recipient context and key points. Include the action or response you need."),
      faq("Should I review an email before sending it?", "Yes. Check the recipient, tone, names, dates, attachments, links, commitments and sensitive details."),
      faq("Can the draft match a particular tone?", "Use the tone control where available, then adjust the wording to fit the relationship and situation."),
    ],
    related: ["rewrite-helper", "meeting-action-items", "ai-meeting-agenda-generator"],
  },
  "expand-helper": {
    name: "Expand Text Helper", cluster: "writing-and-editing", primaryKeyword: "text expander",
    supportingKeywords: ["expand short notes into text", "turn bullet points into a draft", "expand a paragraph"],
    seoTitle: "Expand Text Helper | enV", metaDescription: "Turn short notes into a fuller structured draft using the context, audience and next step you supply.",
    cardDescription: "Turn short notes into a fuller structured draft using supplied context.",
    directAnswer: "The enV Expand Text Helper turns short notes into a fuller structure using context, audience, examples and next steps that you provide. It makes missing details visible instead of treating them as confirmed facts.",
    howTo: ["Paste the notes or source text you want to expand.", "Add the intended audience, context, a real example and the next step.", "Generate the expanded structure and replace remaining prompts with confirmed details."],
    useCases: ["Develop rough meeting notes into a clearer update.", "Organize a short idea into a message with context and next steps."],
    limitations: "The result depends on the details supplied. Check all placeholders and do not publish illustrative wording as evidence or a real example.",
    faqs: [
      faq("Can I expand bullet points into a longer draft?", "Yes. Enter the notes and add context, audience and the next step to guide the structure."),
      faq("Will the tool add verified facts?", "No. Supply the facts you want included and verify them independently. Missing details should remain prompts for review."),
      faq("How can I keep an expanded draft concise?", "Remove repeated points, keep only useful context and make the requested next step clear."),
    ],
    related: ["rewrite-helper", "shorten-helper", "email-generator"],
  },
  "faq-generator": {
    name: "FAQ Generator", cluster: "content-planning", primaryKeyword: "FAQ generator",
    supportingKeywords: ["frequently asked questions generator", "FAQ question ideas", "FAQ page content"],
    seoTitle: "FAQ Generator | enV", metaDescription: "Organize a topic and supplied questions into an FAQ draft, with missing answers clearly identified for review.",
    cardDescription: "Turn a topic and key points into an organized FAQ draft.",
    directAnswer: "The enV FAQ Generator organizes supplied questions into an FAQ draft for a topic and audience. Add verified answers when available; unanswered questions stay marked for review rather than being presented as confirmed information.",
    howTo: ["Enter the topic and intended audience.", "Add one question per line.", "Provide verified answers where available, generate the FAQ and complete every flagged answer before publishing."],
    useCases: ["Organize customer questions for a help page.", "Prepare a first FAQ structure for a product or service."],
    limitations: "The tool does not independently verify policy, product or pricing information. Questions without supplied answers need review before publication.",
    faqs: [
      faq("What makes a good FAQ question?", "Use the wording of a real user concern and make each question specific enough to receive a clear answer."),
      faq("Can the FAQ generator supply verified answers?", "Answers should come from confirmed product, policy or source material. Review each answer and complete any flagged item."),
      faq("Should every FAQ be published as a separate page?", "Usually group related questions on the page that best serves the user's task. A separate page needs distinct, substantial value."),
    ],
    related: ["content-brief-generator", "blog-outline-generator", "meta-description-generator"],
  },
  "feature-benefit-generator": {
    name: "Feature To Benefit Converter", cluster: "product-and-search-copy", primaryKeyword: "feature to benefit converter",
    supportingKeywords: ["turn product features into benefits", "feature benefit examples", "product benefit copy"],
    seoTitle: "Feature To Benefit Converter | enV", metaDescription: "Translate product features into customer-facing benefit drafts using the outcomes and evidence you provide.",
    cardDescription: "Turn product features into customer-facing benefit drafts.",
    directAnswer: "The enV Feature To Benefit Converter helps express product features in terms of customer outcomes. Add a feature and its real-world result, then connect each benefit to evidence that supports the claim.",
    howTo: ["Enter the product or service and its audience.", "List one feature per line.", "Add the corresponding customer outcome and generate the value map for review."],
    useCases: ["Rewrite a feature list for a product page.", "Prepare benefit statements for a sales presentation."],
    limitations: "A feature is not proof of a customer benefit. Do not imply measured outcomes, guarantees or performance claims without supporting evidence.",
    faqs: [
      faq("What is the difference between a feature and a benefit?", "A feature describes what a product includes or does. A benefit explains the relevant outcome for a customer."),
      faq("Do I need to provide the customer outcome?", "Yes. Provide the real result the feature creates. If the outcome is unknown, leave it for research rather than inventing one."),
      faq("Can the generated benefit be used in advertising?", "Only after verifying the statement and confirming that it follows applicable advertising and consumer-protection requirements."),
    ],
    related: ["product-description-generator", "ad-copy-generator", "product-title-generator"],
  },
  "idea-generator": {
    name: "Idea Generator", cluster: "content-planning", primaryKeyword: "idea generator",
    supportingKeywords: ["idea prompts by topic", "brainstorming ideas for an audience", "content idea generator"],
    seoTitle: "Idea Generator | enV", metaDescription: "Generate structured idea prompts from a topic, audience and goal to support an initial brainstorming session.",
    cardDescription: "Generate structured idea prompts from a topic, audience and goal.",
    directAnswer: "The enV Idea Generator creates structured idea prompts from a topic, audience and goal. Use the suggestions to start brainstorming, then compare them with real constraints, available resources and audience needs.",
    howTo: ["Enter the topic you want to explore.", "Describe the audience and goal of the exercise.", "Generate ideas and shortlist those that can be tested or developed."],
    useCases: ["Start a content brainstorming session.", "Explore directions for a small campaign or project."],
    limitations: "Generated ideas are starting points, not validated demand or feasibility research. Check originality, practicality and relevant rights before using them.",
    faqs: [
      faq("How do I get more useful ideas?", "Provide a specific topic, intended audience and clear outcome. A focused brief usually produces more relevant starting points."),
      faq("Are generated ideas validated?", "No. Validate shortlisted ideas with research, user feedback, feasibility checks or a small experiment."),
      faq("Can I use the ideas for a business or content project?", "Use them as brainstorming inputs, then check originality, factual requirements, costs and suitability."),
    ],
    related: ["content-brief-generator", "blog-outline-generator", "social-hook-generator"],
  },
  "meeting-action-items": {
    name: "Meeting Action Item Formatter", cluster: "meetings-and-decisions", primaryKeyword: "meeting action item formatter",
    supportingKeywords: ["meeting action items list", "meeting follow up tasks", "action register from notes"],
    seoTitle: "Meeting Action Item Formatter | enV", metaDescription: "Turn rough notes into an action register with fields for owner, action, due date and priority.",
    cardDescription: "Format rough meeting notes into a structured action list.",
    directAnswer: "The enV Meeting Action Item Formatter organizes notes into an action register with fields for owner, action, due date and priority. Add the details you know and confirm missing assignments with the people responsible.",
    howTo: ["Enter one action per line.", "Use Owner | Action | Due date | Priority where those details are available.", "Generate the register and confirm incomplete fields before sharing it."],
    useCases: ["Convert meeting notes into follow-up tasks.", "Prepare an action list for a project handover."],
    limitations: "The formatter does not infer completion status or confirm that an owner accepted an action. Missing names and dates need agreement from the team.",
    faqs: [
      faq("What fields should an action item contain?", "Record the action and owner at minimum. Add a due date and priority when the team has agreed them."),
      faq("Can I paste unstructured notes?", "Yes. Enter one item per line. The Owner | Action | Due date | Priority format gives the clearest result."),
      faq("Does the formatter track task completion?", "No. It prepares a list from the notes. Update progress in the project or task system your team uses."),
    ],
    related: ["ai-meeting-agenda-generator", "email-generator", "pros-cons-generator"],
  },
  "meta-description-generator": {
    name: "Meta Description Generator", cluster: "product-and-search-copy", primaryKeyword: "meta description generator",
    supportingKeywords: ["SEO meta description writer", "search snippet description", "write a page meta description"],
    seoTitle: "Meta Description Generator | enV", metaDescription: "Draft a concise search description from a page topic and purpose, then check that it accurately represents the destination.",
    cardDescription: "Draft a search description from a page summary and its purpose.",
    directAnswer: "The enV Meta Description Generator drafts a concise description from a page topic and purpose. Use the output as a search snippet candidate, then check that it matches the page content and gives searchers an accurate reason to visit.",
    howTo: ["Enter the page topic or subject.", "Describe what the page contains and who it is for.", "Generate a draft, edit it for clarity and verify that it accurately summarizes the destination."],
    useCases: ["Draft a description for a product landing page.", "Prepare a search snippet for an article or guide."],
    limitations: "Search engines may choose a different snippet. The tool does not check rankings, guarantee a display length or measure search performance.",
    faqs: [
      faq("What should a meta description include?", "Summarize the page accurately, include the main user benefit or answer and avoid unnatural keyword repetition."),
      faq("Does a meta description guarantee a particular search snippet?", "No. Search engines may generate a snippet from page content instead of using the supplied description."),
      faq("Should every page have a unique description?", "Important indexable pages should have descriptions that distinguish their content and search intent. Avoid repeating one description across unrelated pages."),
    ],
    related: ["blog-outline-generator", "content-brief-generator", "product-description-generator"],
  },
  "product-description-generator": {
    name: "Product Description Generator", cluster: "product-and-search-copy", primaryKeyword: "product description generator",
    supportingKeywords: ["ecommerce product description writer", "product page copy", "write product descriptions"],
    seoTitle: "Product Description Generator | enV", metaDescription: "Draft product descriptions from a product name, supplied features and target audience, then verify every claim.",
    cardDescription: "Create product description drafts from a product name, features and audience.",
    directAnswer: "The enV Product Description Generator turns a product name, feature details and intended audience into a product copy draft. Supply accurate specifications and benefits, then check every statement against the actual product before publishing.",
    howTo: ["Enter the product name and its verified features.", "Describe the intended customer and preferred tone.", "Generate the description and edit it to reflect real specifications, terms and limitations."],
    useCases: ["Prepare copy for an online product listing.", "Rewrite product information for a catalogue page."],
    limitations: "The tool cannot inspect the product or verify specifications, certifications, stock, prices, delivery terms or performance claims.",
    faqs: [
      faq("What makes a product description useful?", "Explain what the product is, which features matter to the customer and what the buyer should know before choosing it."),
      faq("Should I include product specifications?", "Include accurate specifications that affect the buying decision, and verify them against the product documentation."),
      faq("Can I publish the generated description unchanged?", "Review it first. Confirm accuracy, terms, price, availability, legal disclosures and brand language."),
    ],
    related: ["product-title-generator", "feature-benefit-generator", "ad-copy-generator"],
  },
  "product-title-generator": {
    name: "Product Title Generator", cluster: "product-and-search-copy", primaryKeyword: "product title generator",
    supportingKeywords: ["ecommerce product title ideas", "product listing title maker", "product title wording"],
    seoTitle: "Product Title Generator | enV", metaDescription: "Create product title variations from a product name, keyword, benefit and target customer.",
    cardDescription: "Create product title variations from a product and its stated benefit.",
    directAnswer: "The enV Product Title Generator creates title options using the product, keyword, benefit and customer details you provide. Choose a clear option and verify that it represents the actual item and follows the destination marketplace's title rules.",
    howTo: ["Enter the product name or primary term.", "Add a verified benefit and target customer when relevant.", "Generate title options and check length, accuracy and marketplace requirements."],
    useCases: ["Draft titles for a product catalogue.", "Compare ways to highlight a product's main use or benefit."],
    limitations: "The tool does not verify product claims, keyword demand, marketplace policy or title performance.",
    faqs: [
      faq("What should a product title contain?", "Lead with the product identity and include only attributes that help a shopper distinguish it."),
      faq("Should I include keywords in a product title?", "Use relevant terms naturally when they help identify the item. Avoid repetition and unsupported claims."),
      faq("Do marketplaces have title rules?", "Yes. Check the current rules of the destination marketplace for length, prohibited wording and required attributes."),
    ],
    related: ["product-description-generator", "feature-benefit-generator", "title-generator"],
  },
  "prompt-generator": {
    name: "Prompt Generator", cluster: "prompts-and-instructions", primaryKeyword: "AI prompt generator",
    supportingKeywords: ["write prompts for AI", "prompt template generator", "structured AI instructions"],
    seoTitle: "Prompt Generator | enV", metaDescription: "Create a structured AI prompt from a task, audience and tone, with space for the context and output you need.",
    cardDescription: "Create structured prompts for an AI task from the goal and audience.",
    directAnswer: "The enV Prompt Generator turns a task description, audience and tone into a structured instruction for an AI system. Add context, constraints and the required output format so the prompt explains what a useful response should contain.",
    howTo: ["Describe the task the AI system should perform.", "Specify the intended audience and tone.", "Generate the prompt, then add context, constraints, examples and the required output format."],
    useCases: ["Prepare a structured prompt for a writing task.", "Create reusable instructions for a recurring workflow."],
    limitations: "A well-structured prompt cannot guarantee a correct response. Check the output and avoid submitting sensitive information unless the destination service and its data handling are suitable.",
    faqs: [
      faq("What makes an AI prompt clear?", "State the goal, provide relevant context, define constraints, describe the expected format and explain how to check the output."),
      faq("Should a prompt include examples?", "Examples can clarify style or structure when relevant and when they do not introduce facts that should not be assumed."),
      faq("Will a generated prompt guarantee accurate AI output?", "No. Review generated responses and verify factual or consequential information independently."),
    ],
    related: ["prompt-improver", "content-brief-generator", "blog-outline-generator"],
  },
  "prompt-improver": {
    name: "Prompt Improver", cluster: "prompts-and-instructions", primaryKeyword: "AI prompt improver",
    supportingKeywords: ["improve an AI prompt", "rewrite prompt for better results", "make prompts more specific"],
    seoTitle: "Prompt Improver | enV", metaDescription: "Rewrite an existing prompt with clearer context, constraints, tone and output requirements while preserving its intent.",
    cardDescription: "Make an existing prompt more specific and structured.",
    directAnswer: "The enV Prompt Improver rewrites an existing instruction to make its goal, context and expected output clearer. Review the improved version to confirm that it preserves your intent and does not add unsupported requirements.",
    howTo: ["Paste the existing prompt or instruction.", "Describe the intended audience and preferred tone.", "Generate an improved version, then check the goal, constraints, placeholders and output format."],
    useCases: ["Clarify a broad request before sending it to an AI tool.", "Add structure to a recurring prompt used by a team."],
    limitations: "The tool can improve wording and structure but cannot confirm that the task itself is safe, feasible or factually correct.",
    faqs: [
      faq("What should I include in a prompt to improve?", "Include the original instruction and relevant context about the audience, constraints and desired format."),
      faq("Will the improved prompt preserve my intent?", "It is designed to preserve the supplied intent, but compare the result with the original before using it."),
      faq("Does a better prompt guarantee better results?", "No. Prompt clarity helps define the task, but results still depend on the model, source information and review."),
    ],
    related: ["prompt-generator", "blog-outline-generator", "content-brief-generator"],
  },
  "pros-cons-generator": {
    name: "Pros And Cons Generator", cluster: "meetings-and-decisions", primaryKeyword: "pros and cons generator",
    supportingKeywords: ["pros and cons list maker", "decision comparison worksheet", "advantages and disadvantages list"],
    seoTitle: "Pros and Cons Generator | enV", metaDescription: "Create a decision worksheet that separates supplied upsides, risks and criteria for comparing an option.",
    cardDescription: "Turn a decision topic into a structured pros-and-cons worksheet.",
    directAnswer: "The enV Pros And Cons Generator organizes a decision into upside, risk and decision-criteria sections. Add the evidence you have, identify what remains uncertain and use the worksheet to support a discussion rather than treating it as an automatic decision.",
    howTo: ["Describe the option or decision being considered.", "List observed upsides, known risks and comparison criteria.", "Generate the worksheet and separate evidence from assumptions that need checking."],
    useCases: ["Prepare a team decision discussion.", "Compare alternatives before a small, reversible test."],
    limitations: "The worksheet does not calculate probabilities, assess every consequence or decide which option is best. Important decisions need appropriate evidence and judgment.",
    faqs: [
      faq("What belongs in a pros-and-cons list?", "Record relevant advantages, drawbacks, costs, risks and criteria. Distinguish observed facts from expectations or assumptions."),
      faq("Can the tool choose the better option?", "No. It structures the information you provide. The decision depends on priorities, evidence and circumstances."),
      faq("How do I compare options fairly?", "Use the same decision criteria for each option and identify missing evidence before drawing a conclusion."),
    ],
    related: ["ai-meeting-agenda-generator", "meeting-action-items", "idea-generator"],
  },
  "resume-bullet-generator": {
    name: "Resume Bullet Generator", cluster: "writing-and-editing", primaryKeyword: "resume bullet generator",
    supportingKeywords: ["resume achievement statements", "CV bullet point writer", "turn job duties into resume bullets"],
    seoTitle: "Resume Bullet Generator | enV", metaDescription: "Turn a work responsibility into achievement-style resume bullet drafts using the result or metric you provide.",
    cardDescription: "Turn a duty or responsibility into achievement-style resume bullet drafts.",
    directAnswer: "The enV Resume Bullet Generator rewrites a responsibility as an achievement-style bullet using the duty and result details you provide. Add a real metric or outcome when available, then check that the wording accurately represents your work.",
    howTo: ["Describe the responsibility or task you performed.", "Add a verified result or metric when available.", "Generate bullet options and edit them to reflect your actual contribution and scope."],
    useCases: ["Improve the wording of a work-experience section.", "Create concise bullets for a CV or resume revision."],
    limitations: "The tool does not verify employment history or achievements. Never publish invented metrics, job titles, responsibilities or results.",
    faqs: [
      faq("What makes a strong resume bullet?", "Use a clear action, explain the scope of the work and include a measurable result when one can be supported."),
      faq("Should every resume bullet include a number?", "No. Use metrics when accurate and meaningful. A clear description of scope is better than an invented number."),
      faq("Can I use the same bullets for every application?", "Adapt the wording to the role and emphasize relevant experience without changing the facts."),
    ],
    related: ["bio-generator", "rewrite-helper", "email-generator"],
  },
  "rewrite-helper": {
    name: "Rewrite Helper", cluster: "writing-and-editing", primaryKeyword: "text rewriter",
    supportingKeywords: ["rewrite text in a different tone", "rephrase a paragraph", "rewrite sentences clearly"],
    seoTitle: "Rewrite Helper | enV", metaDescription: "Rewrite supplied text in a selected tone while keeping the original meaning available for review.",
    cardDescription: "Rewrite supplied text into a selected tone using the available writing controls.",
    directAnswer: "The enV Rewrite Helper rephrases text in a selected tone. Compare the result with the source to make sure important meaning, names, figures, qualifications and the writer's intended message have not changed.",
    howTo: ["Paste the text to revise.", "Choose the tone or style that fits the audience.", "Generate the rewrite and compare it with the original before using it."],
    useCases: ["Make a message more professional or approachable.", "Improve the clarity of a paragraph while keeping its purpose."],
    limitations: "Rewriting can alter nuance or omit details. Review meaning, quotations, technical terms and statements that need exact wording.",
    faqs: [
      faq("Can I rewrite text without changing its meaning?", "Use a clear instruction and compare the revised version with the source. Important details can still shift and need review."),
      faq("Can I choose a writing tone?", "Use the tone options available in the tool, then edit the wording for the intended audience and situation."),
      faq("Should quotations be rewritten?", "Do not alter direct quotations while presenting them as exact quotes. Preserve the source wording or label a paraphrase clearly."),
    ],
    related: ["expand-helper", "shorten-helper", "email-generator"],
  },
  "shorten-helper": {
    name: "Shorten Text Helper", cluster: "writing-and-editing", primaryKeyword: "text shortener",
    supportingKeywords: ["shorten a paragraph", "make text more concise", "reduce word count"],
    seoTitle: "Shorten Text Helper | enV", metaDescription: "Create a more concise version of supplied text using a target word count while preserving the main points for review.",
    cardDescription: "Create a concise version of supplied text using a target length.",
    directAnswer: "The enV Shorten Text Helper reduces supplied text toward a target word count. Review the shorter version against the original to confirm that essential details, qualifications and the intended meaning remain intact.",
    howTo: ["Paste the text you want to shorten.", "Set a target word count within the available range.", "Generate the concise version and compare its key points with the source."],
    useCases: ["Reduce a long paragraph for a short message.", "Prepare a shorter draft for a page or post."],
    limitations: "Shortening can remove context or qualifications. It is not a substitute for a complete factual summary when every detail matters.",
    faqs: [
      faq("Can I set a target word count?", "Yes. Use the target length control and check the final result because sentence boundaries may affect the exact count."),
      faq("Does shortening preserve every detail?", "No. A shorter version removes wording and may omit nuance. Compare it with the original before using it."),
      faq("Is shortening the same as summarizing?", "Shortening reduces supplied text. A summary may reorganize the main ideas and should be checked for complete coverage."),
    ],
    related: ["rewrite-helper", "expand-helper", "email-generator"],
  },
  "social-hook-generator": {
    name: "Social Hook Generator", cluster: "marketing-copy", primaryKeyword: "social media hook generator",
    supportingKeywords: ["social post opening lines", "content hook ideas", "short form video hook"],
    seoTitle: "Social Hook Generator | enV", metaDescription: "Create opening hooks for social posts and short-form content from a topic and intended audience.",
    cardDescription: "Create opening hooks for short-form social content.",
    directAnswer: "The enV Social Hook Generator creates opening-line ideas from a topic and audience. Use the options to explore ways to introduce a message, then confirm that the hook accurately represents the content that follows.",
    howTo: ["Enter the subject of the post or video.", "Describe the audience and the point you want to introduce.", "Generate opening options and select one that matches the actual content."],
    useCases: ["Draft an opening for a short video.", "Explore alternative first lines for a social post."],
    limitations: "A hook should not exaggerate or promise something the content does not deliver. The tool does not measure engagement or predict reach.",
    faqs: [
      faq("What is a social media hook?", "A hook is the opening line or moment that helps an audience understand why the content may be relevant."),
      faq("How do I make a hook more specific?", "Name the audience, problem, result or question that the content actually addresses."),
      faq("Does a stronger hook guarantee engagement?", "No. Performance depends on content, audience, timing, distribution and platform. Test alternatives using real results."),
    ],
    related: ["caption-generator", "tiktok-caption-helper", "ad-copy-generator"],
  },
  "tiktok-caption-helper": {
    name: "TikTok Caption Helper", cluster: "marketing-copy", primaryKeyword: "TikTok caption generator",
    supportingKeywords: ["TikTok caption ideas", "short video caption writer", "TikTok post copy"],
    seoTitle: "TikTok Caption Helper | enV", metaDescription: "Draft TikTok caption variations from a topic, audience, opening angle and requested call to action.",
    cardDescription: "Create short TikTok caption variations from a topic and opening angle.",
    directAnswer: "The enV TikTok Caption Helper drafts caption variations from a topic, audience, opening angle and call to action. Adapt the result to the actual video and review current platform conventions before posting.",
    howTo: ["Describe the video topic and intended audience.", "Add an opening angle and call to action where relevant.", "Generate caption options and check that they accurately represent the video."],
    useCases: ["Draft captions for an educational short video.", "Prepare alternative copy for a product or creator post."],
    limitations: "The tool does not predict reach, verify trends or guarantee performance. Check current platform rules and remove irrelevant hashtags or claims.",
    faqs: [
      faq("What should a TikTok caption include?", "Use concise context that helps viewers understand the video, and add a relevant next step only when it fits."),
      faq("Should I add hashtags to every caption?", "Use relevant tags when they help describe the topic. Avoid unrelated or misleading hashtags."),
      faq("Can I reuse a caption on another platform?", "Review the audience, format, length and current platform conventions before reusing it."),
    ],
    related: ["caption-generator", "social-hook-generator", "youtube-description-helper"],
  },
  "title-generator": {
    name: "Title Generator", cluster: "video-publishing", primaryKeyword: "title generator",
    supportingKeywords: ["headline generator", "article title ideas", "content title maker"],
    seoTitle: "Title Generator | enV", metaDescription: "Generate headline options from a topic and audience, then select a title that accurately reflects the content.",
    cardDescription: "Create headline options from a topic and intended audience.",
    directAnswer: "The enV Title Generator creates headline options from a topic and audience. Choose a title that tells readers what the content covers, then check that it does not overstate the subject or promise information the page does not provide.",
    howTo: ["Enter the topic or main subject.", "Describe the intended audience.", "Generate title options and edit the strongest one to match the final content."],
    useCases: ["Draft article and blog post headlines.", "Explore alternative titles for a content page."],
    limitations: "The tool does not measure search demand, predict click-through rate or verify that a headline accurately represents an unfinished article.",
    faqs: [
      faq("What makes a good headline?", "A useful headline is specific, understandable and representative of the content that follows."),
      faq("Should I include a keyword in a title?", "Include the main topic naturally when it helps readers understand the page. Do not force unrelated terms."),
      faq("Is a title generator the same as a YouTube title tool?", "This tool creates general headline options. Use the YouTube Title Helper when the title is specifically for a YouTube video."),
    ],
    related: ["youtube-title-helper", "blog-outline-generator", "meta-description-generator"],
  },
  "youtube-description-helper": {
    name: "YouTube Description Helper", cluster: "video-publishing", primaryKeyword: "YouTube description generator",
    supportingKeywords: ["YouTube video description template", "video description writer", "YouTube chapters and links"],
    seoTitle: "YouTube Description Helper | enV", metaDescription: "Draft a YouTube video description from a topic, key points, chapter timestamps, links and a viewer next step.",
    cardDescription: "Outline a YouTube description from a topic and the details you supply.",
    directAnswer: "The enV YouTube Description Helper organizes a video topic, audience, key points, chapter timestamps, links and a viewer next step into a description draft. Check every link and timestamp against the published video.",
    howTo: ["Enter the video topic and intended audience.", "Add key points, timestamps and verified links.", "Generate the description and check each detail against the finished video."],
    useCases: ["Prepare a description for an educational video.", "Organize chapters and resource links for a tutorial."],
    limitations: "The helper does not inspect the video or verify links, chapter timings, claims or current YouTube requirements.",
    faqs: [
      faq("What should a YouTube description contain?", "Summarize the video, identify useful resources, include accurate chapter timestamps and state one clear next step."),
      faq("Does the tool create chapter timestamps automatically?", "No. Enter the timestamps you want included and verify them against the published video."),
      faq("Should I check links before publishing?", "Yes. Open each link, confirm the destination and check that you have permission to share it."),
    ],
    related: ["youtube-title-helper", "tiktok-caption-helper", "title-generator"],
  },
  "youtube-title-helper": {
    name: "YouTube Title Helper", cluster: "video-publishing", primaryKeyword: "YouTube title generator",
    supportingKeywords: ["YouTube video title ideas", "video headline generator", "YouTube title options"],
    seoTitle: "YouTube Title Helper | enV", metaDescription: "Create YouTube title options from a video topic, audience, keyword and angle, then check accuracy and length.",
    cardDescription: "Create YouTube title options from a video topic, audience and angle.",
    directAnswer: "The enV YouTube Title Helper creates title options from a video topic, audience, keyword and angle. Compare the options with the actual video, keep wording accurate and check current platform guidance before publishing.",
    howTo: ["Enter the video topic and intended audience.", "Add a primary keyword and video angle when useful.", "Generate options and check their accuracy, clarity and length before publishing."],
    useCases: ["Draft alternative titles for a tutorial.", "Explore ways to make a video topic more specific."],
    limitations: "The helper does not predict views, search position or click-through rate. Platform guidance and audience response can change.",
    faqs: [
      faq("What makes a useful YouTube title?", "Describe the video's actual subject in clear language and make the most relevant detail easy to understand."),
      faq("Should I put the keyword first?", "Place the main phrase where it reads naturally and helps explain the video. Clarity is more important than awkward repetition."),
      faq("Does the title helper predict video performance?", "No. Compare alternatives with audience feedback and actual analytics rather than treating a generated title as a forecast."),
    ],
    related: ["youtube-description-helper", "title-generator", "tiktok-caption-helper"],
  },
};

export function isAiMicroToolId(value: string): value is AiMicroToolId {
  return Object.hasOwn(AI_MICRO_TOOL_DISCOVERY, value);
}
export function aiMicroToolDiscoveryFor(toolId: string): AiMicroToolDiscoveryEntry | undefined {
  return isAiMicroToolId(toolId) ? AI_MICRO_TOOL_DISCOVERY[toolId] : undefined;
}
export function aiMicroToolDescription(toolId: string): string | undefined {
  return aiMicroToolDiscoveryFor(toolId)?.cardDescription;
}
export function aiMicroToolSeoTitle(toolId: string): string | undefined {
  return aiMicroToolDiscoveryFor(toolId)?.seoTitle;
}
export function aiMicroToolMetaDescription(toolId: string): string | undefined {
  return aiMicroToolDiscoveryFor(toolId)?.metaDescription;
}
