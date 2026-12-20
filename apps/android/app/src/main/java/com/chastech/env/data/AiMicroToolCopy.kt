package com.chastech.env.data

/**
 * Reviewed native-facing descriptions for AI micro-tools.
 *
 * These replace legacy catalogue wording that described one processing mode as
 * local/offline or implied that every operation uses the same provider.
 */
internal object AiMicroToolCopy {
    val toolIds: Set<String> = setOf(
        "ad-copy-generator", "ai-meeting-agenda-generator", "alt-text-generator", "bio-generator",
        "blog-outline-generator", "call-to-action-generator", "caption-generator", "content-brief-generator",
        "email-generator", "expand-helper", "faq-generator", "feature-benefit-generator", "idea-generator",
        "meeting-action-items", "meta-description-generator", "product-description-generator", "product-title-generator",
        "prompt-generator", "prompt-improver", "pros-cons-generator", "resume-bullet-generator", "rewrite-helper",
        "shorten-helper", "social-hook-generator", "tiktok-caption-helper", "title-generator",
        "youtube-description-helper", "youtube-title-helper"
    )

    fun descriptionFor(id: String): String? = when (id) {
        "ad-copy-generator" -> "Draft short promotional copy from a topic, audience, tone and stated benefit."
        "ai-meeting-agenda-generator" -> "Organise a meeting goal, duration and discussion topics into a timed agenda."
        "alt-text-generator" -> "Prepare an alt-text draft from the image context requested by the tool."
        "bio-generator" -> "Create short profile biography options from a role, audience and tone."
        "blog-outline-generator" -> "Build an article outline from a topic, audience, goal and key points."
        "call-to-action-generator" -> "Draft concise calls to action from a topic and requested action."
        "caption-generator" -> "Draft social captions from a topic and audience."
        "content-brief-generator" -> "Create a reusable content brief from a topic, audience and goal."
        "email-generator" -> "Prepare a short email draft from its purpose and key points."
        "expand-helper" -> "Turn short notes into a fuller structured draft with supplied context and examples."
        "faq-generator" -> "Organise supplied questions and answers into an FAQ draft for review."
        "feature-benefit-generator" -> "Arrange supplied product features into customer-facing outcome statements."
        "idea-generator" -> "Suggest content angles and prompts from a topic and intended audience."
        "meeting-action-items" -> "Structure rough meeting notes by owner, action, due date and priority."
        "meta-description-generator" -> "Draft a concise search description from a page topic and purpose."
        "product-description-generator" -> "Prepare product copy from a name, supplied features, audience and tone."
        "product-title-generator" -> "Create product title options from a topic and stated benefit."
        "prompt-generator" -> "Build a structured task prompt with audience, context and output requirements."
        "prompt-improver" -> "Organise an existing prompt into clearer context, constraints and output requirements."
        "pros-cons-generator" -> "Arrange supplied upsides, risks and criteria into a decision worksheet."
        "resume-bullet-generator" -> "Turn a stated responsibility and result into achievement-style resume bullets."
        "rewrite-helper" -> "Prepare a tone-labelled review draft from supplied text."
        "shorten-helper" -> "Create a concise version of supplied text against a target word count."
        "social-hook-generator" -> "Draft opening lines for short-form content from a topic and audience."
        "tiktok-caption-helper" -> "Draft TikTok caption options from a video topic, audience and viewer action."
        "title-generator" -> "Create headline options from a topic and intended audience."
        "youtube-description-helper" -> "Organise a video topic, key points, optional chapters and links into a description draft."
        "youtube-title-helper" -> "Draft YouTube title options from a topic, audience, keyword and video angle."
        else -> null
    }
}

internal fun ToolRecord.discoveryDescription(): String =
    if (category.equals("ai", ignoreCase = true)) AiMicroToolCopy.descriptionFor(id) ?: description
    else description
