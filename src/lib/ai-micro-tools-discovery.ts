import type { ToolMeta } from "@/types/tool";

export type AiMicroSeoTier = "A" | "B" | "C";

export type AiMicroToolFaq = { question: string; answer: string };

export type AiMicroToolContent = {
  id: string;
  clusterId: string;
  tier: AiMicroSeoTier;
  primaryKeyword: string;
  seoTitle: string;
  summary: string;
  directAnswer: string;
  inputs: string;
  example: string;
  limitation: string;
  relatedToolIds: string[];
};

const records: AiMicroToolContent[] = [
  {
    id: "ad-copy-generator", clusterId: "marketing-social", tier: "B",
    primaryKeyword: "ad copy generator", seoTitle: "Ad Copy Generator for Campaigns | enV",
    summary: "Draft short promotional copy from a topic, audience, tone and main benefit.",
    directAnswer: "The Ad Copy Generator prepares short promotional copy variations from a campaign topic, intended audience, chosen tone and main benefit. Use the drafts to explore different ways to present an offer, then check every product statement, price, condition and call to action against the real campaign.",
    inputs: "Topic or subject, audience, tone and main benefit.",
    example: "Describe the product or campaign, name the intended audience, choose a tone and enter one supportable benefit. Compare the variations and adapt the strongest option to the actual offer and advertising channel.",
    limitation: "It does not verify product performance, customer outcomes, offer terms or advertising-policy compliance. Keep claims, eligibility details and destination links accurate.",
    relatedToolIds: ["social-hook-generator", "call-to-action-generator", "product-description-generator"],
  },
  {
    id: "ai-meeting-agenda-generator", clusterId: "work-writing", tier: "B",
    primaryKeyword: "meeting agenda generator", seoTitle: "AI Meeting Agenda Generator | enV",
    summary: "Turn a meeting goal, duration and topic list into a timed agenda.",
    directAnswer: "The Meeting Agenda Generator arranges a stated meeting goal and topic list into a timed agenda. Enter the intended duration and discussion points to create a starting order for the meeting, then adjust the allocation to fit the participants, decisions and time actually available.",
    inputs: "Meeting goal, duration in minutes and discussion topics.",
    example: "Write one clear meeting goal, enter the planned duration and list the topics in the order they should be considered. Review the time assigned to each topic and add any required decision owner or preparation note.",
    limitation: "The agenda is a planning draft. It does not know participant availability, meeting dependencies or the real time needed for each discussion unless you provide that context.",
    relatedToolIds: ["meeting-action-items", "content-brief-generator", "pros-cons-generator"],
  },
  {
    id: "alt-text-generator", clusterId: "accessibility-copy", tier: "A",
    primaryKeyword: "alt text generator", seoTitle: "Alt Text Generator and Draft Helper | enV",
    summary: "Prepare a concise text alternative from the image context supplied to the tool.",
    directAnswer: "Alt Text Helper prepares a draft text alternative for an image using the context supplied through the active tool form. Describe the meaningful subject and purpose, then edit the result so it communicates the information a person needs without adding decorative or unsupported detail.",
    inputs: "The image description or other image input requested by the active interface.",
    example: "Describe the main subject, relevant action and any information the image communicates in its surrounding context. Review the draft alongside the image and the page content before publishing it.",
    limitation: "A generated draft cannot determine the image's full purpose without context. Check whether the active interface requests a written description or an image input, and do not treat a draft as an accessibility conformance assessment.",
    relatedToolIds: ["caption-generator", "rewrite-helper", "content-brief-generator"],
  },
  {
    id: "bio-generator", clusterId: "marketing-social", tier: "B",
    primaryKeyword: "bio generator", seoTitle: "Short Bio Generator for Profiles | enV",
    summary: "Create short profile bio variations from a role, audience and tone.",
    directAnswer: "The Bio Generator creates short profile biography variations from a role or description of what you do, an intended audience and a selected tone. Use the options as a starting point for a profile or introduction, then verify names, credentials, experience and any professional claims.",
    inputs: "Role or description, audience, tone and requested number of options.",
    example: "Enter your actual role, describe who the profile is for and choose a tone. Compare the suggestions, keep details that accurately describe you and remove any wording that implies experience or credentials you have not supplied.",
    limitation: "The tool cannot verify identity, qualifications, employment history or achievements. Do not publish invented credentials or experience.",
    relatedToolIds: ["resume-bullet-generator", "title-generator", "social-hook-generator"],
  },
  {
    id: "blog-outline-generator", clusterId: "content-planning", tier: "B",
    primaryKeyword: "blog outline generator", seoTitle: "Blog Outline Generator for Article Planning | enV",
    summary: "Build an article outline from a topic, audience, goal and editorial angle.",
    directAnswer: "The Blog Outline Generator structures an article plan around a topic, target audience, goal and editorial angle. Add verified facts or points that must be included, then review the outline for a useful sequence, evidence gaps and a clear next step for the intended reader.",
    inputs: "Topic, audience, goal, editorial angle, supplied facts or points and reader next step.",
    example: "Enter the article topic and audience, define what the reader should learn, and provide verified points that must appear. Review the suggested sections and add sources before writing factual passages.",
    limitation: "An outline is not research. It does not independently verify facts, find sources or establish that a topic has search demand.",
    relatedToolIds: ["content-brief-generator", "idea-generator", "faq-generator"],
  },
  {
    id: "call-to-action-generator", clusterId: "marketing-social", tier: "B",
    primaryKeyword: "call to action generator", seoTitle: "Call to Action Generator | enV",
    summary: "Draft concise calls to action from a topic, requested action and benefit.",
    directAnswer: "The Call To Action Generator drafts concise prompts that ask an audience to take a stated action. Supply the topic, audience and action, and add a benefit only when it is accurate and supportable. Choose wording that matches the destination and the commitment being requested.",
    inputs: "Topic, audience, requested action, optional benefit and tone.",
    example: "State what the reader should do, such as register, compare, read or request information. Add a specific benefit only when the offer genuinely provides it, then check that the link or next step works.",
    limitation: "The tool does not create an offer, validate a destination or prove that a stated benefit will occur. Match the wording to the actual action and terms.",
    relatedToolIds: ["ad-copy-generator", "social-hook-generator", "product-description-generator"],
  },
  {
    id: "caption-generator", clusterId: "marketing-social", tier: "A",
    primaryKeyword: "social media caption generator", seoTitle: "Social Media Caption Generator | enV",
    summary: "Draft social captions from a topic and audience.",
    directAnswer: "The Caption Generator prepares short social-media caption options from a topic and intended audience. Use the variations to shape a post, then add any platform-specific context, factual details, links or disclosures that the final publication needs.",
    inputs: "Topic, audience and requested number of caption options.",
    example: "Describe the subject of the post and who should read it. Generate several options, then edit the opening, context and next step so the caption accurately reflects the content being shared.",
    limitation: "The captions are text drafts, not published posts. The tool does not connect to a social account or verify platform rules, hashtags, links or campaign claims.",
    relatedToolIds: ["tiktok-caption-helper", "social-hook-generator", "youtube-description-helper"],
  },
  {
    id: "content-brief-generator", clusterId: "content-planning", tier: "B",
    primaryKeyword: "content brief generator", seoTitle: "Content Brief Generator for Writers | enV",
    summary: "Create a reusable content brief from a topic, audience and goal.",
    directAnswer: "The Content Brief Generator turns a topic, target audience and content goal into a reusable starting brief. Add the intended tone and review the scope before handing it to a writer or production team; the brief should be completed with verified facts and project requirements.",
    inputs: "Topic, audience, goal and tone.",
    example: "Enter the subject, describe the intended reader and specify what the content should achieve. Review the resulting brief, then add the required sources, deliverable format, deadline and approval criteria.",
    limitation: "A brief does not constitute keyword research, fact-checking or a production schedule. Add project-specific evidence, constraints and approval requirements before treating it as final.",
    relatedToolIds: ["blog-outline-generator", "idea-generator", "faq-generator"],
  },
  {
    id: "email-generator", clusterId: "work-writing", tier: "A",
    primaryKeyword: "email draft generator", seoTitle: "Email Draft Generator | enV",
    summary: "Prepare a short email draft from its purpose and key points.",
    directAnswer: "The Email Draft Generator prepares a short email from the purpose of the message and the key points you supply. Use it to organise an introduction, update or request, then check the recipient, names, dates, attachments, tone and requested action before sending.",
    inputs: "Email purpose, key points and tone.",
    example: "Describe why the email is being sent and list the facts or requests that must be included. Review the subject and body, fill in recipient-specific details and remove any point that does not apply.",
    limitation: "The tool creates draft text; it does not send email, verify recipient addresses or confirm that an attachment is included. Check all details in your email client.",
    relatedToolIds: ["rewrite-helper", "call-to-action-generator", "meeting-action-items"],
  },
  {
    id: "expand-helper", clusterId: "text-refinement", tier: "C",
    primaryKeyword: "text expander", seoTitle: "Text Expansion Helper for Structured Drafts | enV",
    summary: "Turn brief notes into a fuller draft using audience, context and example details.",
    directAnswer: "Expand Text Helper turns short notes into a fuller structured draft by arranging the source text with audience, context, example and next-step prompts. Supply the supporting details you want included and replace any visible prompt with real information before reusing the result.",
    inputs: "Source text or notes, audience, context, supporting example and next step.",
    example: "Paste the notes you want to develop, explain why they matter, name the intended reader and add a real example. Review each section and replace every prompt with information you can support.",
    limitation: "The helper can structure supplied information but should not be treated as a source of missing evidence. Review bracketed prompts and remove any section that you cannot complete accurately.",
    relatedToolIds: ["rewrite-helper", "shorten-helper", "content-brief-generator"],
  },
  {
    id: "faq-generator", clusterId: "content-planning", tier: "A",
    primaryKeyword: "FAQ generator", seoTitle: "FAQ Generator with Answer Review | enV",
    summary: "Organise supplied questions and verified answers into an FAQ draft.",
    directAnswer: "The FAQ Generator organises a topic and a list of questions into a question-and-answer draft. Supply verified answers where available and review any unanswered item before publication; a question list or placeholder answer should never be presented as confirmed product or policy information.",
    inputs: "Topic, audience, questions and optional verified question-and-answer pairs.",
    example: "Enter the topic and add one question per line. Supply a confirmed answer for each question using the form's answer field, then review the result and resolve every unanswered item.",
    limitation: "The tool does not research or verify answers. Missing answers remain prompts for editorial completion and must not be published as facts.",
    relatedToolIds: ["blog-outline-generator", "content-brief-generator", "product-description-generator"],
  },
  {
    id: "feature-benefit-generator", clusterId: "product-seo", tier: "B",
    primaryKeyword: "feature to benefit converter", seoTitle: "Feature to Benefit Converter | enV",
    summary: "Map supplied product features to customer outcomes and supporting evidence.",
    directAnswer: "The Feature To Benefit Converter organises product features into customer-facing outcome statements. Provide the features and the real customer outcomes that correspond to them; review the evidence for every benefit rather than presenting an assumed advantage as a proven result.",
    inputs: "Product or service, audience, features and corresponding actual outcomes.",
    example: "Enter the product or service name and list one feature per line. Add the customer outcome that each feature genuinely supports and confirm the evidence before using the resulting copy.",
    limitation: "The converter cannot establish that a feature causes a particular customer outcome. Missing outcomes require editorial input and measured or otherwise supportable evidence.",
    relatedToolIds: ["product-description-generator", "ad-copy-generator", "product-title-generator"],
  },
  {
    id: "idea-generator", clusterId: "content-planning", tier: "B",
    primaryKeyword: "content idea generator", seoTitle: "Content Idea Generator for Topics and Audiences | enV",
    summary: "Suggest content angles and idea prompts from a topic and audience.",
    directAnswer: "The Idea Generator suggests content angles and prompts from a topic and intended audience. Use the suggestions to start a planning session, then check whether each idea is useful, distinct and supported by the evidence or experience available to the people creating the content.",
    inputs: "Topic and intended audience.",
    example: "Enter a topic and describe who the content is for. Review the suggested how-to, checklist, myth-versus-fact and other angles, then select only ideas that fit the audience and available evidence.",
    limitation: "Suggested ideas are prompts, not audience research or proof of demand. Validate relevance with the intended audience and confirm factual claims before publication.",
    relatedToolIds: ["blog-outline-generator", "content-brief-generator", "social-hook-generator"],
  },
  {
    id: "meeting-action-items", clusterId: "work-writing", tier: "B",
    primaryKeyword: "meeting action item formatter", seoTitle: "Meeting Action Item Formatter | enV",
    summary: "Structure rough action notes by owner, action, due date and priority.",
    directAnswer: "The Meeting Action Item Formatter turns rough notes into a structured action list. Add an owner, action, due date and priority where known, then review incomplete entries with the meeting participants so responsibilities and deadlines are confirmed rather than assumed.",
    inputs: "Action notes, optionally formatted as owner, action, due date and priority.",
    example: "Add one action per line. Use the Owner | Action | Due date | Priority format when those details are known, and check any placeholder or incomplete entry with the responsible person.",
    limitation: "The formatter does not assign responsibility, confirm deadlines or create tasks in a project-management system. Verify every owner and due date with the team.",
    relatedToolIds: ["ai-meeting-agenda-generator", "email-generator", "pros-cons-generator"],
  },
  {
    id: "meta-description-generator", clusterId: "product-seo", tier: "A",
    primaryKeyword: "meta description generator", seoTitle: "Meta Description Generator for Web Pages | enV",
    summary: "Draft a concise search snippet from a page topic and purpose.",
    directAnswer: "The Meta Description Generator drafts a concise search description from a page topic and a summary of its purpose. Describe what the page actually offers, then check the wording against the visible page content and avoid adding benefits or features that the page does not support.",
    inputs: "Page topic and page purpose or summary.",
    example: "Enter the subject of the page and summarise what visitors will find there. Review the suggested description for accuracy, clarity and duplication with other important pages on the same site.",
    limitation: "A meta description is a search snippet suggestion, not a ranking guarantee. Search engines may choose a different snippet, and the text must accurately describe the page.",
    relatedToolIds: ["product-description-generator", "title-generator", "blog-outline-generator"],
  },
  {
    id: "product-description-generator", clusterId: "product-seo", tier: "A",
    primaryKeyword: "product description generator", seoTitle: "Product Description Generator | enV",
    summary: "Draft product copy from a product name, features, audience and tone.",
    directAnswer: "The Product Description Generator prepares product copy from a product name, supplied features, audience and tone. Use it to organise a first draft, then verify specifications, compatibility, pricing, warranties and every performance statement against the actual product information.",
    inputs: "Product name, features or benefits, audience and tone.",
    example: "Enter the product name and list its actual features. Describe the intended customer, choose a tone and review the draft to ensure it does not introduce specifications or promises that were not supplied.",
    limitation: "The output does not verify specifications, safety claims, compatibility, warranties or customer outcomes. Confirm all product details against authoritative product information.",
    relatedToolIds: ["product-title-generator", "feature-benefit-generator", "ad-copy-generator"],
  },
  {
    id: "product-title-generator", clusterId: "product-seo", tier: "B",
    primaryKeyword: "product title generator", seoTitle: "Product Title Generator for Listings | enV",
    summary: "Create product-title variations from a product topic and stated benefit.",
    directAnswer: "The Product Title Generator creates title variations from a product topic, a specific benefit and an optional target customer or keyword. Compare the suggestions with the real listing requirements, keep essential identifying details and remove any unsupported or exaggerated wording.",
    inputs: "Product topic, optional benefit, target customer and primary keyword.",
    example: "Enter the product name or type, add a genuine differentiating benefit and the intended customer, then review the title options against the marketplace or catalogue title rules.",
    limitation: "The generator does not check inventory, marketplace policies, trademark availability or the accuracy of product attributes. Verify the final title in its destination catalogue.",
    relatedToolIds: ["product-description-generator", "meta-description-generator", "feature-benefit-generator"],
  },
  {
    id: "prompt-generator", clusterId: "prompt-workflow", tier: "A",
    primaryKeyword: "AI prompt generator", seoTitle: "Prompt Generator for Structured AI Instructions | enV",
    summary: "Build a structured task prompt with role, audience, style, context and output checks.",
    directAnswer: "The Prompt Generator turns a task into a structured instruction with a role, audience, style, context, requested output and quality check. Provide the goal and constraints clearly, then inspect the resulting prompt to ensure it preserves the intended task and does not invent missing facts.",
    inputs: "Task, audience and tone.",
    example: "Describe the task in one sentence, identify who the result is for and choose the intended tone. Review the generated role, task, context, output and check sections before using the prompt in another system.",
    limitation: "A prompt is an instruction, not the answer to the task. Its quality depends on the source context and constraints you provide; it does not verify facts or guarantee a particular model response.",
    relatedToolIds: ["prompt-improver", "content-brief-generator", "blog-outline-generator"],
  },
  {
    id: "prompt-improver", clusterId: "prompt-workflow", tier: "A",
    primaryKeyword: "prompt improver", seoTitle: "Prompt Improver for Clearer Instructions | enV",
    summary: "Rewrite an existing prompt with clearer context, constraints and output requirements.",
    directAnswer: "The Prompt Improver rewrites an existing request into a more specific instruction by organising its goal, context, constraints, tone, deliverable and quality checks. Review the suggested placeholders and replace them with accurate information before sending the improved prompt to another system.",
    inputs: "Existing prompt, audience and tone.",
    example: "Paste the prompt you want to improve, describe the intended audience and select a tone. Check that the revised instruction keeps the original intent and that every added placeholder is completed or removed.",
    limitation: "The tool cannot infer missing project facts or guarantee that another model follows the instruction. Review added assumptions and fill in any context placeholders.",
    relatedToolIds: ["prompt-generator", "content-brief-generator", "blog-outline-generator"],
  },
  {
    id: "pros-cons-generator", clusterId: "work-writing", tier: "C",
    primaryKeyword: "pros and cons generator", seoTitle: "Pros and Cons Generator for Decisions | enV",
    summary: "Arrange observed upsides, known risks and decision criteria into a worksheet.",
    directAnswer: "The Pros And Cons Generator organises a decision topic, observed upsides, known risks or costs and decision criteria into a comparison worksheet. Supply the evidence you have, distinguish facts from assumptions and review missing information before using the worksheet to support a decision.",
    inputs: "Option or decision, observed upsides, known risks or costs and criteria.",
    example: "State the decision and enter one observed upside, risk or cost per line. Add the criteria that matter, then check whether both options have been assessed against the same evidence.",
    limitation: "The worksheet does not research the options, score the evidence or recommend a decision. It reflects the information you supply and should not be treated as professional advice.",
    relatedToolIds: ["meeting-action-items", "ai-meeting-agenda-generator", "content-brief-generator"],
  },
  {
    id: "resume-bullet-generator", clusterId: "work-writing", tier: "A",
    primaryKeyword: "resume bullet generator", seoTitle: "Resume Bullet Generator for Work Experience | enV",
    summary: "Turn a supplied responsibility and result into achievement-style resume bullets.",
    directAnswer: "The Resume Bullet Generator turns a stated duty or responsibility and an optional result into achievement-style resume bullet drafts. Add a real outcome or metric when you have one, then make sure the wording describes work you actually performed and does not overstate your contribution.",
    inputs: "Duty or responsibility and an optional result or metric.",
    example: "Describe the work you performed and add a measurable result only when you can substantiate it. Review the suggested bullets, keep the most accurate one and tailor it to the role you are applying for.",
    limitation: "The generator cannot verify employment history or metrics. It may phrase supplied details strongly, so remove invented outcomes and keep every achievement accurate.",
    relatedToolIds: ["bio-generator", "email-generator", "rewrite-helper"],
  },
  {
    id: "rewrite-helper", clusterId: "text-refinement", tier: "C",
    primaryKeyword: "text rewrite tool", seoTitle: "Text Rewrite Helper for Tone and Clarity | enV",
    summary: "Prepare a tone-labelled review draft from supplied text.",
    directAnswer: "Rewrite Helper places supplied text into a tone-labelled review draft and adds an editing reminder. Compare it with the original, then make the actual wording changes needed to improve clarity while preserving names, figures, commitments and important qualifications.",
    inputs: "Text to revise and a selected tone.",
    example: "Paste the text, choose the tone you want to use as an editing target and review the returned draft. Make the wording changes yourself, keep technical terms and commitments intact, and correct any phrase that changes the original meaning.",
    limitation: "The current operation does not automatically rewrite each sentence; it labels the supplied text for a chosen-tone review. Edit the wording yourself and verify that meaning, figures, citations and required language remain accurate.",
    relatedToolIds: ["expand-helper", "shorten-helper", "email-generator"],
  },
  {
    id: "shorten-helper", clusterId: "text-refinement", tier: "A",
    primaryKeyword: "shorten text tool", seoTitle: "Shorten Text Helper for Concise Writing | enV",
    summary: "Create a shorter version of supplied text against a target word count.",
    directAnswer: "Shorten Text Helper creates a more concise version of supplied text using a target word count. Compare the shortened result with the original to confirm that essential context, caveats, definitions and instructions have not been removed.",
    inputs: "Source text and target word count.",
    example: "Paste the text, set a target word count and review the shortened result. Restore any essential detail that was omitted and confirm the final length using the destination's own counting rules.",
    limitation: "Shortening can remove qualifications or context, especially when important information appears late in the source. Review the complete result before replacing the original.",
    relatedToolIds: ["rewrite-helper", "expand-helper", "email-generator"],
  },
  {
    id: "social-hook-generator", clusterId: "marketing-social", tier: "C",
    primaryKeyword: "social media hook generator", seoTitle: "Social Media Hook Generator | enV",
    summary: "Draft opening hooks from a topic, audience, tone and main benefit.",
    directAnswer: "The Social Hook Generator creates opening lines for short-form content from a topic, audience, tone and stated benefit. Use a hook that accurately introduces the material that follows, and avoid exaggerated claims or attention-grabbing statements that the content cannot support.",
    inputs: "Topic, audience, tone and main benefit.",
    example: "Describe the content topic and intended audience, then provide the main benefit the post can genuinely deliver. Compare the opening lines and choose one that matches the actual post.",
    limitation: "A hook does not establish that a claim is true or predict engagement. Check that it represents the content fairly and does not promise an unsupported result.",
    relatedToolIds: ["caption-generator", "tiktok-caption-helper", "call-to-action-generator"],
  },
  {
    id: "tiktok-caption-helper", clusterId: "marketing-social", tier: "A",
    primaryKeyword: "TikTok caption generator", seoTitle: "TikTok Caption Helper for Short Videos | enV",
    summary: "Draft TikTok caption options with a topic, audience, hook and call to action.",
    directAnswer: "TikTok Caption Helper drafts short caption variations using a topic, audience, tone, opening angle and call to action. Adapt the result to the video and current platform requirements, and verify that any statement, tag or link is relevant to the published content.",
    inputs: "Topic, audience, tone, opening angle, call to action and number of options.",
    example: "Describe the video topic, specify who it is for, add an opening angle and write the action you want viewers to take. Review the generated options against the actual video before posting.",
    limitation: "The helper does not publish to TikTok, verify current platform rules or guarantee reach. Check current caption, link, disclosure and community requirements separately.",
    relatedToolIds: ["caption-generator", "social-hook-generator", "youtube-description-helper"],
  },
  {
    id: "title-generator", clusterId: "marketing-social", tier: "B",
    primaryKeyword: "title generator", seoTitle: "Title Generator for Headlines and Content | enV",
    summary: "Create headline options from a topic and intended audience.",
    directAnswer: "The Title Generator drafts headline options from a topic and intended audience. Use the suggestions to explore a clearer angle, then make sure the selected title accurately reflects the content and does not overpromise what the page, article or post provides.",
    inputs: "Topic, audience and requested number of options.",
    example: "Enter the subject and intended reader, generate several options and select a title that accurately summarises the content. Refine it for the channel where it will appear.",
    limitation: "The generator does not measure search demand, predict click-through rate or verify that the content fulfils the title's promise.",
    relatedToolIds: ["meta-description-generator", "blog-outline-generator", "youtube-title-helper"],
  },
  {
    id: "youtube-description-helper", clusterId: "platform-publishing", tier: "A",
    primaryKeyword: "YouTube description generator", seoTitle: "YouTube Description Helper | enV",
    summary: "Draft a video description from supplied points, chapters, links and a viewer action.",
    directAnswer: "YouTube Description Helper organises a video topic, audience, key points, optional chapters and links into a description draft. Check the video details, timestamps, resource destinations and viewer action against the final upload before publishing.",
    inputs: "Topic, audience, tone, video points, optional chapters and links, and viewer next step.",
    example: "Enter the video topic and audience, list the points covered, and add timestamps or resource links only when they match the finished video. Review the description in the publishing interface.",
    limitation: "The helper does not inspect the video, verify timestamps or check destination links. Confirm every chapter, resource and statement against the actual upload.",
    relatedToolIds: ["youtube-title-helper", "caption-generator", "tiktok-caption-helper"],
  },
  {
    id: "youtube-title-helper", clusterId: "platform-publishing", tier: "A",
    primaryKeyword: "YouTube title generator", seoTitle: "YouTube Title Helper for Video Headlines | enV",
    summary: "Draft YouTube title options from a topic, audience, keyword and video angle.",
    directAnswer: "YouTube Title Helper creates video headline options from a topic, audience, optional primary keyword and video angle. Compare the suggestions with the video's actual content, keep the most useful search phrase natural and avoid titles that promise material the video does not contain.",
    inputs: "Topic, audience, optional primary keyword, video angle and number of options.",
    example: "Describe the video topic and audience, add a primary phrase only when it accurately reflects the video, then supply the angle. Review title length, clarity and fit with the finished upload.",
    limitation: "The helper does not analyse YouTube search volume, predict views or check the finished video. Validate relevance and current platform rules separately.",
    relatedToolIds: ["youtube-description-helper", "title-generator", "caption-generator"],
  },
];

const byId = new Map(records.map((record) => [record.id, record]));

export const AI_MICRO_TOOL_IDS = records.map((record) => record.id);

export const AI_MICRO_TOOLS_CATEGORY = {
  title: "AI Writing Tools for Captions, Prompts & More | enV",
  description: "Explore enV's 28 AI micro-tools for captions, titles, bios, prompts, product copy, email drafts, outlines, agendas, alt-text drafts and other focused writing tasks. Review each tool's inputs, output and limitations.",
  directAnswer: "enV's AI micro-tools are a collection of focused writing and content utilities for creating or refining captions, titles, short bios, prompts, product copy, descriptions, email drafts, outlines, agendas and structured notes. Choose the tool that matches the task, enter the requested context, then review every claim and detail before reusing the result.",
  intro: "The collection is organised around the task you need to complete, not around a single model or provider. Individual tools expose different inputs and produce different draft formats. Priority A identifies the first pages to strengthen, B identifies supporting search intents and C covers narrower supporting tasks; these are editorial priorities, not measured search-volume or ranking claims. Follow the instructions and notices on the selected tool page, and verify the result before using it in a public or professional workflow.",
  faqs: [
    { question: "What are enV AI micro-tools?", answer: "They are focused writing and content utilities for tasks such as drafting captions, titles, bios, prompts, product copy, FAQs, meeting notes and text revisions. Each tool has its own inputs and intended output." },
    { question: "Do all tools in this category work the same way?", answer: "No. The tools have different forms, operations and outputs. Read the selected tool's instructions and processing notice instead of assuming every operation uses the same model, service or data path." },
    { question: "Are generated results ready to publish?", answer: "Treat generated content as a draft. Check facts, names, figures, links, claims, permissions and any terms that apply to the destination before publishing or sending it." },
    { question: "How should I choose a tool?", answer: "Choose by the task and required input: for example, a meta description for a page snippet, a product description for listing copy, or a meeting action formatter for owner-and-deadline notes." },
    { question: "Does structured data guarantee search visibility?", answer: "No. Accurate page content and structured data help describe a page, but they do not guarantee indexing, ranking, rich results or citations in an answer engine." },
  ] satisfies AiMicroToolFaq[],
};

export const AI_MICRO_TOOL_CLUSTERS = [
  { id: "marketing-social", label: "Marketing and social copy", description: "Draft profile text, social captions, hooks, headlines, promotional copy and calls to action." },
  { id: "product-seo", label: "Product copy and SEO", description: "Prepare product titles and descriptions, feature-to-benefit copy and page snippets." },
  { id: "content-planning", label: "Content planning and FAQs", description: "Turn topics and verified source points into briefs, outlines, questions and idea prompts." },
  { id: "work-writing", label: "Professional and work writing", description: "Structure emails, meeting plans, action notes, decision worksheets and resume bullets." },
  { id: "prompt-workflow", label: "Prompt design", description: "Create a structured task prompt or improve an existing instruction." },
  { id: "text-refinement", label: "Text refinement", description: "Expand, rewrite or shorten supplied text while checking that its meaning is preserved." },
  { id: "platform-publishing", label: "Video-platform descriptions and titles", description: "Prepare YouTube title and description drafts from details about the actual video." },
  { id: "accessibility-copy", label: "Alt text and image descriptions", description: "Prepare a text-alternative draft from the image context requested by the active interface." },
] as const;

export function aiMicroToolContent(id: string): AiMicroToolContent | undefined {
  return byId.get(id);
}

export function aiMicroToolSummary(id: string): string {
  return byId.get(id)?.summary ?? "Use this writing utility with the fields and instructions shown on its page.";
}

export function aiMicroToolSeoTitle(id: string): string {
  return byId.get(id)?.seoTitle ?? "AI Writing Utility | enV";
}

export function aiMicroToolSeoDescription(id: string): string {
  const record = byId.get(id);
  const description = record
    ? record.summary + " Review the result before reuse."
    : "Use the documented inputs and review the result before reuse.";
  return description.length <= 160 ? description : description.slice(0, 157).trimEnd() + "...";
}

export function aiMicroToolSearchTerms(id: string): string[] {
  const record = byId.get(id);
  if (!record) return [];
  return [...new Set([
    record.primaryKeyword,
    record.primaryKeyword + " online",
    record.summary,
    ...record.primaryKeyword.split(" ").filter((word) => word.length > 3),
  ])];
}

export function aiMicroToolTier(id: string): AiMicroSeoTier {
  return byId.get(id)?.tier ?? "C";
}

export function aiMicroToolFaqs(id: string): AiMicroToolFaq[] {
  const record = byId.get(id);
  if (!record) return [];
  return [
    {
      question: "What information should I enter?",
      answer: "Provide " + record.inputs.charAt(0).toLowerCase() + record.inputs.slice(1) + " Use details that match the task and the destination where the draft will be used.",
    },
    {
      question: "What should I check before using the result?",
      answer: record.limitation + " Review the complete output and confirm all important details against a reliable source.",
    },
  ];
}

export function aiMicroToolGuide(id: string) {
  const record = byId.get(id);
  if (!record) return null;
  return {
    source: "operation-specific" as const,
    overview: record.directAnswer,
    example: record.example,
    validation: record.limitation,
    steps: [
      "Read the purpose and the input labels shown by " + id + ".",
      "Provide " + record.inputs.charAt(0).toLowerCase() + record.inputs.slice(1),
      "Generate the draft and review the complete result against the source information you supplied.",
      "Verify facts, names, numbers, links and destination requirements before copying or publishing the result.",
    ],
  };
}

export function aiMicroToolClusters(tools: readonly ToolMeta[]) {
  return AI_MICRO_TOOL_CLUSTERS.map((cluster) => ({
    ...cluster,
    tools: tools
      .filter((tool) => byId.get(tool.id)?.clusterId === cluster.id)
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
  })).filter((cluster) => cluster.tools.length > 0);
}

export function aiMicroToolRelatedTools(tool: ToolMeta, tools: readonly ToolMeta[]): ToolMeta[] {
  const ids = byId.get(tool.id)?.relatedToolIds ?? [];
  return ids.map((id) => tools.find((candidate) => candidate.id === id)).filter((candidate): candidate is ToolMeta => Boolean(candidate));
}

export function assertAiMicroToolCoverage(tools: readonly ToolMeta[]): void {
  const actual = tools.filter((tool) => tool.category === "ai").map((tool) => tool.id).sort();
  const expected = [...AI_MICRO_TOOL_IDS].sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error("AI micro-tools SEO coverage mismatch. Expected " + expected.length + " mapped tools; found " + actual.length + ".");
  }
  for (const record of records) {
    if (!record.directAnswer || !record.inputs || !record.example || !record.limitation || !record.primaryKeyword || record.relatedToolIds.length < 2) {
      throw new Error("Incomplete AI micro-tool discovery record: " + record.id);
    }
  }
}
