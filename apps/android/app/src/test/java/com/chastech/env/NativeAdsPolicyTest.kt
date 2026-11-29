package com.chastech.env

import com.chastech.env.data.EngineInfo
import com.chastech.env.data.ToolRecord
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NativeAdsPolicyTest {
    private fun tool(
        id: String = "video-settings",
        name: String = "Video Settings",
        description: String = "Configure local playback settings.",
        category: String = "video",
        tags: List<String> = emptyList(),
        keywords: List<String> = emptyList(),
        requiresBackend: Boolean = false,
        engineType: String = "video",
    ) = ToolRecord(
        id = id,
        name = name,
        slug = id,
        description = description,
        category = category,
        keywords = keywords,
        tags = tags,
        icon = "Video",
        popularity = 0,
        featured = false,
        clientSide = true,
        requiresBackend = requiresBackend,
        requiresAuth = false,
        status = "active",
        related = emptyList(),
        engine = EngineInfo(type = engineType, id = id),
    )

    @Test
    fun onlineTokenPriceApprovalUsesItsOwnManifestAndDoesNotRequireOfflineEligibility() {
        val approvedPrices = setOf("premium-video-renderer", "ai-studio")
        assertTrue(NativeAdsPolicy.hasApprovedTokenPrice("premium-video-renderer", approvedPrices))
        assertTrue(NativeAdsPolicy.hasApprovedTokenPrice("ai-studio", approvedPrices))
        assertFalse(NativeAdsPolicy.hasApprovedTokenPrice("premium-video-renderer", emptySet()))
        assertFalse(NativeAdsPolicy.hasApprovedTokenPrice("../wallet", approvedPrices))
    }

    @Test
    fun everyActiveToolRequiresMonetizedAccessEvenWhenItsPriceIsNotApproved() {
        assertTrue(NativeAdsPolicy.requiresMonetizedAccess(tool()))
        assertFalse(NativeAdsPolicy.requiresMonetizedAccess(tool().copy(status = "planned")))
    }

    @Test
    fun standardLocalToolsRemainEligible() {
        assertTrue(NativeAdsPolicy.isAdEligibleTool(tool()))
    }

    @Test
    fun studioLabAndSandboxExperiencesNeverQualify() {
        assertFalse(NativeAdsPolicy.isAdEligibleTool(tool(category = "studio")))
        assertFalse(NativeAdsPolicy.isAdEligibleTool(tool(category = "labs")))
        assertFalse(NativeAdsPolicy.isAdEligibleTool(tool(description = "A sandbox for local experiments.")))
        assertFalse(NativeAdsPolicy.isAdEligibleTool(tool(description = "A laboratory for video processing.")))
    }

    @Test
    fun categoriesAndExecutionModesOutsideTheExplicitExclusionListRemainAdEligible() {
        for (category in listOf("health", "finance", "earnings", "fitness", "personal", "developer", "accessibility", "files", "audio", "video")) {
            assertTrue("Unexpected ad exclusion for $category", NativeAdsPolicy.isAdEligibleTool(tool(category = category)))
        }
        assertTrue(NativeAdsPolicy.isAdEligibleTool(tool(engineType = "url-media", requiresBackend = true)))
    }

    @Test
    fun requestedWorldLabUiUxStudioAndAiToolsAreExcluded() {
        assertFalse(NativeAdsPolicy.isAdEligibleTool(tool(id = "the-world-lab", name = "World Lab", category = "interactive")))
        assertFalse(NativeAdsPolicy.isAdEligibleTool(tool(id = "ux-ui-studio", name = "UI/UX Studio", category = "developer")))
        assertFalse(NativeAdsPolicy.isAdEligibleTool(tool(id = "ai-image-generator", name = "AI Image Generator", category = "image", engineType = "ai")))
    }

    @Test
    fun premiumAndFrontierClassificationsAreCheckedAcrossMetadata() {
        assertFalse(NativeAdsPolicy.isAdEligibleTool(tool(description = "High-end video rendering.")))
        assertFalse(NativeAdsPolicy.isAdEligibleTool(tool(description = "Premium video processing.")))
        assertFalse(NativeAdsPolicy.isAdEligibleTool(tool(tags = listOf("frontier"))))
        assertFalse(NativeAdsPolicy.isAdEligibleTool(tool(keywords = listOf("frontier model"))))
    }
}
