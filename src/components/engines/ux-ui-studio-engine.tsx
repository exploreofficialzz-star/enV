import { StudioFader } from "./ux-ui-studio-fader";
import { StudioRepeatButton } from "./ux-ui-studio-repeat-button";
import { studioSearchTerms, matchesStudioSearch, studioSearchIncludes } from "@/lib/engines/ux-ui-studio-search";
import { studioImagePixel } from "@/lib/engines/ux-ui-studio-geometry";
import { StudioChromaPicker } from "./ux-ui-studio-chroma-picker";
import { editStudioImage } from "./ux-ui-studio-image";
import { StudioImageRepair } from "./ux-ui-studio-image-repair";
import { StudioScreenshotImport, type StudioScreenshotImportResult } from "./ux-ui-studio-screenshot-import";
import { StudioShapeStyle } from "./ux-ui-studio-shape-style";
import { studioFontWeightRange } from "@/lib/engines/studio-font-metadata";
import { packStudioProjectAssets, unpackStudioProjectAssets } from "@/lib/engines/ux-ui-studio-storage";
import { saveArtboard } from "@/lib/game-studio/storage";
import { StudioTextStyle } from "./ux-ui-studio-text-style";
import { roundedRectanglePath, shapeStrokeDasharray, type CornerRadii, type ShapeBorderStyle } from "@/lib/engines/ux-ui-studio-shape-style";
import { createResponsiveDesign, responsiveElements, commitResponsiveElements, resetResponsiveDevice, hasResponsiveOverrides, restoreResponsiveDesign, cloneResponsiveDesign, remapResponsiveScreenLinks, type ResponsiveDesign, type ResponsiveEditMode } from "@/lib/engines/ux-ui-studio-responsive";
import { mergeStudioVectorLayers, isStudioMergeableLayer } from "@/lib/engines/ux-ui-studio-merge";
import { STUDIO_SHAPE_PRESETS, searchStudioShapes } from "@/lib/engines/ux-ui-studio-shapes";
import { generateHtmlProject, generateKotlinProject, generateReactProject, generateSwiftProject, sourceName } from "@/lib/engines/ux-ui-studio-codegen";
import { auditUxUiStudioTextContrast } from "@/lib/engines/ux-ui-studio-qa";
import { ToolkitPreview } from "./ux-ui-toolkit-preview";
import { FontPreview, StudioIconPreview, getStudioIcon, getBundledStudioIconNames, BUNDLED_STUDIO_FONTS, loadStudioFont, loadSystemStudioFont } from "./ux-ui-studio-assets";
import { Logo } from "@/components/brand/logo";
import { parseUxUiStudioChartData } from "@/lib/engines/ux-ui-studio-chart";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useToolExecutionTelemetry } from "@/components/tools/tool-execution-context";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, CircleHelp, Copy, Download, FileJson, FileOutput, ImagePlus, LogOut, Maximize2, Minimize2, Redo2, Undo2,
  Grid2X2, Layers, LayoutTemplate, Monitor, Palette, Plus, Search, Shapes, Smartphone, Tablet, Type,
  Trash2, X, ZoomIn, ZoomOut, RotateCw,
} from "lucide-react";

type DeviceTarget = "mobile" | "tablet" | "desktop";
type PanelTab = "toolkits" | "components" | "icons" | "shapes" | "fonts" | "presets" | "tokens";
type InspectorTab = "design" | "spec";
type LayerKind = "text" | "button" | "card" | "input" | "image" | "icon" | "rect" | "ellipse" | "divider" | "navbar" | "tabbar" | "row" | "checkbox" | "avatar" | "badge" | "switch" | "toggle" | "progress" | "slider" | "radio" | "dropdown" | "search" | "textarea" | "table" | "chart" | "modal" | "breadcrumb" | "tooltip" | "list" | "video" | "logo" | "tabs" | "menu" | "spacer" | "triangle" | "diamond" | "hexagon" | "star" | "line" | "pill";
type Align = "left" | "center" | "right";
type HorizontalConstraint = "left" | "center" | "right" | "stretch";
type VerticalConstraint = "top" | "center" | "bottom" | "stretch";
type DesignTokens = { colors: Array<{ name: string; value: string }>; typography: Array<{ name: string; fontFamily: string; fontSize: number; fontWeight: number; lineHeight: number }>; spacing: number[] };

type DesignLayer = {
  id: string; kind: LayerKind; name: string; x: number; y: number; width: number; height: number; rotation?: number;
  text: string; iconName: string; iconSvg: string; iconViewBox: string; imageDataUrl: string; imageOriginalDataUrl?: string; imageEditMaxEdge?: number; fontDataUrl: string;
  iconLicense: string; iconAuthor: string;
  color: string; background: string; borderColor: string; borderWidth: number; radius: number;
  cornerRadii?: CornerRadii; borderStyle?: ShapeBorderStyle;
  padding: number; marginTop: number; marginRight: number; marginBottom: number; marginLeft: number;
  fontFamily: string; fontSize: number; fontWeight: number; lineHeight: number; letterSpacing: number;
  textAlign: Align; opacity: number; shadow: boolean;
  horizontalConstraint: HorizontalConstraint; verticalConstraint: VerticalConstraint;
  minWidth: number; maxWidth: number; visibleOn: DeviceTarget[];
  referenceWidth: number; referenceHeight: number; componentKey: string;
  display?: string; cursor?: string; zIndex?: number; transitionDuration?: number;
  hoverColor?: string; activeColor?: string; focusColor?: string;
  hidden?: boolean; locked?: boolean; groupId?: string; prototypeTargetScreenId?: string;
};

type SavedProject = {
  id?: string; schemaVersion: 2; name: string; target: DeviceTarget; background: string;
  viewport: { width: number; height: number };
  breakpoints: { mobile: number; tablet: number; desktop: number };
  tokens: DesignTokens; reusableComponents: DesignLayer[];
  elements: DesignLayer[]; updatedAt: string;
  screens?: DesignScreen[]; activeScreenId?: string;
  description?: string; category?: string; isFavorite?: boolean;
  responsiveDesign?: ResponsiveDesign<DesignLayer>;
  reconstruction?: { sourceName: string; warnings: string[]; stats: { textLines: number; shapes: number; imageRegions: number; ocrConfidence: number } };
};

type DesignScreen = {
  id: string; name: string; target: DeviceTarget; background: string;
  customArtboard: boolean; customWidth: number; customHeight: number;
  elements: DesignLayer[]; updatedAt: string;
  responsiveDesign?: ResponsiveDesign<DesignLayer>;
  reconstruction?: SavedProject["reconstruction"];
};

type DesignHistory = { elements: DesignLayer[]; responsiveDesign: ResponsiveDesign<DesignLayer>; target: DeviceTarget; customArtboard: boolean; customWidth: number; customHeight: number; background: string };

const TEXT_LAYER_KINDS: string[] = ["text", "button", "card", "input", "navbar", "tabbar", "row", "badge", "dropdown", "search", "textarea", "table", "chart", "modal", "breadcrumb", "tooltip", "list", "video", "logo", "tabs", "menu", "avatar"];

const DEFAULT_TOKENS: DesignTokens = {
  colors: [
    { name: "primary", value: "#2563EB" }, { name: "surface", value: "#FFFFFF" },
    { name: "text", value: "#111827" }, { name: "muted", value: "#64748B" },
    { name: "border", value: "#E5E7EB" },
  ],
  typography: [
    { name: "heading", fontFamily: "Inter", fontSize: 24, fontWeight: 700, lineHeight: 1.2 },
    { name: "body", fontFamily: "Inter", fontSize: 16, fontWeight: 400, lineHeight: 1.5 },
    { name: "label", fontFamily: "Inter", fontSize: 12, fontWeight: 600, lineHeight: 1.35 },
  ],
  spacing: [4, 8, 12, 16, 24, 32, 48],
};
const DESIGN_BREAKPOINTS = { mobile: 480, tablet: 768, desktop: 1024 };

const STORAGE_KEY = "env-ux-ui-studio-project-v1";
const DRAFTS_STORAGE_KEY = "env-ux-ui-studio-drafts-v1";
const DEVICE_TARGET_STORAGE_KEY = "env-ux-ui-studio-device-target-v1";
type FontLibraryItem = { family: string; category: "Sans serif" | "Serif" | "Monospace" | "Display" | "Handwriting" | "System"; provider: "google" | "system"; id?: string; weights?: number[]; styles?: string[]; variable?: boolean };
type FontsourceFontRecord = { id?: string; family?: string; category?: string; weights?: number[]; styles?: string[]; variable?: boolean };
function fontsourceCategory(value: string | undefined): FontLibraryItem["category"] {
  const category = (value || "").toLowerCase();
  if (category.includes("serif") && !category.includes("sans")) return "Serif";
  if (category.includes("mono")) return "Monospace";
  if (category.includes("display")) return "Display";
  if (category.includes("hand") || category.includes("script")) return "Handwriting";
  return "Sans serif";
}
const FONT_LIBRARY: FontLibraryItem[] = [
  ...["Inter","Roboto","Open Sans","Lato","Montserrat","Poppins","Nunito","Source Sans 3","Work Sans","DM Sans","Manrope","Plus Jakarta Sans","Urbanist","Outfit","IBM Plex Sans","Noto Sans","Ubuntu","Rubik","Mulish","Quicksand","Barlow","Karla","Assistant","Fira Sans","Cabin","Raleway","Oxygen","PT Sans","Titillium Web"].map((family)=>({family,category:"Sans serif" as const,provider:"google" as const})),
  ...["Merriweather","Playfair Display","Lora","PT Serif","Libre Baskerville","Roboto Slab","Fraunces","Cormorant Garamond","Crimson Text","Bitter","DM Serif Display","Source Serif 4"].map((family)=>({family,category:"Serif" as const,provider:"google" as const})),
  ...["JetBrains Mono","Fira Code","IBM Plex Mono","Source Code Pro","Space Mono","Inconsolata","Roboto Mono","Noto Sans Mono"].map((family)=>({family,category:"Monospace" as const,provider:"google" as const})),
  ...["Oswald","Bebas Neue","Archivo Black","Anton","Space Grotesk","Syne","Bodoni Moda","Abril Fatface"].map((family)=>({family,category:"Display" as const,provider:"google" as const})),
  ...["Caveat","Pacifico","Dancing Script","Satisfy"].map((family)=>({family,category:"Handwriting" as const,provider:"google" as const})),
  ...["system-ui","Arial","Helvetica","Georgia","Times New Roman","Courier New","SF Pro Display","SF Pro Text","Avenir Next","Menlo"].map((family)=>({family,category:"System" as const,provider:"system" as const})),
];
const FONT_OPTIONS = FONT_LIBRARY.map((font)=>font.family);
const ICON_SET_OPTIONS = [
  {prefix:"all",label:"All styles"},
  {prefix:"lucide",label:"Lucide · clean line"},
  {prefix:"tabler",label:"Tabler · outline"},
  {prefix:"material-symbols",label:"Material Symbols"},
  {prefix:"mdi",label:"Material Design"},
  {prefix:"ph",label:"Phosphor"},
  {prefix:"solar",label:"Solar"},
  {prefix:"carbon",label:"Carbon"},
  {prefix:"fa6-solid",label:"Font Awesome Solid"},
  {prefix:"heroicons",label:"Heroicons"},
  {prefix:"fluent",label:"Fluent"},
  {prefix:"iconamoon",label:"Iconamoon"},
  {prefix:"mingcute",label:"MingCute"},
] as const;
const ICON_BROWSE_CATEGORIES: Array<{name:string;description:string;icons:string[]}> = [
  {name:"Navigation",description:"Headers, menus, routes and wayfinding",icons:["lucide:house","tabler:home","material-symbols:home-rounded","mdi:home","ph:house","solar:home-linear","carbon:home","fa6-solid:house","heroicons:home","fluent:home-24-regular","iconamoon:home-light","mingcute:home-4-line","lucide:menu","tabler:menu-2","mdi:menu","ph:list","lucide:arrow-left","tabler:arrow-left","material-symbols:arrow-back-rounded","solar:alt-arrow-right-linear","lucide:chevron-down","tabler:chevron-down","mdi:chevron-down","ph:caret-down","lucide:layout-grid","tabler:apps","material-symbols:dashboard-rounded","solar:widget-2-linear"]},
  {name:"Actions",description:"Primary actions, editing, status and utilities",icons:["lucide:plus","tabler:plus","material-symbols:add-rounded","mdi:plus","ph:plus-bold","solar:add-square-linear","lucide:check","tabler:check","material-symbols:check-rounded","mdi:check-bold","ph:check-bold","lucide:x","tabler:x","material-symbols:close-rounded","mdi:close","lucide:pencil","tabler:edit","material-symbols:edit-rounded","mdi:pencil","ph:pencil-simple","lucide:trash-2","tabler:trash","material-symbols:delete-rounded","mdi:delete","lucide:copy","tabler:copy","material-symbols:content-copy-rounded","lucide:download","tabler:download","material-symbols:download-rounded"]},
  {name:"Forms",description:"Inputs, validation, passwords and settings",icons:["lucide:mail","tabler:mail","material-symbols:mail-rounded","mdi:email-outline","ph:envelope","lucide:lock","tabler:lock","material-symbols:lock-rounded","mdi:lock-outline","ph:lock-key","lucide:eye","tabler:eye","material-symbols:visibility-rounded","mdi:eye-outline","lucide:eye-off","tabler:eye-off","material-symbols:visibility-off-rounded","mdi:eye-off-outline","lucide:calendar","tabler:calendar","material-symbols:calendar-month-rounded","mdi:calendar-month","lucide:clock","tabler:clock","material-symbols:schedule-rounded","mdi:clock-outline","lucide:sliders-horizontal","tabler:adjustments","material-symbols:tune-rounded","mdi:tune-variant"]},
  {name:"Communication",description:"Chat, notifications, contact and collaboration",icons:["lucide:message-circle","tabler:message-circle","material-symbols:chat-bubble-rounded","mdi:message-outline","ph:chat-circle","lucide:bell","tabler:bell","material-symbols:notifications-rounded","mdi:bell-outline","lucide:phone","tabler:phone","material-symbols:call-rounded","mdi:phone-outline","lucide:send","tabler:send","material-symbols:send-rounded","mdi:send","lucide:users","tabler:users","material-symbols:group-rounded","mdi:account-group-outline","lucide:at-sign","tabler:at","material-symbols:alternate-email-rounded","mdi:at"]},
  {name:"Media",description:"Photos, video, audio and visual creation",icons:["lucide:image","tabler:photo","material-symbols:image-rounded","mdi:image-outline","ph:image","lucide:camera","tabler:camera","material-symbols:photo-camera-rounded","mdi:camera-outline","lucide:video","tabler:video","material-symbols:videocam-rounded","mdi:video-outline","lucide:music","tabler:music","material-symbols:music-note-rounded","mdi:music-note","lucide:mic","tabler:microphone","material-symbols:mic-rounded","mdi:microphone-outline","lucide:play","tabler:player-play","material-symbols:play-arrow-rounded","mdi:play"]},
  {name:"Commerce",description:"Shopping, payment, delivery and inventory",icons:["lucide:shopping-cart","tabler:shopping-cart","material-symbols:shopping-cart-rounded","mdi:cart-outline","ph:shopping-cart","lucide:credit-card","tabler:credit-card","material-symbols:credit-card-rounded","mdi:credit-card-outline","lucide:wallet","tabler:wallet","material-symbols:wallet-rounded","mdi:wallet-outline","lucide:package","tabler:package","material-symbols:inventory-2-rounded","mdi:package-variant","lucide:tag","tabler:tag","material-symbols:sell-rounded","mdi:tag-outline","lucide:truck","tabler:truck","material-symbols:local-shipping-rounded","mdi:truck-outline"]},
  {name:"Data",description:"Charts, analytics, tables and metrics",icons:["lucide:chart-column","tabler:chart-bar","material-symbols:bar-chart-rounded","mdi:chart-bar","ph:chart-bar","lucide:chart-line","tabler:chart-line","material-symbols:show-chart-rounded","mdi:chart-line","lucide:pie-chart","tabler:chart-pie","material-symbols:pie-chart-rounded","mdi:chart-pie","lucide:database","tabler:database","material-symbols:database-rounded","mdi:database-outline","lucide:table","tabler:table","material-symbols:table-chart-rounded","mdi:table","lucide:activity","tabler:activity","material-symbols:monitoring-rounded","mdi:chart-areaspline"]},
  {name:"Devices",description:"Phones, computers, connectivity and hardware",icons:["lucide:smartphone","tabler:device-mobile","material-symbols:smartphone-rounded","mdi:cellphone","lucide:tablet","tabler:device-tablet","material-symbols:tablet-rounded","mdi:tablet","lucide:laptop","tabler:device-laptop","material-symbols:laptop-rounded","mdi:laptop","lucide:monitor","tabler:device-desktop","material-symbols:desktop-windows-rounded","mdi:monitor","lucide:wifi","tabler:wifi","material-symbols:wifi-rounded","mdi:wifi","lucide:bluetooth","tabler:bluetooth","material-symbols:bluetooth-rounded","mdi:bluetooth","lucide:battery","tabler:battery","material-symbols:battery-full-rounded","mdi:battery"]},
  {name:"Files",description:"Documents, folders, cloud and development",icons:["lucide:file-text","tabler:file-text","material-symbols:description-rounded","mdi:file-document-outline","ph:file-text","lucide:folder","tabler:folder","material-symbols:folder-rounded","mdi:folder-outline","lucide:cloud","tabler:cloud","material-symbols:cloud-rounded","mdi:cloud-outline","lucide:code","tabler:code","material-symbols:code-rounded","mdi:code-tags","lucide:terminal","tabler:terminal-2","material-symbols:terminal-rounded","mdi:console","lucide:database","tabler:database","mdi:database-outline"]},
  {name:"Shapes",description:"Geometric marks and decorative symbols",icons:["lucide:circle","tabler:circle","material-symbols:circle-rounded","mdi:circle-outline","lucide:square","tabler:square","material-symbols:square-rounded","mdi:square-outline","lucide:triangle","tabler:triangle","material-symbols:change-history-rounded","mdi:triangle-outline","lucide:star","tabler:star","material-symbols:star-rounded","mdi:star-outline","lucide:heart","tabler:heart","material-symbols:favorite-rounded","mdi:heart-outline","lucide:hexagon","tabler:hexagon","mdi:hexagon-outline","lucide:diamond","tabler:diamond","mdi:diamond-outline"]},
  {name:"Security & identity",description:"Identity, authentication, trust and device security",icons:["lucide:shield","lucide:shield-check","lucide:shield-alert","lucide:shield-x","lucide:shield-half","lucide:lock-keyhole","lucide:key-round","lucide:fingerprint","lucide:scan-face","lucide:badge-check","lucide:file-lock","lucide:file-key","lucide:id-card","lucide:user-round-check","lucide:user-round-cog","lucide:user-round-x","lucide:qr-code","lucide:scan-line","lucide:unlock","lucide:eye-off","lucide:key","lucide:door-closed","lucide:contact-round","lucide:user-round-pen","lucide:shield-ellipsis","lucide:scan","lucide:scan-search","lucide:lock","lucide:circle-check","lucide:check-check","lucide:shield-plus","lucide:badge-alert"]},
  {name:"AI & automation",description:"AI products, workflow automation and developer tooling",icons:["lucide:brain-circuit","lucide:bot","lucide:sparkles","lucide:wand-sparkles","lucide:workflow","lucide:network","lucide:cpu","lucide:memory-stick","lucide:circuit-board","lucide:git-branch","lucide:git-pull-request","lucide:terminal","lucide:code","lucide:webhook","lucide:binary","lucide:search-code","lucide:messages-square","lucide:audio-lines","lucide:brain","lucide:server","lucide:database","lucide:cloud-cog","lucide:layers-3","lucide:blocks","lucide:monitor-cog","lucide:rocket","lucide:plug-zap","lucide:zap","lucide:command","lucide:message-square-code","lucide:workflow","lucide:cloud-download"]},
  {name:"Travel & maps",description:"Places, navigation, travel and transport",icons:["lucide:map","lucide:map-pinned","lucide:map-pin","lucide:compass","lucide:navigation","lucide:navigation-2","lucide:route","lucide:plane","lucide:plane-takeoff","lucide:plane-landing","lucide:car-front","lucide:bus-front","lucide:train-front","lucide:bike","lucide:ship","lucide:luggage","lucide:ticket","lucide:hotel","lucide:bed-double","lucide:signpost","lucide:landmark","lucide:earth","lucide:globe","lucide:locate","lucide:locate-fixed","lucide:fuel","lucide:parking-meter","lucide:mountain","lucide:tent","lucide:bus","lucide:map-plus","lucide:map-off"]},
  {name:"Weather & nature",description:"Forecasts, seasons, landscapes and sustainability",icons:["lucide:sun","lucide:moon","lucide:cloud","lucide:cloud-sun","lucide:cloud-rain","lucide:cloud-snow","lucide:cloud-lightning","lucide:cloud-drizzle","lucide:cloud-fog","lucide:snowflake","lucide:thermometer","lucide:wind","lucide:rainbow","lucide:umbrella","lucide:trees","lucide:leaf","lucide:flower-2","lucide:droplets","lucide:waves","lucide:mountain","lucide:sunrise","lucide:sunset","lucide:tornado","lucide:haze","lucide:cloud-sun-rain","lucide:cloud-moon","lucide:cloud-moon-rain","lucide:thermometer-sun","lucide:thermometer-snowflake","lucide:tree-pine","lucide:sprout","lucide:recycle"]},
  {name:"Education & learning",description:"Study, research, teaching and knowledge",icons:["lucide:book-open","lucide:book-marked","lucide:book-copy","lucide:library","lucide:graduation-cap","lucide:school","lucide:notebook-pen","lucide:notebook-tabs","lucide:pencil-ruler","lucide:ruler","lucide:ruler-dimension-line","lucide:calculator","lucide:flask-conical","lucide:microscope","lucide:atom","lucide:lightbulb","lucide:brain","lucide:trophy","lucide:medal","lucide:award","lucide:clipboard-check","lucide:file-question","lucide:presentation","lucide:scroll","lucide:bookmark","lucide:search","lucide:user-round-check","lucide:pencil","lucide:book-open-check","lucide:book-text","lucide:book","lucide:calendar-check"]},
  {name:"Accessibility & wellbeing",description:"Inclusive design, assistive technology, health and comfort",icons:["lucide:accessibility","lucide:ear","lucide:ear-off","lucide:eye","lucide:contrast","lucide:person-standing","lucide:hand","lucide:handshake","lucide:wheelchair","lucide:heart-pulse","lucide:heart","lucide:brain","lucide:battery-charging","lucide:alarm-clock","lucide:bell-ring","lucide:volume","lucide:volume-1","lucide:volume-2","lucide:volume-x","lucide:captions","lucide:focus","lucide:scan-eye","lucide:type","lucide:text-cursor-input","lucide:zoom-in","lucide:zoom-out","lucide:audio-lines","lucide:circle-help","lucide:speech","lucide:subtitles","lucide:keyboard","lucide:text","lucide:sliders-horizontal","lucide:circle-dot"]},
  {name:"Finance & business",description:"Money, commerce, operations and business analytics",icons:["lucide:banknote","lucide:coins","lucide:wallet-cards","lucide:receipt","lucide:briefcase-business","lucide:building-2","lucide:hand-coins","lucide:piggy-bank","lucide:badge-dollar-sign","lucide:landmark","lucide:calculator","lucide:credit-card","lucide:circle-dollar-sign","lucide:chart-pie","lucide:chart-column","lucide:trending-up","lucide:trending-down","lucide:receipt-text","lucide:file-spreadsheet","lucide:shopping-bag","lucide:store","lucide:percent","lucide:wallet","lucide:handshake","lucide:badge-check","lucide:scale","lucide:file-text","lucide:chart-line","lucide:dollar-sign","lucide:shopping-cart","lucide:package","lucide:circle-gauge"]},
  {name:"Social & community",description:"People, groups, profiles, sharing and community",icons:["lucide:user-round","lucide:users-round","lucide:user-plus","lucide:user-minus","lucide:user-check","lucide:user-x","lucide:contact","lucide:contact-round","lucide:handshake","lucide:heart-handshake","lucide:thumbs-up","lucide:thumbs-down","lucide:message-circle","lucide:messages-square","lucide:share-2","lucide:link","lucide:at-sign","lucide:hash","lucide:megaphone","lucide:badge-help","lucide:circle-help","lucide:party-popper","lucide:smile","lucide:smile-plus","lucide:clap","lucide:hand-heart","lucide:globe","lucide:rss","lucide:podcast","lucide:send","lucide:mail","lucide:heart","lucide:gift","lucide:bell","lucide:message-square-share","lucide:user-round-plus","lucide:user-round-minus"]},
  {name:"Food & lifestyle",description:"Food, cooking, hospitality and everyday life",icons:["lucide:utensils","lucide:coffee","lucide:cup-soda","lucide:pizza","lucide:sandwich","lucide:apple","lucide:carrot","lucide:chef-hat","lucide:cake","lucide:salad","lucide:fish","lucide:banana","lucide:cookie","lucide:beef","lucide:milk","lucide:cooking-pot","lucide:egg","lucide:ice-cream","lucide:grape","lucide:wheat","lucide:sprout","lucide:wine","lucide:citrus","lucide:cherry","lucide:avocado","lucide:drumstick","lucide:croissant","lucide:popcorn","lucide:soup","lucide:dessert","lucide:glass-water","lucide:vegan","lucide:candy","lucide:coffee","lucide:utensils-crossed"]},
  {name:"Creative tools",description:"Drawing, illustration, visual design and composition",icons:["lucide:pen-tool","lucide:pen-line","lucide:brush","lucide:paintbrush","lucide:palette","lucide:pipette","lucide:crop","lucide:scissors","lucide:layers","lucide:layers-2","lucide:layout-grid","lucide:layout-dashboard","lucide:frames","lucide:frame","lucide:square-pen","lucide:highlighter","lucide:wand-sparkles","lucide:lasso","lucide:lasso-select","lucide:mouse-pointer-2","lucide:move","lucide:rotate-3d","lucide:maximize","lucide:zoom-in","lucide:blend","lucide:shapes","lucide:vector-square","lucide:image-up","lucide:images","lucide:scan","lucide:drafting-compass","lucide:ruler","lucide:pencil","lucide:pencil-line","lucide:sticker","lucide:sliders-horizontal","lucide:layout-template","lucide:panel-top","lucide:panel-bottom","lucide:square-dashed","lucide:rectangle-horizontal","lucide:contrast","lucide:paint-bucket"]},
  {name:"Home & workspace",description:"Workspace tools, furniture, storage and connected spaces",icons:["lucide:house","lucide:lamp","lucide:lamp-desk","lucide:sofa","lucide:bed","lucide:bed-double","lucide:armchair","lucide:door-open","lucide:door-closed","lucide:key-round","lucide:lightbulb","lucide:lightbulb-off","lucide:monitor","lucide:laptop","lucide:printer","lucide:file-cog","lucide:briefcase","lucide:calendar-days","lucide:clock-4","lucide:alarm-clock","lucide:package-open","lucide:archive","lucide:inbox","lucide:mailbox","lucide:notebook","lucide:clipboard-list","lucide:list-checks","lucide:folder-open","lucide:hard-drive","lucide:plug","lucide:power","lucide:thermometer","lucide:fan","lucide:refrigerator","lucide:washing-machine","lucide:battery-charging"]},
  {name:"Sports & fitness",description:"Movement, sports, outdoor activity and competition",icons:["lucide:trophy","lucide:medal","lucide:dumbbell","lucide:bike","lucide:bicycle","lucide:footprints","lucide:activity","lucide:heart-pulse","lucide:timer","lucide:stopwatch","lucide:target","lucide:goal","lucide:flag","lucide:mountain","lucide:waves","lucide:volleyball","lucide:trophy","lucide:circle-gauge","lucide:person-standing","lucide:running","lucide:calendar-check","lucide:flame","lucide:zap","lucide:shield-check","lucide:fitness","lucide:stretch-horizontal","lucide:dribbble","lucide:football","lucide:basketball","lucide:tennis","lucide:sailboat"]},
  {name:"Music & entertainment",description:"Music, streaming, events and entertainment",icons:["lucide:music","lucide:music-2","lucide:music-3","lucide:music-4","lucide:headphones","lucide:headset","lucide:mic","lucide:mic-vocal","lucide:audio-lines","lucide:audio-waveform","lucide:volume","lucide:volume-2","lucide:volume-x","lucide:play","lucide:pause","lucide:skip-forward","lucide:skip-back","lucide:repeat","lucide:shuffle","lucide:radio","lucide:disc-3","lucide:album","lucide:podcast","lucide:film","lucide:clapperboard","lucide:tv","lucide:drama","lucide:ticket","lucide:party-popper","lucide:projector","lucide:guitar","lucide:piano","lucide:drum","lucide:speaker","lucide:ear"]},
  {name:"Productivity & work",description:"Tasks, planning, notes and team productivity",icons:["lucide:calendar","lucide:calendar-days","lucide:calendar-check","lucide:calendar-clock","lucide:clock","lucide:alarm-clock","lucide:timer","lucide:check-square","lucide:list-checks","lucide:clipboard-check","lucide:clipboard-list","lucide:notebook","lucide:notebook-pen","lucide:sticky-note","lucide:pin","lucide:pin-off","lucide:inbox","lucide:archive","lucide:folder","lucide:folder-open","lucide:file-check","lucide:file-plus","lucide:file-search","lucide:files","lucide:copy","lucide:clipboard-copy","lucide:list-todo","lucide:kanban","lucide:layout-dashboard","lucide:panel-left","lucide:panel-right","lucide:columns-3","lucide:workflow"]},
];
const SWATCHES = ["#111827", "#374151", "#6B7280", "#F9FAFB", "#FFFFFF", "#2563EB", "#7C3AED", "#DB2777", "#059669", "#D97706", "#DC2626", "#0F766E"];
type StudioEffectPreset = { id: string; name: string; description: string; patch: Partial<DesignLayer> };
const STUDIO_EFFECTS: StudioEffectPreset[] = [
  { id: "flat", name: "Flat", description: "Clean surface without a shadow or outline", patch: { shadow: false, borderWidth: 0, opacity: 1, radius: 0 } },
  { id: "elevated", name: "Soft elevation", description: "A soft drop shadow lifts the layer", patch: { shadow: true, opacity: 1, radius: 16 } },
  { id: "outlined", name: "Outline", description: "A crisp, two-pixel accent border", patch: { shadow: false, borderWidth: 2, borderColor: "#2563EB", opacity: 1 } },
  { id: "subtle", name: "Subtle border", description: "A quiet border separates surfaces", patch: { shadow: false, borderWidth: 1, borderColor: "#CBD5E1", opacity: 1, radius: 12 } },
  { id: "rounded", name: "Rounded", description: "Soft corners for cards and controls", patch: { radius: 24, opacity: 1 } },
  { id: "capsule", name: "Capsule", description: "Fully rounded corners for pills", patch: { radius: 300, opacity: 1 } },
  { id: "ghost", name: "Ghost", description: "Transparent fill with a visible outline", patch: { background: "transparent", borderWidth: 2, borderColor: "#2563EB", color: "#2563EB", shadow: false, opacity: 1 } },
  { id: "muted", name: "Muted", description: "Reduced opacity to soften a layer", patch: { opacity: 0.5, shadow: false } },
  { id: "tint", name: "Tinted surface", description: "A light accent surface and border", patch: { background: "#DBEAFE", color: "#1D4ED8", borderWidth: 1, borderColor: "#93C5FD", radius: 16, opacity: 1 } },
  { id: "dark", name: "Dark surface", description: "A deep surface with light content", patch: { background: "#111827", color: "#FFFFFF", borderWidth: 1, borderColor: "#475569", radius: 16, opacity: 1 } },
  { id: "accent", name: "Accent surface", description: "A vivid surface for primary actions", patch: { background: "#2563EB", color: "#FFFFFF", shadow: true, borderWidth: 0, radius: 12, opacity: 1 } },
  { id: "contrast", name: "High contrast", description: "A bold border with dark, readable content", patch: { background: "#FFFFFF", color: "#111827", borderWidth: 3, borderColor: "#111827", radius: 8, shadow: false, opacity: 1 } },
];
type StudioToolkit = { id: string; name: string; description: string; tab: PanelTab; icon: string; outcome: string };
const STUDIO_TOOLKITS: StudioToolkit[] = [
  {
    "id": "icons",
    "name": "Icons",
    "description": "Discover, customize, import and reuse vector icons.",
    "tab": "icons",
    "icon": "Shapes",
    "outcome": "Search icon collections, select an icon, then customise its size, fill, padding, border, radius and shadow."
  },
  {
    "id": "typography",
    "name": "Typography",
    "description": "Build readable type systems and manage font assets.",
    "tab": "fonts",
    "icon": "Type",
    "outcome": "Browse curated and remote fonts, preview families, import local files and embed supported font assets."
  },
  {
    "id": "color",
    "name": "Colors",
    "description": "Manage accessible colors, palettes and interactive states.",
    "tab": "tokens",
    "icon": "Palette",
    "outcome": "Edit named color tokens, use the palette, apply foreground/fill values and inspect contrast in Design QA."
  },
  {
    "id": "background",
    "name": "Backgrounds",
    "description": "Build backgrounds, gradient surfaces and decorative canvas treatments.",
    "tab": "tokens",
    "icon": "PanelsTopLeft",
    "outcome": "Choose the canvas background, toggle the alignment grid, import image backgrounds and retain values in the project."
  },
  {
    "id": "effects",
    "name": "Effects",
    "description": "Tune elevation, borders, transparency and visual depth.",
    "tab": "toolkits",
    "icon": "Sparkles",
    "outcome": "Select an object to adjust opacity, border, radius and shadow in visual controls; detailed values remain in Fine-tune design."
  },
  {
    "id": "illustrations",
    "name": "Illustrations",
    "description": "Import, place and manage illustration assets.",
    "tab": "components",
    "icon": "Image",
    "outcome": "Import SVGs or images to the artboard, then position, resize, rotate and style them as editable layers."
  },
  {
    "id": "media",
    "name": "Images & media",
    "description": "Bring screenshots, photos, thumbnails and media assets into the mockup.",
    "tab": "components",
    "icon": "ImagePlus",
    "outcome": "Reconstruct editable text, flat shapes and cropped artwork from a screenshot, or import and replace original images."
  },
  {
    "id": "brand",
    "name": "Brand kit",
    "description": "Keep brand colors, typography and reusable visual assets consistent.",
    "tab": "tokens",
    "icon": "Palette",
    "outcome": "Maintain named color/type tokens and reusable component templates; apply brand values to selected layers."
  },
  {
    "id": "motion",
    "name": "Motion",
    "description": "Control rotations, transitions and interaction-state appearance.",
    "tab": "toolkits",
    "icon": "RotateCw",
    "outcome": "Adjust rotation and set CSS transition duration and hover/active/focus-visible fill values in Technical styling."
  },
  {
    "id": "components",
    "name": "UI components",
    "description": "Create interface controls, cards, forms and navigation patterns.",
    "tab": "components",
    "icon": "LayoutTemplate",
    "outcome": "Insert editable controls from the component library and save selected layers as reusable component templates."
  },
  {
    "id": "device",
    "name": "Device mockups",
    "description": "Preview the screen inside mobile, tablet and desktop device frames.",
    "tab": "toolkits",
    "icon": "Smartphone",
    "outcome": "Switch the preview target in the top bar; the device frame changes independently from screen elements."
  },
  {
    "id": "responsive",
    "name": "Responsive layout",
    "description": "Position, size and adapt designs across viewport sizes.",
    "tab": "toolkits",
    "icon": "Monitor",
    "outcome": "Change target, zoom and grid; set custom canvas dimensions, anchors, min/max width and per-target visibility."
  },
  {
    "id": "projects",
    "name": "Projects",
    "description": "Create projects, reopen drafts and export editable design files.",
    "tab": "presets",
    "icon": "Layers",
    "outcome": "Use Projects to reopen drafts, import project JSON or start from responsive starter layouts."
  },
  {
    "id": "layers",
    "name": "Layers",
    "description": "Select, reorder, duplicate and remove individual elements.",
    "tab": "toolkits",
    "icon": "Layers",
    "outcome": "Select a layer, move it in the stack, duplicate or delete it, and inspect its saved object properties."
  },
  {
    "id": "flows",
    "name": "Interactive flows",
    "description": "Prepare screen states and review interactive design behavior.",
    "tab": "toolkits",
    "icon": "ArrowRight",
    "outcome": "Assign layer tap destinations, preview the multi-screen flow and retrace paths with Back."
  },
  {
    "id": "design-system",
    "name": "Design system",
    "description": "Manage reusable color, typography and spacing tokens.",
    "tab": "tokens",
    "icon": "Palette",
    "outcome": "Edit named color tokens, type scales and spacing values saved with exported project specifications."
  },
  {
    "id": "accessibility",
    "name": "Accessibility",
    "description": "Review likely contrast, text-size, labeling and touch-target issues.",
    "tab": "toolkits",
    "icon": "CircleHelp",
    "outcome": "Run the project check to surface potential issues; this report is advisory and does not claim full WCAG conformance."
  },
  {
    "id": "content",
    "name": "Content",
    "description": "Insert realistic headings, sample text, button labels and data.",
    "tab": "toolkits",
    "icon": "Type",
    "outcome": "Add starter headings, body copy, CTA labels and sample elements to the artboard."
  },
  {
    "id": "data-viz",
    "name": "Data visualization",
    "description": "Author numeric bar-chart data and preview the saved values in dashboards.",
    "tab": "components",
    "icon": "ChartNoAxesColumn",
    "outcome": "Edit the title and Label: value rows; preview uses actual values and flags invalid rows."
  },
  {
    "id": "patterns",
    "name": "Patterns & textures",
    "description": "Use grids, geometric shapes and decorative layers.",
    "tab": "toolkits",
    "icon": "Grid2X2",
    "outcome": "Toggle the canvas grid or insert vector shapes and style their fills, opacity, radius and layering."
  },
  {
    "id": "transform",
    "name": "Transform & alignment",
    "description": "Position, resize, rotate and align selected design layers precisely.",
    "tab": "toolkits",
    "icon": "Layers",
    "outcome": "Select a layer, center it on the artboard, or adjust its position and rotation with connected editor controls."
  },
  {
    "id": "platform",
    "name": "Platform kits",
    "description": "Use mobile, tablet and desktop viewport conventions.",
    "tab": "toolkits",
    "icon": "Smartphone",
    "outcome": "Select the viewport target and use responsive visibility and layout anchors for each design layer."
  },
  {
    "id": "assets",
    "name": "Assets",
    "description": "Import, replace and retain image and SVG assets.",
    "tab": "components",
    "icon": "ImagePlus",
    "outcome": "Import and replace supported assets. Check source and licence metadata for third-party resources."
  },
  {
    "id": "handoff",
    "name": "Export & handoff",
    "description": "Export a visual brief, exact project specification and source code.",
    "tab": "toolkits",
    "icon": "FileOutput",
    "outcome": "Export PDF, JSON, HTML/CSS, React TSX, Kotlin or SwiftUI; generated source still requires target-app integration and build verification."
  },
  {
    "id": "inspiration",
    "name": "References",
    "description": "Collect reference assets for visual comparison.",
    "tab": "toolkits",
    "icon": "Search",
    "outcome": "Import screenshots or references into the project and retain source notes before redistributing them."
  },
  {
    "id": "qa",
    "name": "Design QA",
    "description": "Check geometry, overlaps, missing assets and basic interaction readiness.",
    "tab": "toolkits",
    "icon": "Check",
    "outcome": "Run the structural audit and review potential issues before handoff."
  }
];

const COMPONENTS: Array<{ kind: LayerKind; label: string; description: string }> = [
  { kind: "text", label: "Text", description: "Heading or paragraph" },
  { kind: "button", label: "Button", description: "Primary action" },
  { kind: "card", label: "Card", description: "Content container" },
  { kind: "input", label: "Input", description: "Text field" },
  { kind: "image", label: "Image", description: "Image asset frame" },
  { kind: "icon", label: "Icon", description: "Searchable vector icon" },
  { kind: "navbar", label: "Navigation", description: "Header bar" },
  { kind: "tabbar", label: "Tab bar", description: "Bottom navigation" },
  { kind: "row", label: "List row", description: "Label and detail" },
  { kind: "checkbox", label: "Checkbox", description: "Selection control" },
  { kind: "avatar", label: "Avatar", description: "Profile or user image" },
  { kind: "badge", label: "Badge", description: "Status or tag" },
  { kind: "switch", label: "Switch", description: "On/off control" },
  { kind: "toggle", label: "Toggle", description: "Alternative on/off setting control" },
  { kind: "progress", label: "Progress bar", description: "Completion indicator" },
  { kind: "slider", label: "Slider", description: "Range control" },
  { kind: "radio", label: "Radio button", description: "Single-choice control" },
  { kind: "dropdown", label: "Dropdown", description: "Select menu field" },
  { kind: "search", label: "Search field", description: "Search input" },
  { kind: "textarea", label: "Text area", description: "Multiline input" },
  { kind: "table", label: "Table", description: "Tabular information" },
  { kind: "chart", label: "Bar chart", description: "Data visualisation" },
  { kind: "modal", label: "Dialog / modal", description: "Overlay dialog panel" },
  { kind: "breadcrumb", label: "Breadcrumb", description: "Navigation trail" },
  { kind: "tooltip", label: "Tooltip", description: "Contextual help" },
  { kind: "list", label: "List item", description: "Structured row" },
  { kind: "video", label: "Video", description: "Video frame for media layouts" },
  { kind: "logo", label: "Wordmark", description: "Brand text mark" },
  { kind: "tabs", label: "Tabs", description: "Tab navigation" },
  { kind: "menu", label: "Menu bar", description: "Desktop navigation" },
  { kind: "spacer", label: "Spacer", description: "Layout spacing" },
  { kind: "divider", label: "Divider", description: "Hairline separator" },
  { kind: "rect", label: "Rectangle", description: "Basic shape" },
  { kind: "ellipse", label: "Circle", description: "Round shape" },
  { kind: "triangle", label: "Triangle", description: "Three-sided geometric shape" },
  { kind: "diamond", label: "Diamond", description: "Four-point geometric shape" },
  { kind: "hexagon", label: "Hexagon", description: "Six-sided geometric shape" },
  { kind: "star", label: "Star", description: "Five-point decorative shape" },
  { kind: "line", label: "Line", description: "Straight connector or rule" },
  { kind: "pill", label: "Pill", description: "Capsule or lozenge shape" },
];

const PRESETS: Array<{ id: string; label: string; target: DeviceTarget; description: string }> = [
  { id: "mobile-dashboard", label: "Mobile dashboard", target: "mobile", description: "Cards, greeting, actions and navigation" },
  { id: "mobile-login", label: "Mobile sign-in", target: "mobile", description: "Brand, form fields and primary action" },
  { id: "mobile-commerce", label: "Mobile shop", target: "mobile", description: "Product details and purchase action" },
  { id: "desktop-landing", label: "Website landing", target: "desktop", description: "Hero, call to action and feature cards" },
  { id: "desktop-dashboard", label: "Desktop dashboard", target: "desktop", description: "Sidebar, metrics and data panels" },
  { id: "desktop-settings", label: "Desktop settings", target: "desktop", description: "Settings layout and preference rows" },
  { id: "tablet-dashboard", label: "Tablet dashboard", target: "tablet", description: "Tablet-first dashboard with balanced columns" },
  { id: "tablet-settings", label: "Tablet settings", target: "tablet", description: "Tablet settings and preference layout" },
];

function shapePoints(kind: string, x: number, y: number, width: number, height: number): string {
  if (kind === "triangle") return (x+width/2)+","+(y)+" "+(x+width)+","+(y+height)+" "+x+","+(y+height);
  if (kind === "diamond") return (x+width/2)+","+y+" "+(x+width)+","+(y+height/2)+" "+(x+width/2)+","+(y+height)+" "+x+","+(y+height/2);
  if (kind === "hexagon") return (x+width*0.25)+","+y+" "+(x+width*0.75)+","+y+" "+(x+width)+","+(y+height/2)+" "+(x+width*0.75)+","+(y+height)+" "+(x+width*0.25)+","+(y+height)+" "+x+","+(y+height/2);
  const points: string[] = [];
  for (let index=0; index<10; index++) {
    const radius = index % 2 === 0 ? 0.5 : 0.21;
    const angle = -Math.PI/2 + index*Math.PI/5;
    points.push((x+width/2+Math.cos(angle)*width*radius)+","+(y+height/2+Math.sin(angle)*height*radius));
  }
  return points.join(" ");
}

function newScreenId(): string { return "screen-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7); }

function layerId(): string {
  return "layer-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

function boardSize(target: DeviceTarget) {
  if (target === "mobile") return { width: 390, height: 844 };
  if (target === "tablet") return { width: 768, height: 1024 };
  return { width: 1440, height: 900 };
}

function makeLayer(kind: LayerKind, x: number, y: number, referenceWidth = 390, referenceHeight = 844): DesignLayer {
  const shared: DesignLayer = {
    id: layerId(), kind, name: kind.charAt(0).toUpperCase() + kind.slice(1), x, y, width: 180, height: 64,
    text: "", iconName: "", iconSvg: "", iconViewBox: "0 0 24 24", imageDataUrl: "", fontDataUrl: "", iconLicense: "", iconAuthor: "",
    color: "#111827", background: "transparent", borderColor: "#E5E7EB", borderWidth: 0, radius: 12,
    padding: 12, marginTop: 0, marginRight: 0, marginBottom: 0, marginLeft: 0,
    fontFamily: "Inter", fontSize: 16, fontWeight: 400, lineHeight: 1.35, letterSpacing: 0,
    textAlign: "left", opacity: 1, shadow: false,
    horizontalConstraint: "left", verticalConstraint: "top", minWidth: 0, maxWidth: 0,
    visibleOn: ["mobile", "tablet", "desktop"], referenceWidth, referenceHeight, componentKey: "",
    display: "flex", cursor: "default", zIndex: 1, transitionDuration: 180,
    hoverColor: "", activeColor: "", focusColor: "", hidden: false, locked: false, groupId: "", prototypeTargetScreenId: "",
  };
  switch (kind) {
    case "text": return { ...shared, name: "Text", width: 250, height: 48, text: "Your heading", fontSize: 24, fontWeight: 700 };
    case "button": return { ...shared, name: "Primary button", width: 150, height: 46, text: "Continue", background: "#2563EB", color: "#FFFFFF", radius: 12, fontWeight: 600, textAlign: "center" };
    case "card": return { ...shared, name: "Content card", width: 280, height: 134, text: "Card title\nSupporting text goes here", background: "#FFFFFF", color: "#111827", borderColor: "#E5E7EB", borderWidth: 1, radius: 18, padding: 18, shadow: true, fontWeight: 600 };
    case "input": return { ...shared, name: "Text input", width: 280, height: 48, text: "Enter your email", background: "#FFFFFF", color: "#6B7280", borderColor: "#D1D5DB", borderWidth: 1, radius: 10, fontSize: 14 };
    case "image": return { ...shared, name: "Image", width: 250, height: 144, text: "Add an image", background: "#E5E7EB", color: "#6B7280", borderColor: "#D1D5DB", borderWidth: 1, radius: 14, textAlign: "center" };
    case "icon": return { ...shared, name: "Home icon", width: 40, height: 40, iconName: "mdi:home", color: "#2563EB" };
    case "navbar": return { ...shared, name: "Navigation bar", width: 350, height: 58, text: "enV                            Menu", background: "#FFFFFF", color: "#111827", borderColor: "#E5E7EB", borderWidth: 1, radius: 0, padding: 16, fontWeight: 600 };
    case "tabbar": return { ...shared, name: "Bottom navigation", width: 350, height: 62, text: "Home       Explore       Saved       Profile", background: "#FFFFFF", color: "#4B5563", borderColor: "#E5E7EB", borderWidth: 1, radius: 0, padding: 14, fontSize: 12, textAlign: "center" };
    case "row": return { ...shared, name: "List row", width: 300, height: 64, text: "Account settings\nManage your profile", background: "#FFFFFF", color: "#111827", borderColor: "#E5E7EB", borderWidth: 1, radius: 10, padding: 14, fontSize: 14 };
    case "checkbox": return { ...shared, name: "Checkbox", width: 24, height: 24, text: "", background: "#2563EB", color: "#FFFFFF", radius: 5, borderColor: "#2563EB", borderWidth: 1 };
    case "avatar": return { ...shared, name: "Avatar", width: 44, height: 44, text: "A", background: "#DBEAFE", color: "#1D4ED8", radius: 22, textAlign: "center", fontWeight: 700 };
    case "badge": return { ...shared, name: "Status badge", width: 110, height: 30, text: "Active", background: "#DBEAFE", color: "#1D4ED8", radius: 99, padding: 7, fontSize: 12, fontWeight: 600 };
    case "switch": case "toggle": return { ...shared, name: "Toggle switch", width: 46, height: 26, text: "", background: "#2563EB", color: "#FFFFFF", radius: 13, padding: 3 };
    case "progress": return { ...shared, name: "Progress bar", width: 240, height: 10, text: "", background: "#E5E7EB", color: "#2563EB", radius: 5, padding: 0 };
    case "slider": return { ...shared, name: "Range slider", width: 240, height: 24, text: "", background: "#E5E7EB", color: "#2563EB", radius: 12, padding: 0 };
    case "radio": return { ...shared, name: "Radio button", width: 22, height: 22, text: "", background: "#FFFFFF", color: "#2563EB", borderColor: "#2563EB", borderWidth: 2, radius: 11, padding: 0 };
    case "dropdown": return { ...shared, name: "Select menu", width: 280, height: 48, text: "Select an option", background: "#FFFFFF", color: "#6B7280", borderColor: "#D1D5DB", borderWidth: 1, radius: 10, fontSize: 14 };
    case "search": return { ...shared, name: "Search field", width: 280, height: 48, text: "Search…", background: "#FFFFFF", color: "#6B7280", borderColor: "#D1D5DB", borderWidth: 1, radius: 10, fontSize: 14 };
    case "textarea": return { ...shared, name: "Text area", width: 280, height: 96, text: "Enter your message", background: "#FFFFFF", color: "#6B7280", borderColor: "#D1D5DB", borderWidth: 1, radius: 10, fontSize: 14 };
    case "table": return { ...shared, name: "Data table", width: 320, height: 180, text: "Column 1       Column 2       Column 3\nEdit value     Edit value     Edit value\nEdit value     Edit value     Edit value", background: "#FFFFFF", color: "#111827", borderColor: "#E5E7EB", borderWidth: 1, radius: 12, padding: 14, fontSize: 12 };
    case "chart": return { ...shared, name: "Bar chart", width: 300, height: 180, text: "New chart", background: "#FFFFFF", color: "#111827", borderColor: "#E5E7EB", borderWidth: 1, radius: 14, padding: 14, fontSize: 13 };
    case "modal": return { ...shared, name: "Dialog panel", width: 310, height: 200, text: "Dialog title\n\nDescribe the action here.\n\nCancel          Confirm", background: "#FFFFFF", color: "#111827", borderColor: "#D1D5DB", borderWidth: 1, radius: 18, padding: 18, shadow: true, fontSize: 14 };
    case "breadcrumb": return { ...shared, name: "Breadcrumb trail", width: 300, height: 34, text: "Home / Workspace / Current", color: "#475569", fontSize: 12 };
    case "tooltip": return { ...shared, name: "Tooltip", width: 170, height: 38, text: "Helpful information", background: "#111827", color: "#FFFFFF", radius: 8, padding: 9, fontSize: 12 };
    case "list": return { ...shared, name: "List item", width: 300, height: 64, text: "List item\nSecondary description", background: "#FFFFFF", color: "#111827", borderColor: "#E5E7EB", borderWidth: 1, radius: 10, padding: 14, fontSize: 14 };
    case "video": return { ...shared, name: "Video preview", width: 280, height: 158, text: "Video preview", background: "#0F172A", color: "#FFFFFF", radius: 12, textAlign: "center" };
    case "logo": return { ...shared, name: "Brand wordmark", width: 180, height: 42, text: "Your brand", color: "#2563EB", fontSize: 26, fontWeight: 800 };
    case "tabs": return { ...shared, name: "Tab navigation", width: 320, height: 46, text: "Overview      Activity      Settings", background: "#FFFFFF", color: "#334155", borderColor: "#E5E7EB", borderWidth: 1, radius: 8, padding: 12, fontSize: 13, fontWeight: 600 };
    case "menu": return { ...shared, name: "Desktop menu bar", width: 480, height: 48, text: "File     Edit     View     Insert     Help", background: "#F8FAFC", color: "#334155", borderColor: "#E5E7EB", borderWidth: 1, radius: 6, padding: 12, fontSize: 13 };
    case "spacer": return { ...shared, name: "Layout spacer", width: 80, height: 24, text: "", background: "transparent", borderWidth: 0, radius: 0 };
    case "divider": return { ...shared, name: "Divider", width: 300, height: 1, text: "", background: "#E5E7EB", borderWidth: 0, radius: 0 };
    case "rect": return { ...shared, name: "Rectangle", width: 120, height: 90, text: "", background: "#DBEAFE", color: "#1D4ED8", radius: 12 };
    case "ellipse": return { ...shared, name: "Circle", width: 84, height: 84, text: "", background: "#DBEAFE", color: "#1D4ED8", radius: 42 };
    case "triangle": return { ...shared, name: "Triangle", width: 96, height: 84, background: "#DBEAFE", color: "#1D4ED8", radius: 0, padding: 0 };
    case "diamond": return { ...shared, name: "Diamond", width: 92, height: 92, background: "#DBEAFE", color: "#1D4ED8", radius: 0, padding: 0 };
    case "hexagon": return { ...shared, name: "Hexagon", width: 112, height: 96, background: "#DBEAFE", color: "#1D4ED8", radius: 0, padding: 0 };
    case "star": return { ...shared, name: "Star", width: 100, height: 100, background: "#FDE68A", color: "#B45309", radius: 0, padding: 0 };
    case "line": return { ...shared, name: "Line", width: 180, height: 2, background: "#64748B", borderWidth: 0, radius: 0, padding: 0 };
    case "pill": return { ...shared, name: "Pill shape", width: 150, height: 52, background: "#DBEAFE", color: "#1D4ED8", radius: 99, padding: 0 };
    default: return shared;
  }
}

function createPreset(target: DeviceTarget, presetId?: string): { name: string; background: string; elements: DesignLayer[] } {
  const id = presetId || (target === "mobile" ? "mobile-dashboard" : target === "tablet" ? "tablet-dashboard" : "desktop-landing");
  const reference = boardSize(target);
  const add = (kind: LayerKind, x: number, y: number, patch: Partial<DesignLayer> = {}) => ({ ...makeLayer(kind, x, y, reference.width, reference.height), ...patch });
  if (id === "mobile-login") return {
    name: "Mobile sign-in",
    background: "#F8FAFC",
    elements: [
      add("text", 28, 70, { name: "Brand", text: "enV", width: 334, height: 38, color: "#2563EB", fontSize: 28, fontWeight: 800, textAlign: "center" }),
      add("text", 28, 150, { name: "Welcome title", text: "Welcome back", width: 334, height: 38, fontSize: 26, fontWeight: 700 }),
      add("text", 28, 194, { name: "Welcome subtitle", text: "Sign in to continue to your workspace.", width: 334, height: 44, fontSize: 14, color: "#64748B" }),
      add("text", 28, 276, { name: "Email label", text: "Email address", width: 334, height: 24, fontSize: 13, fontWeight: 600 }),
      add("input", 28, 302, { name: "Email field", width: 334, text: "name@example.com" }),
      add("text", 28, 368, { name: "Password label", text: "Password", width: 334, height: 22, fontSize: 13, fontWeight: 600 }),
      add("input", 28, 394, { name: "Password field", width: 334, text: "Enter your password" }),
      add("button", 28, 476, { name: "Sign-in action", width: 334, height: 50, text: "Sign in" }),
      add("text", 28, 548, { name: "Sign-up link", text: "New here? Create an account", width: 334, height: 28, color: "#2563EB", fontSize: 14, textAlign: "center" }),
    ],
  };
  if (id === "mobile-commerce") return {
    name: "Mobile shop",
    background: "#F8FAFC",
    elements: [
      add("navbar", 20, 28, { width: 350, text: "Studio Store                         Bag (0)" }),
      add("image", 24, 112, { width: 342, height: 250, name: "Product image", text: "Product photograph" }),
      add("text", 24, 386, { width: 342, height: 36, name: "Product name", text: "Everyday essentials", fontSize: 24, fontWeight: 700 }),
      add("text", 24, 426, { width: 342, height: 28, name: "Product price", text: "$48.00", fontSize: 18, fontWeight: 700, color: "#2563EB" }),
      add("text", 24, 466, { width: 342, height: 72, name: "Product details", text: "Thoughtfully designed materials with a clean, timeless finish.", color: "#64748B", fontSize: 14 }),
      add("button", 24, 566, { width: 342, height: 52, name: "Purchase button", text: "Add to bag" }),
    ],
  };
  if (id === "desktop-dashboard") return {
    name: "Desktop dashboard",
    background: "#F8FAFC",
    elements: [
      add("navbar", 22, 20, { width: 1396, height: 66, text: "Workspace                                      Search projects                         Help   Profile" }),
      add("text", 60, 118, { width: 700, height: 42, name: "Page heading", text: "Overview", fontSize: 30, fontWeight: 750 }),
      add("text", 60, 164, { width: 700, height: 28, name: "Page subtitle", text: "A clear view of what is happening across your workspace.", fontSize: 14, color: "#64748B" }),
      add("card", 60, 220, { width: 310, height: 136, name: "Monthly usage", text: "Monthly usage\n12,840 events", fontSize: 16 }),
      add("card", 396, 220, { width: 310, height: 136, name: "Active projects", text: "Active projects\n24 in progress", fontSize: 16 }),
      add("card", 732, 220, { width: 310, height: 136, name: "Completion rate", text: "Completion rate\n86.4%", fontSize: 16 }),
      add("card", 60, 386, { width: 890, height: 340, name: "Activity panel", text: "Recent activity\n\nYour timeline and data visualisation can be built here.", fontSize: 16 }),
      add("button", 1090, 126, { width: 240, height: 46, name: "Create action", text: "＋  Create project" }),
    ],
  };
  if (id === "tablet-dashboard") return {
    name: "Tablet dashboard", background: "#F8FAFC",
    elements: [
      add("navbar", 24, 24, { width: 720, text: "enV                         Search                         Profile", height: 64 }),
      add("text", 32, 112, { width: 680, text: "Overview", fontSize: 28, fontWeight: 700 }),
      add("card", 32, 180, { width: 215, height: 130, text: "Monthly usage\\n12,840 events" }),
      add("card", 268, 180, { width: 215, height: 130, text: "Active projects\\n24 in progress" }),
      add("card", 504, 180, { width: 232, height: 130, text: "Completion rate\\n86.4%" }),
      add("card", 32, 334, { width: 450, height: 300, text: "Recent activity\\n\\nYour timeline and data visualization." }),
      add("card", 500, 334, { width: 236, height: 300, text: "Quick actions\\n\\nCreate project\\nReview activity" }),
    ],
  };
  if (id === "tablet-settings") return {
    name: "Tablet settings", background: "#F8FAFC",
    elements: [
      add("navbar", 24, 24, { width: 720, text: "enV                         Settings                         Profile", height: 64 }),
      add("text", 32, 112, { width: 680, text: "Settings", fontSize: 28, fontWeight: 700 }),
      add("card", 32, 176, { width: 215, height: 420, text: "Preferences\\n\\nProfile\\nNotifications\\nAppearance\\nSecurity" }),
      add("card", 268, 176, { width: 468, height: 420, text: "Account preferences\\n\\nManage your personal details and app settings." }),
    ],
  };
  if (id === "desktop-settings") return {
    name: "Desktop settings",
    background: "#F8FAFC",
    elements: [
      add("navbar", 20, 20, { width: 1400, text: "enV                                         Search settings                               Help   Profile" }),
      add("text", 60, 114, { width: 600, height: 42, text: "Settings", fontSize: 30, fontWeight: 750 }),
      add("text", 60, 162, { width: 700, height: 30, text: "Manage your workspace preferences.", color: "#64748B", fontSize: 14 }),
      add("row", 60, 224, { width: 850, text: "Profile and account\nName, email and profile details" }),
      add("row", 60, 302, { width: 850, text: "Appearance\nTheme and interface preferences" }),
      add("row", 60, 380, { width: 850, text: "Notifications\nEmail and product updates" }),
      add("row", 60, 458, { width: 850, text: "Security\nSign-in and device sessions" }),
      add("button", 60, 554, { width: 180, text: "Save changes" }),
    ],
  };
  if (id === "desktop-landing") return {
    name: "Website landing page",
    background: "#FFFFFF",
    elements: [
      add("navbar", 44, 26, { width: 1352, height: 68, text: "NOVA                                     Product   Solutions   Resources                         Sign in   Get started" }),
      add("text", 95, 160, { width: 780, height: 110, name: "Hero headline", text: "Design better experiences, faster.", fontSize: 48, fontWeight: 800, lineHeight: 1.1 }),
      add("text", 98, 288, { width: 690, height: 68, name: "Hero copy", text: "A flexible workspace for teams to shape, test and ship thoughtful digital products.", fontSize: 18, color: "#64748B", lineHeight: 1.5 }),
      add("button", 98, 386, { width: 180, height: 52, text: "Start designing" }),
      add("button", 292, 386, { width: 180, height: 52, text: "Explore features", background: "#FFFFFF", color: "#111827", borderColor: "#D1D5DB", borderWidth: 1 }),
      add("card", 875, 166, { width: 420, height: 290, name: "Preview panel", text: "Your next big idea\n\nBuild interfaces with a clear design system.", background: "#F8FAFC", fontSize: 22, radius: 24, padding: 28 }),
      add("card", 98, 528, { width: 350, height: 150, name: "Feature one", text: "01  Design\nCreate clear, consistent layouts.", fontSize: 16 }),
      add("card", 472, 528, { width: 350, height: 150, name: "Feature two", text: "02  Collaborate\nKeep product details aligned.", fontSize: 16 }),
      add("card", 846, 528, { width: 350, height: 150, name: "Feature three", text: "03  Ship\nHand off exact implementation specs.", fontSize: 16 }),
    ],
  };
  return {
    name: "Mobile dashboard",
    background: "#F8FAFC",
    elements: [
      add("navbar", 20, 22, { width: 350, name: "App header", text: "enV                                ◉", height: 56 }),
      add("text", 24, 100, { width: 340, height: 30, name: "Greeting", text: "Good morning", fontSize: 14, color: "#64748B" }),
      add("text", 24, 130, { width: 340, height: 44, name: "Dashboard title", text: "Your workspace", fontSize: 27, fontWeight: 750 }),
      add("card", 24, 202, { width: 342, height: 146, name: "Balance card", text: "TOTAL ACTIVITY\n\n12,840\n↑ 12.8% from last month", background: "#1D4ED8", color: "#FFFFFF", borderColor: "#1D4ED8", fontSize: 16, radius: 20, padding: 20 }),
      add("text", 24, 374, { width: 342, height: 28, name: "Section title", text: "Quick actions", fontSize: 18, fontWeight: 700 }),
      add("card", 24, 414, { width: 160, height: 110, name: "Quick action one", text: "＋\nCreate project", fontSize: 15, radius: 16, padding: 16 }),
      add("card", 202, 414, { width: 164, height: 110, name: "Quick action two", text: "▤\nView reports", fontSize: 15, radius: 16, padding: 16 }),
      add("text", 24, 560, { width: 342, height: 28, name: "Recent section", text: "Recent projects", fontSize: 18, fontWeight: 700 }),
      add("row", 24, 602, { width: 342, name: "Project item one", text: "Website refresh\nUpdated 12 minutes ago" }),
      add("row", 24, 676, { width: 342, name: "Project item two", text: "Mobile onboarding\nUpdated yesterday" }),
      add("tabbar", 20, 766, { width: 350, height: 54, text: "Home         Search         Activity         Profile" }),
    ],
  };
}

function wrapDesignText(value: string, maxWidth: number, measure: (text: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of String(value || "").split("\n")) {
    if (!paragraph) { lines.push(""); continue; }
    let current = "";
    for (const word of paragraph.split(/\s+/)) {
      const candidate = current ? current + " " + word : word;
      if (measure(candidate) > maxWidth && current) { lines.push(current); current = word; }
      else current = candidate;
    }
    lines.push(current);
  }
  return lines;
}

let designTextMeasureContext: CanvasRenderingContext2D | null | undefined;
function layerTextSvg(layer: DesignLayer, x: number, y: number, maxWidth: number) {
  const inset = layer.kind === "text" ? 0 : layer.padding;
  const usableWidth = Math.max(8, maxWidth - inset * 2);
  if (designTextMeasureContext === undefined && typeof document !== "undefined") designTextMeasureContext = document.createElement("canvas").getContext("2d");
  const context = designTextMeasureContext;
  if (context) context.font = `${layer.fontWeight} ${layer.fontSize}px ${JSON.stringify(layer.fontFamily)}, sans-serif`;
  const lines = wrapDesignText(layer.text, usableWidth, text => (context?.measureText(text).width ?? text.length * layer.fontSize * 0.56) + Math.max(0, text.length - 1) * layer.letterSpacing);
  const anchor = layer.textAlign === "center" ? "middle" : layer.textAlign === "right" ? "end" : "start";
  const textX = layer.textAlign === "center" ? x + layer.width / 2 : layer.textAlign === "right" ? x + layer.width - inset : x + inset;
  const textY = layer.kind === "button" || layer.kind === "input" || layer.kind === "avatar" || layer.kind === "checkbox"
    ? y + layer.height / 2 + layer.fontSize * 0.34
    : y + inset + layer.fontSize;
  return <text x={textX} y={textY} fill={layer.color} fontFamily={layer.fontFamily} fontSize={layer.fontSize}
    fontWeight={layer.fontWeight} textAnchor={anchor} letterSpacing={layer.letterSpacing} style={{ pointerEvents: "none" }}>
    {lines.map((line, i) => <tspan key={i} x={textX} dy={i === 0 ? 0 : layer.fontSize * layer.lineHeight}>{line}</tspan>)}
  </text>;
}

function sanitizeIconMarkup(source: string): { body: string; viewBox: string } {
  if (typeof DOMParser === "undefined") return { body: "", viewBox: "0 0 24 24" };
  const parsed = new DOMParser().parseFromString(source, "image/svg+xml");
  const root = parsed.documentElement;
  if (root.localName !== "svg" || parsed.querySelector("parsererror")) return { body: "", viewBox: "0 0 24 24" };
  const tags = new Set(["svg", "path", "circle", "rect", "ellipse", "line", "polyline", "polygon", "g"]);
  const attributes = new Set(["d", "fill", "stroke", "color", "stroke-width", "stroke-linecap", "stroke-linejoin", "fill-rule", "clip-rule", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "width", "height", "points", "transform", "opacity", "fill-opacity", "stroke-opacity", "vector-effect", "viewBox", "preserveAspectRatio", "overflow", "stroke-dasharray"]);
  const inheritedPresentation = ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "fill-rule", "clip-rule", "fill-opacity", "stroke-opacity", "vector-effect"];
  if (!root.hasAttribute("fill") && !root.hasAttribute("stroke")) root.setAttribute("fill", "currentColor");
  const clean = (node: Element) => {
    for (const child of Array.from(node.children)) {
      if (!tags.has(child.localName)) { child.remove(); continue; }
      for (const attribute of inheritedPresentation) {
        if (!child.hasAttribute(attribute) && node.hasAttribute(attribute)) child.setAttribute(attribute, node.getAttribute(attribute) || "");
      }
      for (const attribute of Array.from(child.attributes)) {
        if (!attributes.has(attribute.name) || attribute.name.toLowerCase().startsWith("on")) child.removeAttribute(attribute.name);
        else if (attribute.name === "fill" || attribute.name === "stroke" || attribute.name === "color") {
          if (!/^(currentColor|none|#[0-9a-fA-F]{3,8}|white|black|transparent)$/i.test(attribute.value)) child.setAttribute(attribute.name, "currentColor");
        }
      }
      clean(child);
    }
  };
  clean(root);
  const viewBox = root.getAttribute("viewBox") || "0 0 " + (root.getAttribute("width") || "24") + " " + (root.getAttribute("height") || "24");
  const body = Array.from(root.children).map((node) => new XMLSerializer().serializeToString(node)).join("");
  const rootOpacity = Number(root.getAttribute("opacity"));
  return { body: root.hasAttribute("opacity") && Number.isFinite(rootOpacity) ? `<g opacity="${Math.max(0, Math.min(1, rootOpacity))}">${body}</g>` : body, viewBox };
}

function buildProjectSpec(name: string, target: DeviceTarget, background: string, viewport: { width: number; height: number }, elements: DesignLayer[], tokens: DesignTokens, reusableComponents: DesignLayer[]): SavedProject {
  return { schemaVersion: 2, name, target, background, viewport, breakpoints: DESIGN_BREAKPOINTS, tokens, reusableComponents, elements, updatedAt: new Date().toISOString() };
}

function buildAiPrompt(project: SavedProject): string {
  const lines = [
    "Implement the following interface faithfully. Treat the numeric values and named assets below as the source of truth.",
    "Project: " + project.name,
    ...(project.description ? ["PRODUCT AND INTERACTION BRIEF", project.description] : []),
    "Target: " + project.target + " interface",
    "Artboard: " + project.viewport.width + " x " + project.viewport.height + " CSS pixels",
    "Responsive breakpoints: mobile <= " + project.breakpoints.mobile + "px; tablet " + (project.breakpoints.mobile + 1) + "–" + (project.breakpoints.desktop - 1) + "px; desktop >= " + project.breakpoints.desktop + "px.",
    "Honor each layer's horizontal/vertical constraint, min/max width and visibleOn device list. Reusable templates retain componentKey.",
    "Canvas background: " + project.background,
    "Positioning model: absolute artboard coordinates; x/y are measured from the artboard top-left. Preserve element order as z-order.",
    "Preserve exact colors, icon identifiers, typeface names, text sizes, font weights, line heights, letter spacing, radii, borders, padding and per-side margins. Do not substitute icons or rewrite copy.",
    "Use the exact text content from each layer. Reproduce spacing and dimensions before adding responsive behavior. For responsive layouts, keep the specified viewport as the reference.",
    "",
    "DESIGN TOKENS",
    "Colors: " + Array.from(new Set([project.background, ...project.elements.flatMap((item) => [item.color, item.background, item.borderColor])].filter((v) => v && v !== "transparent"))).join(", "),
    "Font families: " + Array.from(new Set(project.elements.map((item) => item.fontFamily))).join(", "),
    "Named color tokens: " + project.tokens.colors.map((token) => token.name + "=" + token.value).join(", "),
    "Typography tokens: " + project.tokens.typography.map((token) => token.name + "=" + token.fontFamily + " " + token.fontSize + "px/" + token.lineHeight + " weight " + token.fontWeight).join("; "),
    "Spacing tokens: " + project.tokens.spacing.map((value) => value + "px").join(", "),
    "Spacing values: " + Array.from(new Set(project.elements.flatMap((item) => [item.padding, item.marginTop, item.marginRight, item.marginBottom, item.marginLeft]))).sort((a, b) => a - b).join(", ") + " px",
    "",
    "ELEMENT SPECIFICATIONS",
  ];
  project.elements.forEach((item, index) => {
    lines.push(
      (index + 1) + ". " + item.name + " [" + item.kind + "]",
      "   id=" + item.id + "; x=" + item.x + "px; y=" + item.y + "px; width=" + item.width + "px; height=" + item.height + "px",
      "   text=" + JSON.stringify(item.text),
      "   color=" + item.color + "; background=" + item.background + "; border=" + item.borderColor + " " + item.borderWidth + "px",
      "   radius=" + item.radius + "px; padding=" + item.padding + "px; margins top/right/bottom/left=" + [item.marginTop, item.marginRight, item.marginBottom, item.marginLeft].join("/") + "px",
      "   font=" + item.fontFamily + "; size=" + item.fontSize + "px; weight=" + item.fontWeight + "; lineHeight=" + item.lineHeight + "; letterSpacing=" + item.letterSpacing + "px; align=" + item.textAlign,
      "   opacity=" + item.opacity + "; shadow=" + item.shadow,
      "   responsive horizontal=" + item.horizontalConstraint + "; vertical=" + item.verticalConstraint + "; minWidth=" + item.minWidth + "; maxWidth=" + item.maxWidth + "; visibleOn=" + (item.visibleOn || []).join(","),
      "   referenceViewport=" + item.referenceWidth + "x" + item.referenceHeight + "; componentKey=" + item.componentKey,
      item.iconName ? "   icon=" + item.iconName + "; license=" + (item.iconLicense || "metadata unavailable") + "; author=" + (item.iconAuthor || "metadata unavailable") : "",
    );
  });
  if (project.responsiveDesign) {
    lines.push("", "LINKED DEVICE VIEWS", "Shared content and styling apply to all devices. Preserve the authored device-specific geometry and property overrides below.");
    for (const device of ["mobile", "tablet", "desktop"] as DeviceTarget[]) {
      const size = boardSize(device);
      lines.push(device.toUpperCase() + " " + size.width + "x" + size.height);
      for (const layer of responsiveElements(project.responsiveDesign, device, size)) {
        lines.push("  " + layer.id + " " + layer.name + ": x=" + layer.x + ", y=" + layer.y + ", width=" + layer.width + ", height=" + layer.height + ", font=" + layer.fontSize + "/" + layer.fontWeight + ", tracking=" + layer.letterSpacing + (layer.cornerRadii ? ", corners=" + JSON.stringify(layer.cornerRadii) : ""));
      }
    }
  }
  lines.push("", "Acceptance check: compare the rendered result against each artboard at its exact target viewport. Avoid replacing exact values with approximate spacing or generic icons.");
  return lines.filter((line) => line !== "").join("\n");
}

function downloadText(filename: string, content: string, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";

  // Chromium-based browsers may ignore a download initiated from a detached
  // anchor, particularly after a second-step action in a popover. Attach it to
  // the live document for the user-initiated click, then remove it immediately.
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  } finally {
    anchor.remove();
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function svgToPng(svg: SVGSVGElement, scale = 3, target: DeviceTarget = "mobile"): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const clean = svg.cloneNode(true) as SVGSVGElement;
    clean.querySelectorAll("[data-editor-only]").forEach((node) => node.remove());
    clean.setAttribute("role", "img");
    clean.querySelectorAll("[tabindex]").forEach((node) => node.removeAttribute("tabindex"));
    clean.querySelectorAll('[role="button"]').forEach((node) => node.removeAttribute("role"));
    const source = new XMLSerializer().serializeToString(clean);
    const blob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      try {
        const screenWidth = svg.viewBox.baseVal.width;
        const screenHeight = svg.viewBox.baseVal.height;
        const bezel = target === "mobile" ? 18 : target === "tablet" ? 22 : 12;
        const stand = target === "desktop" ? 64 : 0;
        const frameWidth = screenWidth + bezel * 2;
        const frameHeight = screenHeight + bezel * 2 + stand;
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(frameWidth * scale);
        canvas.height = Math.ceil(frameHeight * scale);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("The browser could not create an export canvas.");
        context.scale(scale, scale);
        context.fillStyle = "#FFFFFF";
        context.fillRect(0, 0, frameWidth, frameHeight);
        context.fillStyle = "#111315";
        context.shadowColor = "rgba(15, 23, 42, 0.22)";
        context.shadowBlur = target === "desktop" ? 18 : 24;
        context.shadowOffsetY = 8;
        const radius = target === "mobile" ? 52 : target === "tablet" ? 26 : 10;
        context.beginPath();
        context.roundRect(0, 0, frameWidth, screenHeight + bezel * 2, radius);
        context.fill();
        context.shadowColor = "transparent";
        context.shadowBlur = 0;
        context.shadowOffsetY = 0;
        context.save();
        context.beginPath();
        context.roundRect(bezel, bezel, screenWidth, screenHeight, target === "mobile" ? 40 : target === "tablet" ? 18 : 2);
        context.clip();
        context.drawImage(image, bezel, bezel, screenWidth, screenHeight);
        context.restore();
        if (target === "mobile") {
          context.fillStyle = "#050506";
          context.beginPath();
          context.roundRect(frameWidth / 2 - 54, 15, 108, 21, 12);
          context.fill();
        } else if (target === "tablet") {
          context.fillStyle = "#050506";
          context.beginPath();
          context.arc(frameWidth / 2, 10, 3, 0, Math.PI * 2);
          context.fill();
        } else {
          context.fillStyle = "#27292C";
          context.beginPath();
          context.roundRect(frameWidth * 0.4, screenHeight + bezel * 2 - 1, frameWidth * 0.2, 45, 5);
          context.fill();
          context.beginPath();
          context.roundRect(frameWidth * 0.25, screenHeight + bezel * 2 + 38, frameWidth * 0.5, 8, 4);
          context.fill();
        }
        canvas.toBlob((png) => {
          URL.revokeObjectURL(url);
          if (!png) { reject(new Error("Could not render the design into a PNG for the PDF.")); return; }
          png.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer))).catch(reject);
        }, "image/png");
      } catch (error) { URL.revokeObjectURL(url); reject(error); }
    };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("The artboard could not be rendered. Try exporting again.")); };
    image.src = url;
  });
}

function pdfSafe(value: string): string {
  return value
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/\u2022/g, "*")
    .replace(/[\u00A0\t\r]/g, " ")
    .replace(/[^\x20-\x7E]/g, (character) => "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0"));
}

function wrapPdfLine(value: string, width: number, measure: (text: string) => number = text => text.length): string[] {
  const safe = pdfSafe(value);
  const indent = safe.match(/^\s*/)?.[0] || "";
  const body = safe.trimStart();
  const result: string[] = [];
  const available = Math.max(1, width - measure(indent));
  let current = "";
  for (const word of body.split(/\s+/)) {
    const candidate = current ? current + " " + word : word;
    if (measure(candidate) > available && current) { result.push(indent + current); current = word; }
    else current = candidate;
    if (measure(current) > available) {
      let chunk = "";
      for (const character of current) {
        if (chunk && measure(chunk + character) > available) { result.push(indent + chunk); chunk = character; }
        else chunk += character;
      }
      current = chunk;
    }
  }
  result.push(indent + current);
  return result;
}

async function buildPdf(project: SavedProject, svg: SVGSVGElement, prompt: string, target: DeviceTarget, previews?: Array<{ target: DeviceTarget; viewport: { width: number; height: number }; elements: DesignLayer[]; svg: SVGSVGElement }>) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(project.name + " - enV UX/UI Studio");
  pdf.setSubject("Rendered interface previews, AI builder prompt and complete editable design specification");
  pdf.setCreator("enV UX/UI Studio");
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const deviceOrder: DeviceTarget[] = ["mobile", "tablet", "desktop"];
  const visualPreviews = previews?.length
    ? [...previews].sort((a, b) => deviceOrder.indexOf(a.target) - deviceOrder.indexOf(b.target))
    : [{ target, viewport: project.viewport, elements: project.elements, svg }];
  for (const preview of visualPreviews) {
    const previewPng = await svgToPng(preview.svg, 3, preview.target);
    const image = await pdf.embedPng(previewPng);
    const page = pdf.addPage(preview.viewport.width > preview.viewport.height ? [842, 595] : [595, 842]);
    page.drawText("enV UX/UI STUDIO", { x: 28, y: page.getHeight() - 32, size: 10, font: bold, color: rgb(0.15, 0.32, 0.75) });
    const maxWidth = page.getWidth() - 56;
    const title = pdfSafe(project.name).slice(0, 100);
    const titleSize = Math.max(8, Math.min(19, 19 * maxWidth / Math.max(1, bold.widthOfTextAtSize(title, 19))));
    page.drawText(title, { x: 28, y: page.getHeight() - 56, size: titleSize, font: bold, color: rgb(0.07, 0.1, 0.16) });
    page.drawText(preview.target.toUpperCase() + "  |  " + preview.viewport.width + " x " + preview.viewport.height + " px  |  " + preview.elements.length + " layers", { x: 28, y: page.getHeight() - 75, size: 9, font: regular, color: rgb(0.35, 0.39, 0.46) });
    const maxHeight = page.getHeight() - 120;
    const scale = Math.min(maxWidth / image.width, maxHeight / image.height);
    const width = image.width * scale, height = image.height * scale;
    page.drawImage(image, { x: (page.getWidth() - width) / 2, y: Math.max(26, (page.getHeight() - height) / 2 - 24), width, height });
    page.drawText("Visual preview is rendered directly from the editable " + preview.target + " artboard.", { x: 28, y: 14, size: 7, font: regular, color: rgb(0.42, 0.45, 0.5) });
  }

  const completeSpec = JSON.stringify({ ...project, aiPrompt: prompt }, null, 2);
  await pdf.attach(new TextEncoder().encode(completeSpec), "design-spec.json", { mimeType: "application/json", description: "Complete editable design, responsive overrides, original artwork, embedded fonts and AI builder prompt" });
  const short = (value: string, length = 180) => value.length > length ? value.slice(0, length) + "... [complete value in attachment]" : value;
  const responsiveSummary = (design: SavedProject["responsiveDesign"]): string[] => {
    if (!design) return ["Responsive design: this project predates linked device variants."];
    return [
      "Shared design: " + design.baseTarget + " " + design.baseViewport.width + "x" + design.baseViewport.height + "px; " + design.baseElements.length + " shared layers.",
      ...deviceOrder.map(device => {
        const local = design.overrides[device];
        return device + " overrides: " + (local ? Object.keys(local.patches).length + " layer patches, " + local.added.length + " local additions, " + local.removed.length + " local removals" : "inherits shared design") + ".";
      }),
    ];
  };
  const readableSpec = [
    "Complete machine-readable JSON, all assets and the full AI prompt are embedded in design-spec.json. Open the PDF attachment to import or hand off the editable project.",
    "Project: " + project.name + "; active device: " + project.target + "; viewport: " + project.viewport.width + "x" + project.viewport.height + "px; background: " + project.background + ".",
    "Preview devices: " + visualPreviews.map(preview => preview.target + " " + preview.viewport.width + "x" + preview.viewport.height + "px").join("; ") + ".",
    "Breakpoints: " + JSON.stringify(project.breakpoints),
    "Color tokens: " + short(project.tokens.colors.map(token => token.name + "=" + token.value).join(", "), 360),
    "Typography tokens: " + short(project.tokens.typography.map(token => token.name + "=" + token.fontFamily + " " + token.fontSize + "px/" + token.lineHeight + " weight " + token.fontWeight).join("; "), 360),
    "Spacing tokens: " + project.tokens.spacing.slice(0, 32).join(", ") + "px. Reusable components: " + project.reusableComponents.length + ".",
    ...responsiveSummary(project.responsiveDesign),
    "Logical screens: " + (project.screens?.length || 1) + ".",
    ...(project.screens || []).map(screen => "Screen " + short(screen.name, 60) + " (" + screen.id + "): " + screen.elements.length + " layers; " + screen.target + "; " + (screen.responsiveDesign ? "linked device data included" : "reference viewport included") + "."),
    "",
    "ACTIVE ARTBOARD LAYERS (dimensions and spacing in CSS pixels)",
    ...project.elements.flatMap((layer, index) => [
      (index + 1) + ". " + short(layer.name, 60) + " [" + layer.kind + "] id=" + layer.id + "; x/y=" + layer.x + "/" + layer.y + "; size=" + layer.width + "x" + layer.height + "; rotation=" + (layer.rotation || 0) + ".",
      ...(layer.text ? ["Text: " + JSON.stringify(short(layer.text)) + "; type=" + layer.fontFamily + " " + layer.fontSize + "px, weight " + layer.fontWeight + ", line height " + layer.lineHeight + ", tracking " + layer.letterSpacing + ", " + layer.textAlign + "."] : []),
      "Style: fill=" + layer.background + "; text/icon=" + layer.color + "; border=" + layer.borderWidth + "px " + (layer.borderStyle || "solid") + " " + layer.borderColor + "; corners=" + (layer.cornerRadii ? [layer.cornerRadii.topLeft, layer.cornerRadii.topRight, layer.cornerRadii.bottomRight, layer.cornerRadii.bottomLeft].join("/") : layer.radius) + "; opacity=" + layer.opacity + "; shadow=" + layer.shadow + "; padding=" + layer.padding + "; margins=" + [layer.marginTop, layer.marginRight, layer.marginBottom, layer.marginLeft].join("/") + ".",
      "Layout: " + layer.horizontalConstraint + "/" + layer.verticalConstraint + "; min/max width=" + layer.minWidth + "/" + layer.maxWidth + "; visible=" + (layer.visibleOn || deviceOrder).join(",") + (layer.hidden ? "; hidden" : "") + (layer.locked ? "; locked" : "") + "." + (layer.iconName ? " Icon: " + short(layer.iconName, 90) + "." : "") + (layer.imageDataUrl ? " Image asset attached." : "") + (layer.fontDataUrl ? " Font asset attached." : ""),
    ]),
  ];
  const textSize = 8;
  const wrapText = (line: string) => wrapPdfLine(line, 520, text => regular.widthOfTextAtSize(text, textSize));
  // Flow short property lines together on paper while retaining every prompt value.
  // The attached aiPrompt keeps the original line breaks for copying into a builder.
  const promptParagraphs: string[] = [];
  let properties = "";
  for (const line of prompt.split("\n")) {
    if (/^ {3}\S/.test(line)) properties += (properties ? " " : "") + line.trim();
    else {
      if (properties) { promptParagraphs.push("   " + properties); properties = ""; }
      promptParagraphs.push(line);
    }
  }
  if (properties) promptParagraphs.push("   " + properties);
  const pages: Array<{ heading: string; lines: string[] }> = [
    { heading: "AI IMPLEMENTATION PROMPT", lines: promptParagraphs.flatMap(wrapText) },
    { heading: "READABLE DESIGN SPECIFICATION", lines: readableSpec.flatMap(wrapText) },
  ];
  for (const section of pages) {
    let page = pdf.addPage([595, 842]);
    let y = page.getHeight() - 40;
    page.drawText(section.heading, { x: 36, y, size: 12, font: bold, color: rgb(0.07, 0.1, 0.16) });
    y -= 26;
    for (const line of section.lines) {
      if (y < 38) {
        page = pdf.addPage([595, 842]);
        y = page.getHeight() - 40;
      }
      if (line) page.drawText(pdfSafe(line), { x: 36, y, size: textSize, font: regular, color: rgb(0.16, 0.19, 0.24) });
      y -= 11;
    }
  }
  return pdf.save();
}

function fieldClass() {
  return "mt-1 w-full min-w-0 rounded-lg border border-border bg-surface px-2.5 py-2 text-sm text-fg outline-none focus:border-accent focus:ring-2 focus:ring-accent/20";
}

function ElementVisual({ kind }: { kind: LayerKind }) {
  if (["rect", "ellipse", "triangle", "diamond", "hexagon", "star", "line", "divider", "pill"].includes(kind)) {
    return <span className="uxui-element-preview" aria-hidden="true"><span className={"uxui-element-shape uxui-element-shape-" + kind} /></span>;
  }
  let visual: ReactNode;
  switch (kind) {
    case "text": visual = <span className="uxui-mini-text"><i /><i /><i /></span>; break;
    case "button": visual = <span className="uxui-mini-button">Continue</span>; break;
    case "card": visual = <span className="uxui-mini-card"><i /><i /><i /></span>; break;
    case "input":
    case "dropdown":
    case "search":
    case "textarea": visual = <span className={"uxui-mini-field uxui-mini-field-" + kind}><i />{kind === "search" ? <Search size={10} /> : null}</span>; break;
    case "image":
    case "video": visual = <ImagePlus size={22} strokeWidth={1.8} />; break;
    case "icon": visual = <Shapes size={22} strokeWidth={1.8} />; break;
    case "navbar":
    case "menu":
    case "tabs":
    case "tabbar": visual = <span className={"uxui-mini-navigation uxui-mini-navigation-" + kind}><i /><i /><i /></span>; break;
    case "checkbox": visual = <span className="uxui-mini-check"><Check size={12} /></span>; break;
    case "radio": visual = <span className="uxui-mini-radio"><i /></span>; break;
    case "avatar": visual = <span className="uxui-mini-avatar">A</span>; break;
    case "badge": visual = <span className="uxui-mini-badge">NEW</span>; break;
    case "switch":
    case "toggle": visual = <span className="uxui-mini-switch"><i /></span>; break;
    case "progress":
    case "slider": visual = <span className={"uxui-mini-progress uxui-mini-progress-" + kind}><i /><i /><i /></span>; break;
    case "chart": visual = <span className="uxui-mini-chart"><i /><i /><i /><i /></span>; break;
    case "table":
    case "row":
    case "list": visual = <span className={"uxui-mini-list uxui-mini-list-" + kind}><i /><i /><i /></span>; break;
    case "modal": visual = <span className="uxui-mini-modal"><i /><i /><i /></span>; break;
    case "breadcrumb": visual = <span className="uxui-mini-breadcrumb"><i /><i /><i /></span>; break;
    case "tooltip": visual = <span className="uxui-mini-tooltip">?</span>; break;
    case "logo": visual = <span className="uxui-mini-logo">enV</span>; break;
    case "spacer": visual = <span className="uxui-mini-spacer"><i /><i /></span>; break;
    default: visual = <Layers size={22} strokeWidth={1.8} />;
  }
  return <span className={"uxui-element-preview uxui-element-preview-" + kind} aria-hidden="true">{visual}</span>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label data-field={label} className="block min-w-0 text-xs font-medium text-muted"><span>{label}</span>{children}</label>;
}

export function UxUiStudioEngine() {
  const telemetry = useToolExecutionTelemetry();
  const initialDesign = useMemo(() => ({ name: "Untitled design", background: "#FFFFFF", elements: [] as DesignLayer[] }), []);
  const [target, setTarget] = useState<DeviceTarget>("mobile");
  const [preferredTarget, setPreferredTarget] = useState<DeviceTarget>("mobile");
  const [devicePreferenceLoaded, setDevicePreferenceLoaded] = useState(false);
  const [onboarding, setOnboarding] = useState(true);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [showToolsPanel, setShowToolsPanel] = useState(false);
  const [showExportPanel, setShowExportPanel] = useState(false);
  const [showMoreLayers, setShowMoreLayers] = useState(false);
  const [showInspector, setShowInspector] = useState(false);
  const [activeScreenId, setActiveScreenId] = useState("screen-home");
  const [screens, setScreens] = useState<DesignScreen[]>([{ id: "screen-home", name: "Screen 1", target: "mobile", background: "#FFFFFF", customArtboard: false, customWidth: 390, customHeight: 844, elements: [], updatedAt: new Date().toISOString() }]);
  const [prototypePreview, setPrototypePreview] = useState(false);
  const [prototypeHistory, setPrototypeHistory] = useState<string[]>([]);
  const [prototypeStartScreenId, setPrototypeStartScreenId] = useState("screen-home");
  const [paletteMode, setPaletteMode] = useState<"fill" | "text">("fill");
  const [helpOpen, setHelpOpen] = useState(false);
  const [savedProject, setSavedProject] = useState<SavedProject | null>(null);
  const [drafts, setDrafts] = useState<SavedProject[]>([]);
  const [draftSearch, setDraftSearch] = useState("");
  const [draftFavoritesOnly, setDraftFavoritesOnly] = useState(false);
  const [activeDraftId, setActiveDraftId] = useState("");
  const [projectName, setProjectName] = useState(initialDesign.name);
  const [projectBrief, setProjectBrief] = useState("");
  const [background, setBackground] = useState(initialDesign.background);
  const [customArtboard, setCustomArtboard] = useState(false);
  const [customWidth, setCustomWidth] = useState(390);
  const [customHeight, setCustomHeight] = useState(844);
  const [tokens, setTokens] = useState<DesignTokens>(DEFAULT_TOKENS);
  const [reusableComponents, setReusableComponents] = useState<DesignLayer[]>([]);
  const [tokenNameDraft, setTokenNameDraft] = useState("brand");
  const [tokenValueDraft, setTokenValueDraft] = useState("#2563EB");
  const [elements, setElementsState] = useState<DesignLayer[]>(initialDesign.elements);
  const elementsRef = useRef(initialDesign.elements);
  const responsiveRef = useRef(createResponsiveDesign(initialDesign.elements, "mobile", { width: 390, height: 844 }));
  const [responsiveRevision, setResponsiveRevision] = useState(0);
  const [responsiveEditMode, setResponsiveEditMode] = useState<ResponsiveEditMode>("shared");
  const [undoStack, setUndoStack] = useState<DesignHistory[]>([]);
  const [redoStack, setRedoStack] = useState<DesignHistory[]>([]);
  const [selectedId, setSelectedId] = useState(initialDesign.elements[0]?.id || "");
  const [leftTab, setLeftTab] = useState<PanelTab>("toolkits");
  const [activeToolkitId, setActiveToolkitId] = useState("icons");
  const [toolkitPage, setToolkitPage] = useState(false);
  const [editTool, setEditTool] = useState("move");
  const [inlineToolkit, setInlineToolkit] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [cutoutStrength, setCutoutStrength] = useState(40);
  const [keyColor, setKeyColor] = useState("#00ff00");
  const [keyPicking, setKeyPicking] = useState(false);
  const keySampleRequest = useRef(0);
  const [keySoftness, setKeySoftness] = useState(24);
  const [keySpill, setKeySpill] = useState(0.6);
  const [cutoutMode, setCutoutMode] = useState<"edge" | "global">("edge");
  const [repairImageId, setRepairImageId] = useState("");
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const imageReplaceId = useRef("");
  const [canvasSelected, setCanvasSelected] = useState(false);
  const [bundledIconNames, setBundledIconNames] = useState<string[]>([]);
  const [fontVisibleCount, setFontVisibleCount] = useState(24);
  const [qaReport, setQaReport] = useState<string[]>([]);
  const [showQaReport, setShowQaReport] = useState(false);
  const [toolkitSearch, setToolkitSearch] = useState("");
  const [isExpanded, setIsExpanded] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [clipboardLayers, setClipboardLayers] = useState<DesignLayer[]>([]);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("design");
  const [iconQuery, setIconQuery] = useState("");
  const [iconBrowseCategory, setIconBrowseCategory] = useState("Navigation");
  const [iconPrefix, setIconPrefix] = useState("all");
  const [fontQuery, setFontQuery] = useState("");
  const [fontPreviewText, setFontPreviewText] = useState("Design systems that scale 012345");
  const [animateFontPreviews, setAnimateFontPreviews] = useState(true);
  const [fontCategory, setFontCategory] = useState("All");
  const [remoteFonts, setRemoteFonts] = useState<FontLibraryItem[]>([]);
  const [fontCatalogLoading, setFontCatalogLoading] = useState(false);
  const [fontCatalogError, setFontCatalogError] = useState("");
  const [fontCatalogReload, setFontCatalogReload] = useState(0);
  const fontCatalogRequested = useRef(false);
  const [fontDownloadId, setFontDownloadId] = useState("");
  const [iconResults, setIconResults] = useState<string[]>([]);
  const [iconResultQuery, setIconResultQuery] = useState("");
  const [iconTotal, setIconTotal] = useState(0);
  const [iconStart, setIconStart] = useState(0);
  const [iconCollections, setIconCollections] = useState<Record<string, { name?: string; author?: { name?: string }; license?: { title?: string } }>>({});
  const [iconLoading, setIconLoading] = useState(false);
  const [iconError, setIconError] = useState("");
  const [showGrid, setShowGrid] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [homeScrolled, setHomeScrolled] = useState(false);
  const [availableHomeHeight, setAvailableHomeHeight] = useState(0);
  const [canvasStageSize, setCanvasStageSize] = useState({ width: 0, height: 0 });
  const [availableEditorHeight, setAvailableEditorHeight] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState("");
  const homeRootRef = useRef<HTMLElement | null>(null);
  const artboardRef = useRef<SVGSVGElement | null>(null);
  const toolkitContentRef = useRef<HTMLDivElement | null>(null);
  const canvasStageRef = useRef<HTMLDivElement | null>(null);
  const studioRootRef = useRef<HTMLElement | null>(null);
  const quickImageInputRef = useRef<HTMLInputElement | null>(null);
  const screenshotInputRef = useRef<HTMLInputElement | null>(null);
  const elementImportInputRef = useRef<HTMLInputElement | null>(null);
  const presetImportInputRef = useRef<HTMLInputElement | null>(null);
  const iconImportInputRef = useRef<HTMLInputElement | null>(null);
  const customFontRequests = useRef(new Map<string, Promise<FontFace>>());
  const resizeRef = useRef<{ id: string; x: number; y: number; width: number; height: number; pointerX: number; pointerY: number; rotation: number; fontSize?: number } | null>(null);
  const dragRef = useRef<{ id: string; pointerX: number; pointerY: number; startX: number; startY: number; groupStarts?: Array<{ id: string; x: number; y: number }> } | null>(null);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(DEVICE_TARGET_STORAGE_KEY);
      if (stored === "mobile" || stored === "tablet" || stored === "desktop") {
        setPreferredTarget(stored);
        setTarget(stored);
      }
    } catch { /* A blocked or unavailable local store falls back to Mobile. */ }
    finally { setDevicePreferenceLoaded(true); }
  }, []);

  useEffect(() => {
    if (!devicePreferenceLoaded) return;
    try { window.localStorage.setItem(DEVICE_TARGET_STORAGE_KEY, preferredTarget); }
    catch { /* The editor remains usable when preferences cannot be persisted. */ }
  }, [preferredTarget, devicePreferenceLoaded]);

  useEffect(() => {
    if (!onboarding) return;
    const home = homeRootRef.current;
    if (!home) return;
    let frame = 0;
    const measure = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
        const remaining = viewportHeight - home.getBoundingClientRect().top - 16;
        setAvailableHomeHeight(Math.max(160, Math.floor(remaining)));
      });
    };
    measure();
    window.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("scroll", measure);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("scroll", measure);
    };
  }, [onboarding]);

  useEffect(() => {
    if (!showToolsPanel) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const modal = studioRootRef.current?.querySelector<HTMLElement>(".uxui-tools-drawer");
    const focusable = () => Array.from(modal?.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex="0"]') || []).filter((node) => node.getClientRects().length);
    const frame = window.requestAnimationFrame(() => focusable()[0]?.focus());
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); closeToolkit(); }
      if (event.key === "Tab") {
        const items = focusable(); const first = items[0]; const last = items[items.length - 1];
        if (event.shiftKey && (document.activeElement === first || !modal?.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || !modal?.contains(document.activeElement))) { event.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener("keydown", dismissOnEscape);
    return () => { window.cancelAnimationFrame(frame); window.removeEventListener("keydown", dismissOnEscape); if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true }); };
  }, [showToolsPanel]);

  useEffect(() => {
    const stage = canvasStageRef.current;
    if (!stage || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const next = { width: entry.contentRect.width, height: entry.contentRect.height };
      setCanvasStageSize((previous) =>
        Math.abs(previous.width - next.width) < 0.5 && Math.abs(previous.height - next.height) < 0.5
          ? previous
          : next,
      );
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [onboarding, isExpanded]);

  useEffect(() => {
    const root = studioRootRef.current;
    if (!root) return;
    const measureAvailableHeight = () => {
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
      const rootTop = Math.max(0, root.getBoundingClientRect().top);
      const next = Math.max(240, Math.floor(viewportHeight - rootTop - 8));
      setAvailableEditorHeight((previous) => Math.abs(previous - next) < 2 ? previous : next);
    };
    measureAvailableHeight();
    window.addEventListener("resize", measureAvailableHeight);
    window.addEventListener("orientationchange", measureAvailableHeight);
    window.visualViewport?.addEventListener("resize", measureAvailableHeight);
    const parentObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measureAvailableHeight);
    if (root.parentElement) parentObserver?.observe(root.parentElement);
    return () => {
      window.removeEventListener("resize", measureAvailableHeight);
      window.removeEventListener("orientationchange", measureAvailableHeight);
      window.visualViewport?.removeEventListener("resize", measureAvailableHeight);
      parentObserver?.disconnect();
    };
  }, [onboarding, isExpanded]);

  const board = useMemo(() => customArtboard ? { width: customWidth, height: customHeight } : boardSize(target), [customArtboard, customWidth, customHeight, target]);
  function setElements(next: DesignLayer[] | ((previous: DesignLayer[]) => DesignLayer[])) {
    const updated = typeof next === "function" ? next(elementsRef.current) : next;
    responsiveRef.current = commitResponsiveElements(responsiveRef.current, target, board, updated, responsiveEditMode);
    elementsRef.current = responsiveElements(responsiveRef.current, target, board);
    setElementsState(elementsRef.current);
    setResponsiveRevision(value => value + 1);
  }

  function replaceResponsiveDesign(next: DesignLayer[], nextTarget: DeviceTarget, size: { width: number; height: number }, saved?: unknown) {
    responsiveRef.current = restoreResponsiveDesign(saved, next, nextTarget, size);
    elementsRef.current = responsiveElements(responsiveRef.current, nextTarget, size);
    setElementsState(elementsRef.current);
    setResponsiveRevision(value => value + 1);
  }
  useLayoutEffect(() => {
    elementsRef.current = responsiveElements(responsiveRef.current, target, board);
    setElementsState(elementsRef.current);
  }, [target, board]);
  const requestedDeviceWidth = Math.max(1, Math.min(
    board.width * zoom / 100,
    target === "mobile" ? 430 : target === "tablet" ? 700 : 940,
  ));
  // Fit every selected device into the visible canvas, not only phones. The frame and
  // the SVG artboard share one scale so tablet/desktop layouts cannot be clipped or distorted.
  const requestedDeviceHeight = requestedDeviceWidth * board.height / Math.max(1, board.width);
  const deviceFrameChromeWidth = target === "mobile" ? 24 : target === "tablet" ? 32 : 22;
  const deviceFrameChromeHeight = deviceFrameChromeWidth;
  const deviceFitScale = canvasStageSize.width > 0 && canvasStageSize.height > 0
    ? Math.max(0.01, Math.min(
        1,
        canvasStageSize.width / (requestedDeviceWidth + deviceFrameChromeWidth),
        canvasStageSize.height / (requestedDeviceHeight + deviceFrameChromeHeight),
      ))
    : 1;
  const deviceFrameScale = deviceFitScale;
  const deviceDisplayWidth = requestedDeviceWidth * deviceFrameScale;
  const deviceFrameDimensions = target === "mobile"
    ? { padding: 8, border: 4, radius: 54, screenRadius: 40 }
    : target === "tablet"
      ? { padding: 11, border: 5, radius: 29, screenRadius: 17 }
      : { padding: 9, border: 2, radius: 12, screenRadius: 2 };

  // A fitted preview always starts at the visible origin; do not preserve a stale pan
  // offset when switching between mobile, tablet and desktop canvas sizes.
  useEffect(() => {
    const stage = canvasStageRef.current;
    if (!stage) return;
    const resetViewport = () => {
      stage.scrollLeft = 0;
      stage.scrollTop = 0;
    };
    resetViewport();
    const frame = window.requestAnimationFrame(resetViewport);
    return () => window.cancelAnimationFrame(frame);
  }, [deviceDisplayWidth, board.width, board.height, target, canvasStageSize.width, canvasStageSize.height, availableEditorHeight]);

  const selected = elements.find((item) => item.id === selectedId) || null;
  const selectedLayers = elements.filter((item) => selectedIds.includes(item.id));
  const selectedHasText = Boolean(selected && TEXT_LAYER_KINDS.includes(selected.kind));
  useEffect(() => {
    setSelectedIds(previous => {
      const next = selectedId ? previous.filter(id => elements.some(layer => layer.id === id)) : [];
      if (selectedId && !next.includes(selectedId)) return [selectedId];
      return next.length === previous.length && next.every((id, index) => id === previous[index]) ? previous : next;
    });
  }, [selectedId, elements]);
  const fontChoices = useMemo(() => {
    const byFamily = new Map<string, FontLibraryItem>();
    for (const font of FONT_LIBRARY) {
      const id = font.provider === "google" ? font.family.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : undefined;
      byFamily.set(font.family.toLowerCase(), { ...font, id });
    }
    for (const font of remoteFonts) byFamily.set(font.family.toLowerCase(), font);
    return Array.from(byFamily.values()).sort((a,b) => Number(Boolean(BUNDLED_STUDIO_FONTS[b.family])) - Number(Boolean(BUNDLED_STUDIO_FONTS[a.family])) || a.family.localeCompare(b.family));
  }, [remoteFonts]);
  const uniqueColors = useMemo(() => Array.from(new Set([background, ...elements.flatMap((item) => [item.color, item.background, item.borderColor]), ...tokens.colors.map((token) => token.value)].filter((color) => color && color !== "transparent"))), [background, elements, tokens]);
  // The revision invalidates this serialized snapshot after the editing ref changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const project = useMemo(() => ({ ...buildProjectSpec(projectName, target, background, board, elements, tokens, reusableComponents), description: projectBrief, responsiveDesign: responsiveRef.current, screens: screens.map(screen => screen.id === activeScreenId ? { ...screen, elements, target, background, customArtboard, customWidth, customHeight, responsiveDesign: responsiveRef.current } : screen), activeScreenId }), [projectName, projectBrief, target, background, board, elements, tokens, reusableComponents, screens, activeScreenId, customArtboard, customWidth, customHeight, responsiveRevision]);
  const hasPrototypeLinks = elements.some((layer) => Boolean(layer.prototypeTargetScreenId) && screens.some((screen) => screen.id === layer.prototypeTargetScreenId));

  useEffect(() => {
    if (!activeScreenId) return;
    setScreens((previous) => {
      const current = previous.find((screen) => screen.id === activeScreenId);
      if (!current) return previous;
      if (current.elements === elements && current.responsiveDesign === responsiveRef.current && current.target === target && current.background === background && current.customArtboard === customArtboard && current.customWidth === customWidth && current.customHeight === customHeight) return previous;
      const updated: DesignScreen = { ...current, elements, target, background, customArtboard, customWidth, customHeight, responsiveDesign: responsiveRef.current, updatedAt: new Date().toISOString() };
      return previous.map((screen) => screen.id === activeScreenId ? updated : screen);
    });
  }, [activeScreenId, elements, target, background, customArtboard, customWidth, customHeight, responsiveRevision]);
  const aiPrompt = useMemo(() => buildAiPrompt(project), [project]);
  const searchingToolkit = Boolean(toolkitSearch.trim()) && !inlineToolkit;
  const effectiveIconQuery = studioSearchTerms(searchingToolkit ? toolkitSearch : iconQuery).join(" ");
  const quickIconResults = (iconBrowseCategory === "All bundled" ? bundledIconNames : (ICON_BROWSE_CATEGORIES.find((category)=>category.name===iconBrowseCategory)?.icons || ICON_BROWSE_CATEGORIES[0].icons))
    .filter(name => !bundledIconNames.length || bundledIconNames.includes(name))
    .filter(name => iconPrefix === "all" || name.startsWith(iconPrefix + ":"));
  const localIconResults = bundledIconNames.filter(name => (searchingToolkit || iconPrefix === "all" || name.startsWith(iconPrefix + ":")) && matchesStudioSearch(name, effectiveIconQuery));
  const visibleIconResults = Array.from(new Set(effectiveIconQuery || searchingToolkit ? [...localIconResults, ...(iconResultQuery === effectiveIconQuery ? iconResults : [])] : quickIconResults));
  const searchComponents = COMPONENTS.filter(item => studioSearchIncludes(toolkitSearch, "elements") && matchesStudioSearch(item.label + " " + item.description, toolkitSearch));
  const searchShapes = STUDIO_SHAPE_PRESETS.filter(item => studioSearchIncludes(toolkitSearch, "shapes") && matchesStudioSearch(item.label + " " + item.description, toolkitSearch));
  const searchFonts = fontChoices.filter(item => studioSearchIncludes(toolkitSearch, "fonts") && matchesStudioSearch(item.family + " " + item.category, toolkitSearch));
  const searchPresets = PRESETS.filter(item => studioSearchIncludes(toolkitSearch, "presets") && matchesStudioSearch(item.label + " " + item.description, toolkitSearch));
  const searchTools = STUDIO_TOOLKITS.filter(item => studioSearchIncludes(toolkitSearch, "tools") && matchesStudioSearch(item.name + " " + item.description, toolkitSearch));
  const searchIcons = studioSearchIncludes(toolkitSearch, "icons") ? visibleIconResults : [];
  const searchColors = tokens.colors.filter(item => studioSearchIncludes(toolkitSearch, "tokens") && matchesStudioSearch(item.name + " " + item.value, toolkitSearch));
  const searchCount = searchComponents.length + searchShapes.length + searchFonts.length + searchPresets.length + searchTools.length + searchIcons.length + searchColors.length;
  const filteredFonts = fontChoices.filter((font) => font.family.toLowerCase().includes(fontQuery.toLowerCase()) && (fontCategory === "All" || font.category === fontCategory) && (!toolkitSearch.trim() || font.family.toLowerCase().includes(toolkitSearch.trim().toLowerCase())));

  useEffect(() => { void getBundledStudioIconNames().then(setBundledIconNames).catch(() => undefined); }, []);
  useEffect(() => { setFontVisibleCount(24); }, [fontQuery, fontCategory, toolkitSearch]);
  const fontsInUse = useMemo(()=>Array.from(new Set(elements.map((layer)=>layer.fontFamily).filter((family)=>FONT_LIBRARY.some((font)=>font.family===family&&font.provider==="google")))),[elements]);
  const customFonts = useMemo(() => elements.filter((layer) => layer.fontDataUrl && layer.fontFamily), [elements]);

  useEffect(() => {
    try {
      const listRaw = localStorage.getItem(DRAFTS_STORAGE_KEY);
      const listParsed = listRaw ? (JSON.parse(listRaw) as unknown) : [];
      const storedDrafts = Array.isArray(listParsed) ? listParsed.filter((item): item is SavedProject =>
        Boolean(item && typeof item === "object" && (item as SavedProject).schemaVersion === 2 &&
          Array.isArray((item as SavedProject).elements) && (item as SavedProject).viewport?.width)).map(unpackStudioProjectAssets) : [];
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = unpackStudioProjectAssets(JSON.parse(stored)) as Omit<SavedProject, "schemaVersion"> & { schemaVersion: number };
        if ((parsed.schemaVersion === 1 || parsed.schemaVersion === 2) && Array.isArray(parsed.elements) && parsed.viewport?.width) {
          const normalized = {
            ...parsed, id: parsed.id || "draft-" + Date.now().toString(36), schemaVersion: 2 as const,
            elements: parsed.elements.map((layer: Partial<DesignLayer>) => ({
              ...layer, horizontalConstraint: layer.horizontalConstraint || "left",
              verticalConstraint: layer.verticalConstraint || "top", minWidth: layer.minWidth ?? 0,
              maxWidth: layer.maxWidth ?? 0, visibleOn: layer.visibleOn || ["mobile", "tablet", "desktop"],
              referenceWidth: layer.referenceWidth || parsed.viewport.width,
              referenceHeight: layer.referenceHeight || parsed.viewport.height,
              componentKey: layer.componentKey || "", fontDataUrl: layer.fontDataUrl || "", rotation: layer.rotation || 0,
            } as DesignLayer)),
            tokens: parsed.tokens || DEFAULT_TOKENS, breakpoints: parsed.breakpoints || DESIGN_BREAKPOINTS,
            reusableComponents: parsed.reusableComponents || [],
          } as SavedProject;
          const restoredScreens: DesignScreen[] = Array.isArray(parsed.screens) && parsed.screens.length
            ? parsed.screens.filter((screen) => screen && typeof screen.id === "string" && Array.isArray(screen.elements)).map((screen) => ({
                ...screen,
                id: screen.id || newScreenId(),
                name: typeof screen.name === "string" && screen.name.trim() ? screen.name : "Screen",
                target: (["mobile", "tablet", "desktop"].includes(screen.target) ? screen.target : parsed.target) as DeviceTarget,
                background: typeof screen.background === "string" ? screen.background : parsed.background,
                customArtboard: Boolean(screen.customArtboard),
                customWidth: Number.isFinite(screen.customWidth) ? Math.max(160, Math.min(4096, screen.customWidth)) : parsed.viewport.width,
                customHeight: Number.isFinite(screen.customHeight) ? Math.max(240, Math.min(4096, screen.customHeight)) : parsed.viewport.height,
                elements: screen.elements.map((layer: Partial<DesignLayer>) => ({
                  ...layer, horizontalConstraint: layer.horizontalConstraint || "left",
                  verticalConstraint: layer.verticalConstraint || "top", minWidth: layer.minWidth ?? 0,
                  maxWidth: layer.maxWidth ?? 0, visibleOn: layer.visibleOn || ["mobile", "tablet", "desktop"],
                  referenceWidth: layer.referenceWidth || parsed.viewport.width,
                  referenceHeight: layer.referenceHeight || parsed.viewport.height,
                  componentKey: layer.componentKey || "", fontDataUrl: layer.fontDataUrl || "", rotation: layer.rotation || 0,
                } as DesignLayer)),
                updatedAt: screen.updatedAt || parsed.updatedAt || new Date().toISOString(),
              }))
            : [{
                id: "screen-home", name: "Screen 1", target: normalized.target, background: normalized.background,
                customArtboard: true, customWidth: normalized.viewport.width, customHeight: normalized.viewport.height,
                elements: normalized.elements, updatedAt: normalized.updatedAt || new Date().toISOString(),
              }];
          const initialScreen = restoredScreens.find((screen) => screen.id === parsed.activeScreenId) || restoredScreens[0];
          const hydrated: SavedProject = {
            ...normalized, screens: restoredScreens, activeScreenId: initialScreen.id,
            target: initialScreen.target, background: initialScreen.background,
            viewport: { width: initialScreen.customArtboard ? initialScreen.customWidth : boardSize(initialScreen.target).width,
              height: initialScreen.customArtboard ? initialScreen.customHeight : boardSize(initialScreen.target).height },
            elements: initialScreen.elements,
          };
          const merged = [hydrated, ...storedDrafts.filter((item) => item.id !== hydrated.id)]
            .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || "")).slice(0, 50);
          localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(merged.map(packStudioProjectAssets)));
          setSavedProject(hydrated); setDrafts(merged); setProjectName(hydrated.name); setProjectBrief(hydrated.description || "");
          setScreens(restoredScreens); setActiveScreenId(initialScreen.id);
          setTarget(initialScreen.target); setBackground(initialScreen.background); setCustomArtboard(initialScreen.customArtboard);
          setCustomWidth(initialScreen.customWidth); setCustomHeight(initialScreen.customHeight);
          setTokens(hydrated.tokens); setReusableComponents(hydrated.reusableComponents);
          replaceResponsiveDesign(initialScreen.elements, initialScreen.target, { width: initialScreen.customArtboard ? initialScreen.customWidth : boardSize(initialScreen.target).width, height: initialScreen.customArtboard ? initialScreen.customHeight : boardSize(initialScreen.target).height }, initialScreen.responsiveDesign || parsed.responsiveDesign); setSelectedId(initialScreen.elements[0]?.id || "");
        } else setDrafts(storedDrafts);
      } else setDrafts(storedDrafts);
    } catch { /* A corrupt local draft does not block the studio. */ }
    finally { setDraftLoaded(true); }
  }, []);

  useEffect(() => {
    if (!draftLoaded || onboarding || (!project.elements.length && project.name.trim() === "Untitled design" && screens.length <= 1 && project.background === "#FFFFFF" && project.viewport.width === boardSize(project.target).width && project.viewport.height === boardSize(project.target).height)) return;
    try {
      const nextId = activeDraftId || "draft-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
      const saved = {
        ...project, id: nextId,
        description: projectBrief,
        category: savedProject?.category || "Uncategorized",
        isFavorite: savedProject?.isFavorite || false,
      } as SavedProject;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(packStudioProjectAssets(saved)));
      const raw = localStorage.getItem(DRAFTS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) as unknown : [];
      const existing = Array.isArray(parsed) ? parsed.filter((item): item is SavedProject =>
        Boolean(item && typeof item === "object" && (item as SavedProject).schemaVersion === 2)).map(unpackStudioProjectAssets) : [];
      const nextDrafts = [saved, ...existing.filter((item) => item.id !== nextId)]
        .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || "")).slice(0, 50);
      localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(nextDrafts.map(packStudioProjectAssets)));
      setSavedProject(saved); setDrafts(nextDrafts);
      if (!activeDraftId) setActiveDraftId(nextId);
    } catch { setNotice("This browser could not save the draft locally. Export the project JSON for a backup."); }
  }, [project, projectBrief, onboarding, draftLoaded, activeDraftId, savedProject?.category, savedProject?.description, savedProject?.isFavorite, screens.length]);

  const searchFontCatalog = searchingToolkit && studioSearchIncludes(toolkitSearch, "fonts");
  useEffect(() => {
    if ((!showToolsPanel && !inlineToolkit) || (leftTab !== "fonts" && !searchFontCatalog) || fontCatalogRequested.current) return;
    fontCatalogRequested.current = true;
    const controller = new AbortController();
    setFontCatalogLoading(true);
    setFontCatalogError("");
    fetch("https://api.fontsource.org/v1/fonts?type=google", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("The open font catalogue is temporarily unavailable.");
        const payload = await response.json() as unknown;
        if (!Array.isArray(payload)) throw new Error("The font catalogue returned an unexpected response.");
        const mapped = (payload as FontsourceFontRecord[])
          .filter((font) => typeof font.family === "string" && typeof font.id === "string")
          .map((font): FontLibraryItem => ({
            family: font.family!, id: font.id!, category: fontsourceCategory(font.category), provider: "google",
            weights: Array.isArray(font.weights) ? font.weights.filter((weight): weight is number => Number.isFinite(weight)) : [],
            styles: Array.isArray(font.styles) ? font.styles.filter((style): style is string => typeof style === "string") : [],
            variable: font.variable === true,
          }));
        setRemoteFonts(mapped);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setFontCatalogError(error instanceof Error ? error.message : "Could not load the font catalogue.");
      })
      .finally(() => { if (!controller.signal.aborted) setFontCatalogLoading(false); });
    return () => { controller.abort(); fontCatalogRequested.current = false; };
  }, [leftTab, fontCatalogReload, showToolsPanel, inlineToolkit, searchFontCatalog]);

  useEffect(() => {
    setIconLoading(false);
    if ((!showToolsPanel && !inlineToolkit) || (!searchingToolkit && leftTab !== "icons") || effectiveIconQuery.length < 2 || (searchingToolkit && !studioSearchIncludes(toolkitSearch, "icons"))) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIconLoading(true);
      setIconError("");
      try {
        const url = "https://api.iconify.design/search?query=" + encodeURIComponent(effectiveIconQuery) + "&limit=32&start=" + iconStart + (!searchingToolkit && iconPrefix !== "all" ? "&prefix=" + encodeURIComponent(iconPrefix) : "");
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error("The icon catalogue is temporarily unavailable.");
        const payload = await response.json() as { icons?: string[]; total?: number; collections?: typeof iconCollections };
        const found = payload.icons || [];
        if (controller.signal.aborted) return;
        setIconResultQuery(effectiveIconQuery);
        setIconResults((old) => iconStart === 0 ? found : [...old, ...found]);
        setIconTotal(payload.total || 0);
        setIconCollections(payload.collections || {});
      } catch (error) {
        if (!controller.signal.aborted) setIconError(error instanceof Error ? error.message : "Could not search the icon catalogue.");
      } finally {
        if (!controller.signal.aborted) setIconLoading(false);
      }
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [leftTab, effectiveIconQuery, iconStart, iconPrefix, searchingToolkit, toolkitSearch, showToolsPanel, inlineToolkit]);

  useEffect(() => {
    for (const family of fontsInUse) void loadStudioFont(family).catch(() => undefined);
  }, [fontsInUse]);

  useEffect(() => {
    let cancelled = false;
    for (const layer of customFonts) {
      const key = layer.fontFamily + "|" + layer.fontDataUrl;
      let request = customFontRequests.current.get(key);
      if (!request) {
        try {
          request = new FontFace(layer.fontFamily, "url(" + JSON.stringify(layer.fontDataUrl) + ")", { weight: studioFontWeightRange(layer.fontDataUrl) }).load().then((loaded) => { document.fonts.add(loaded); return loaded; });
          customFontRequests.current.set(key, request);
        } catch { if (!cancelled) setNotice("A custom font could not be loaded. Check the imported font file."); }
      }
      if (request) void request.catch(() => { if (!cancelled) setNotice("A custom font could not be loaded. Re-import a valid TTF, OTF, WOFF or WOFF2 file."); });
    }
    return () => { cancelled = true; };
  }, [customFonts]);

  useLayoutEffect(() => {
    if (showToolsPanel || editTool === "move" || !window.matchMedia("(max-height: 600px)").matches) return;
    studioRootRef.current?.querySelector(".uxui-edit-tray")?.scrollIntoView({ block: "end", inline: "nearest" });
  }, [editTool, inlineToolkit, showToolsPanel]);

  function chooseStartingTarget(nextTarget: DeviceTarget) {
    const size = boardSize(nextTarget);
    setPreferredTarget(nextTarget);
    setTarget(nextTarget);
    setCustomArtboard(false);
    setCustomWidth(size.width);
    setCustomHeight(size.height);
  }

  function startDesign(nextTarget: DeviceTarget = preferredTarget, presetId?: string) {
    const created = presetId ? createPreset(nextTarget, presetId) : { name: "Untitled design", background: "#FFFFFF", elements: [] as DesignLayer[] };
    const size = boardSize(nextTarget);
    setCustomArtboard(false); setCustomWidth(size.width); setCustomHeight(size.height);
    setTarget(nextTarget); setProjectName(created.name); setBackground(created.background);
    setProjectBrief("");
    setTokens(DEFAULT_TOKENS); setReusableComponents([]);
    const nextScreenId = newScreenId();
    setScreens([{ id: nextScreenId, name: "Screen 1", target: nextTarget, background: created.background, customArtboard: false, customWidth: size.width, customHeight: size.height, elements: created.elements, updatedAt: new Date().toISOString() }]);
    setActiveScreenId(nextScreenId);
    replaceResponsiveDesign(created.elements, nextTarget, size); setResponsiveEditMode("shared"); setSelectedId(created.elements[0]?.id || "");
    setUndoStack([]); setRedoStack([]); setLeftTab("toolkits"); setToolkitSearch("");
    closeToolkit(); setShowExportPanel(false);
    setZoom(100); setHomeScrolled(false); setActiveDraftId(""); setSavedProject(null); setOnboarding(false);
    setPreferredTarget(nextTarget); setIsExpanded(true); setShowInspector(false); setPrototypePreview(false);
    setNotice("");
  }

  function continueSaved(draft: SavedProject | null = savedProject) {
    if (!draft) return;
    const restoredScreens = draft.screens?.length ? draft.screens : [{
      id: newScreenId(), name: "Screen 1", target: draft.target, background: draft.background,
      customArtboard: true, customWidth: draft.viewport.width, customHeight: draft.viewport.height,
      elements: draft.elements, updatedAt: draft.updatedAt,
    }];
    const currentScreen = restoredScreens.find((screen) => screen.id === draft.activeScreenId) || restoredScreens[0];
    setScreens(restoredScreens);
    setActiveScreenId(currentScreen.id);
    setProjectName(draft.name); setTarget(currentScreen.target); setBackground(currentScreen.background);
    setProjectBrief(draft.description || "");
    setCustomArtboard(currentScreen.customArtboard); setCustomWidth(currentScreen.customWidth); setCustomHeight(currentScreen.customHeight);
    setTokens(draft.tokens || DEFAULT_TOKENS); setReusableComponents(draft.reusableComponents || []);
    const normalizedElements = currentScreen.elements.map((layer) => ({
      ...layer, horizontalConstraint: layer.horizontalConstraint || "left", verticalConstraint: layer.verticalConstraint || "top",
      minWidth: layer.minWidth ?? 0, maxWidth: layer.maxWidth ?? 0,
      visibleOn: layer.visibleOn || ["mobile", "tablet", "desktop"],
      referenceWidth: layer.referenceWidth || draft.viewport.width,
      referenceHeight: layer.referenceHeight || draft.viewport.height,
      componentKey: layer.componentKey || "", rotation: layer.rotation || 0,
    }));
    replaceResponsiveDesign(normalizedElements, currentScreen.target, { width: currentScreen.customArtboard ? currentScreen.customWidth : boardSize(currentScreen.target).width, height: currentScreen.customArtboard ? currentScreen.customHeight : boardSize(currentScreen.target).height }, currentScreen.responsiveDesign || draft.responsiveDesign);
    setResponsiveEditMode("shared"); setUndoStack([]); setRedoStack([]);
    setSelectedId(currentScreen.elements[0]?.id || ""); setActiveDraftId(draft.id || "");
    setSavedProject(draft);
    setLeftTab("toolkits"); setToolkitSearch(""); closeToolkit(); setShowExportPanel(false);
      setOnboarding(false);
    setIsExpanded(true); setShowInspector(false); setPrototypePreview(false);
    setNotice("Draft opened. Tap an element to continue designing.");
  }

  function commitDraftList(nextDrafts: SavedProject[]) {
    const sorted = [...nextDrafts].sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || "")).slice(0, 100);
    setDrafts(sorted);
    try { localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(sorted.map(packStudioProjectAssets))); }
    catch { setNotice("Project changes could not be saved in this browser. Export project JSON as a backup."); }
  }

  function renameDraft(id: string, name: string) {
    const normalized = name.trim().slice(0, 100);
    if (!normalized) { setNotice("Project name cannot be empty."); return; }
    const original = drafts.find((draft) => draft.id === id);
    if (!original) return;
    const renamed = { ...original, name: normalized, updatedAt: new Date().toISOString() };
    commitDraftList(drafts.map((draft) => draft.id === id ? renamed : draft));
    if (activeDraftId === id) { setProjectName(normalized); setSavedProject(renamed); }
  }

  function toggleDraftFavorite(id: string) {
    const original = drafts.find((draft) => draft.id === id);
    if (!original) return;
    const updated = { ...original, isFavorite: !original.isFavorite, updatedAt: new Date().toISOString() };
    commitDraftList(drafts.map((draft) => draft.id === id ? updated : draft));
    if (activeDraftId === id) setSavedProject(updated);
  }

  function deleteDraft(id: string) {
    const draft = drafts.find((item) => item.id === id);
    if (!draft) return;
    commitDraftList(drafts.filter((item) => item.id !== id));
    try {
      if (activeDraftId === id) {
        localStorage.removeItem(STORAGE_KEY);
        setActiveDraftId(""); setSavedProject(null);
      }
    } catch { setNotice("The project was removed from the list, but local storage cleanup failed."); }
    setNotice("Deleted project: " + (draft.name || "Untitled design") + ".");
  }

  function duplicateDraft(id: string) {
    const source = drafts.find((item) => item.id === id);
    if (!source) return;
    const sourceScreens = source.screens?.length ? source.screens : [{
      id: "screen-home", name: "Screen 1", target: source.target, background: source.background,
      customArtboard: true, customWidth: source.viewport.width, customHeight: source.viewport.height,
      elements: source.elements, updatedAt: source.updatedAt,
    }];
    const screenIds = new Map(sourceScreens.map(screen => [screen.id, newScreenId()]));
    const screenCopies = sourceScreens.map((screen) => {
      const size = screen.customArtboard ? { width: screen.customWidth, height: screen.customHeight } : boardSize(screen.target);
      const responsiveDesign = remapResponsiveScreenLinks(cloneResponsiveDesign(restoreResponsiveDesign(screen.responsiveDesign || source.responsiveDesign, screen.elements, screen.target, size), layerId), screenIds);
      return { ...screen, id: screenIds.get(screen.id)!, name: screen.name + " copy", responsiveDesign, elements: responsiveElements(responsiveDesign, screen.target, size), updatedAt: new Date().toISOString() };
    });
    const idNext = "draft-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
    const active = screenCopies.find(screen => screen.id === screenIds.get(source.activeScreenId || "")) || screenCopies[0];
    const clone: SavedProject = {
      ...source, id: idNext, name: (source.name || "Untitled design") + " copy",
      screens: screenCopies, activeScreenId: active.id, target: active.target, background: active.background,
      viewport: { width: active.customArtboard ? active.customWidth : boardSize(active.target).width,
        height: active.customArtboard ? active.customHeight : boardSize(active.target).height },
      elements: active.elements, responsiveDesign: active.responsiveDesign, isFavorite: false, updatedAt: new Date().toISOString(),
    };
    commitDraftList([clone, ...drafts]);
    setNotice("Duplicated project: " + clone.name + ".");
  }

  function activeScreenSnapshot(): DesignScreen {
    const current = screens.find((screen) => screen.id === activeScreenId);
    return { ...current, id: activeScreenId || newScreenId(), name: current?.name || ("Screen " + (screens.length || 1)), target, background, customArtboard, customWidth, customHeight, elements, responsiveDesign: responsiveRef.current, updatedAt: new Date().toISOString() };
  }

  function openScreen(screenId: string) {
    if (screenId === activeScreenId) return;
    const next = screens.find((screen) => screen.id === screenId);
    if (!next) return;
    const current = activeScreenSnapshot();
    checkpoint();
    setScreens((previous) => previous.map((screen) => screen.id === current.id ? current : screen));
    setActiveScreenId(next.id);
    setTarget(next.target); setBackground(next.background);
    setCustomArtboard(next.customArtboard); setCustomWidth(next.customWidth); setCustomHeight(next.customHeight);
    replaceResponsiveDesign(next.elements, next.target, { width: next.customArtboard ? next.customWidth : boardSize(next.target).width, height: next.customArtboard ? next.customHeight : boardSize(next.target).height }, next.responsiveDesign); setSelectedId(next.elements[0]?.id || "");
    setUndoStack([]); setRedoStack([]);
    setShowInspector(false); setNotice("Opened " + next.name + ".");
  }

  function startPrototypePreview() {
    const hasValidLink = elements.some((layer) => Boolean(layer.prototypeTargetScreenId) && screens.some((screen) => screen.id === layer.prototypeTargetScreenId));
    if (!hasValidLink) {
      setNotice("Assign a selected layer to another screen in Prototype Studio before previewing.");
      setShowToolsPanel(true);
      setActiveToolkitId("prototype");
      return;
    }
    const current = activeScreenSnapshot();
    setScreens((previous) => previous.map((screen) => screen.id === current.id ? current : screen));
    setPrototypeStartScreenId(activeScreenId);
    setPrototypeHistory([]);
    setPrototypePreview(true);
    setSelectedId("");
    setShowInspector(false); closeToolkit(); setShowExportPanel(false);

    setNotice("Prototype preview started. Tap an element with a screen destination to navigate.");
  }

  function navigatePrototype(screenId: string, recordHistory = true) {
    if (!screens.some((screen) => screen.id === screenId)) {
      setNotice("That prototype destination is no longer available.");
      return;
    }
    if (recordHistory) setPrototypeHistory((previous) => [...previous, activeScreenId]);
    openScreen(screenId);
    setSelectedId("");
  }

  function backPrototypePreview() {
    const previousScreen = prototypeHistory[prototypeHistory.length - 1];
    if (!previousScreen) return;
    setPrototypeHistory((previous) => previous.slice(0, -1));
    navigatePrototype(previousScreen, false);
  }

  function stopPrototypePreview() {
    const startScreen = prototypeStartScreenId;
    setPrototypePreview(false);
    setPrototypeHistory([]);
    if (startScreen !== activeScreenId && screens.some((screen) => screen.id === startScreen)) openScreen(startScreen);
    setSelectedId("");
    setNotice("Returned to design editing.");
  }

  function addScreen() {
    const current = activeScreenSnapshot();
    const id = newScreenId();
    const next: DesignScreen = { ...current, id, name: "Screen " + (screens.length + 1), elements: [], responsiveDesign: createResponsiveDesign<DesignLayer>([], target, board), updatedAt: new Date().toISOString() };
    setScreens((previous) => [...previous.map((screen) => screen.id === current.id ? current : screen), next]);
    setActiveScreenId(id); replaceResponsiveDesign([], target, board, next.responsiveDesign); setSelectedId("");
    setUndoStack([]); setRedoStack([]); setShowInspector(true);
    setNotice(next.name + " added. Add elements to design this screen.");
  }

  function duplicateScreen(screenId: string) {
    const source = screens.find((screen) => screen.id === screenId);
    if (!source) return;
    const sourceSize = source.customArtboard ? { width: source.customWidth, height: source.customHeight } : boardSize(source.target);
    const responsiveDesign = cloneResponsiveDesign(restoreResponsiveDesign(source.responsiveDesign, source.elements, source.target, sourceSize), layerId);
    const duplicate: DesignScreen = { ...source, id: newScreenId(), name: source.name + " copy", responsiveDesign, elements: responsiveElements(responsiveDesign, source.target, sourceSize), updatedAt: new Date().toISOString() };
    const current = activeScreenSnapshot();
    setScreens((previous) => [...previous.map((screen) => screen.id === current.id ? current : screen), duplicate]);
    setActiveScreenId(duplicate.id); setTarget(duplicate.target); setBackground(duplicate.background);
    setCustomArtboard(duplicate.customArtboard); setCustomWidth(duplicate.customWidth); setCustomHeight(duplicate.customHeight);
    replaceResponsiveDesign(duplicate.elements, duplicate.target, { width: duplicate.customArtboard ? duplicate.customWidth : boardSize(duplicate.target).width, height: duplicate.customArtboard ? duplicate.customHeight : boardSize(duplicate.target).height }, duplicate.responsiveDesign); setSelectedId(duplicate.elements[0]?.id || "");
    setUndoStack([]); setRedoStack([]);
    setShowInspector(true); setNotice(duplicate.name + " duplicated.");
  }

  function deleteScreen(screenId: string) {
    if (screens.length <= 1) { setNotice("A project must keep at least one screen."); return; }
    const current = activeScreenSnapshot();
    const source = screens.map((screen) => screen.id === current.id ? current : screen);
    const index = source.findIndex((screen) => screen.id === screenId);
    if (index < 0) return;
    const remaining = source.filter((screen) => screen.id !== screenId).map((screen) => ({
      ...screen,
      responsiveDesign: screen.responsiveDesign ? remapResponsiveScreenLinks(screen.responsiveDesign, new Map([[screenId, ""]])) : undefined,
      elements: screen.elements.map((layer) => layer.prototypeTargetScreenId === screenId ? { ...layer, prototypeTargetScreenId: "" } : layer),
    }));
    if (screenId === activeScreenId) {
      const next = remaining[Math.max(0, index - 1)];
      if (prototypeStartScreenId === screenId) setPrototypeStartScreenId(next.id);
      setScreens(remaining); setActiveScreenId(next.id);
      setTarget(next.target); setBackground(next.background); setCustomArtboard(next.customArtboard);
      setCustomWidth(next.customWidth); setCustomHeight(next.customHeight); replaceResponsiveDesign(next.elements, next.target, { width: next.customArtboard ? next.customWidth : boardSize(next.target).width, height: next.customArtboard ? next.customHeight : boardSize(next.target).height }, next.responsiveDesign); setSelectedId(next.elements[0]?.id || "");
      setUndoStack([]); setRedoStack([]);
    } else {
      setScreens(remaining);
      const updatedActive = remaining.find((screen) => screen.id === activeScreenId);
      if (updatedActive) replaceResponsiveDesign(updatedActive.elements, target, board, updatedActive.responsiveDesign);
      if (screenId === prototypeStartScreenId) setPrototypeStartScreenId(activeScreenId);
    }
    setPrototypeHistory((previous) => previous.filter((id) => id !== screenId));
    setNotice("Screen deleted. Any links to it were cleared.");
  }

  function reorderScreen(screenId: string, offset: number) {
    const current = activeScreenSnapshot();
    const source = screens.map((screen) => screen.id === current.id ? current : screen);
    const index = source.findIndex((screen) => screen.id === screenId);
    const destination = index + offset;
    if (index < 0 || destination < 0 || destination >= source.length) return;
    const next = [...source];
    [next[index], next[destination]] = [next[destination], next[index]];
    setScreens(next);
  }

  function renameScreen(screenId: string, name: string) {
    setScreens((previous) => previous.map((screen) => screen.id === screenId ? { ...screen, name: name.slice(0, 70), updatedAt: new Date().toISOString() } : screen));
  }

  function checkpoint() {
    const snapshot = historySnapshot();
    setUndoStack((previous) => [...previous.slice(-39), snapshot]);
    setRedoStack([]);
  }

  function historySnapshot(): DesignHistory {
    return { elements: elementsRef.current, responsiveDesign: responsiveRef.current, target, customArtboard, customWidth, customHeight, background };
  }

  function restoreHistory(snapshot: DesignHistory) {
    setTarget(snapshot.target); setCustomArtboard(snapshot.customArtboard);
    setCustomWidth(snapshot.customWidth); setCustomHeight(snapshot.customHeight); setBackground(snapshot.background);
    responsiveRef.current = snapshot.responsiveDesign;
    elementsRef.current = snapshot.elements;
    setElementsState(snapshot.elements); setResponsiveRevision(value => value + 1);
  }

  function undoLayout() {
    if (!undoStack.length) return;
    const previous = undoStack[undoStack.length - 1];
    const current = historySnapshot();
    setRedoStack((stack) => [...stack.slice(-39), current]);
    setUndoStack((stack) => stack.slice(0, -1));
    restoreHistory(previous);
    if (!previous.elements.some((item) => item.id === selectedId)) setSelectedId(previous.elements[0]?.id || "");
    setNotice("Undo complete.");
  }

  function redoLayout() {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    const current = historySnapshot();
    setUndoStack((stack) => [...stack.slice(-39), current]);
    setRedoStack((stack) => stack.slice(0, -1));
    restoreHistory(next);
    if (!next.elements.some((item) => item.id === selectedId)) setSelectedId(next.elements[0]?.id || "");
    setNotice("Redo complete.");
  }

  function moveLayer(id: string, offset: number) {
    const index = elements.findIndex((item) => item.id === id);
    const destination = index + offset;
    if (index < 0 || destination < 0 || destination >= elements.length) return;
    checkpoint();
    setElements((previous) => {
      const next = [...previous];
      [next[index], next[destination]] = [next[destination], next[index]];
      return next;
    });
  }

  function updateLayer(id: string, patch: Partial<DesignLayer>, recordHistory = true) {
    if (recordHistory) checkpoint();
    if (Object.hasOwn(patch, "radius") && !Object.hasOwn(patch, "cornerRadii")) patch = { ...patch, cornerRadii: undefined };
    setElements((previous) => previous.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  function selectLayer(id: string, multi = false) {
    setCanvasSelected(false);
    const next = multi || multiSelectMode ? (selectedIds.includes(id) ? selectedIds.filter(value => value !== id) : [...selectedIds, id]) : [id];
    setSelectedId(next.includes(id) ? id : next[next.length - 1] || "");
    setSelectedIds(next);
  }

  function mergeSelectedIcons() {
    const sources = elements.filter(item => selectedIds.includes(item.id));
    try {
      if (sources.some(layer => layer.locked)) throw new Error("Unlock selected layers before merging.");
      const merged = mergeStudioVectorLayers(sources);
      const layer: DesignLayer = { ...makeLayer("icon", merged.x, merged.y, board.width, board.height), ...merged, id: layerId(), name: "Merged icon", iconName: "Merged custom vectors", background: "transparent", borderWidth: 0, padding: 0, radius: 0, opacity: 1, rotation: 0, zIndex: Math.max(...sources.map(source => source.zIndex ?? 1)) };
      checkpoint();
      const lastIndex = Math.max(...elements.map((item, index) => merged.sourceIds.includes(item.id) ? index : -1));
      const next = elements.flatMap((item, index) => merged.sourceIds.includes(item.id) ? index === lastIndex ? [layer] : [] : [item]);
      setElements(next); setSelectedId(layer.id); setSelectedIds([layer.id]); setMultiSelectMode(false);
      setNotice("Merged " + sources.length + " vectors into one icon. Undo restores the separate layers.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Choose at least two icons or simple shapes to merge."); }
  }

  function copySelectedLayers() {
    const copied = selectedLayers.length ? selectedLayers : selected ? [selected] : [];
    if (!copied.length) { setNotice("Select one or more layers to copy."); return; }
    setClipboardLayers(copied.map((item) => ({ ...item })));
    setNotice(copied.length + " layer(s) copied within this project.");
  }

  function cutSelectedLayers() {
    const copied = selectedLayers.length ? selectedLayers : selected ? [selected] : [];
    if (!copied.length) { setNotice("Select one or more layers to cut."); return; }
    setClipboardLayers(copied.map((item) => ({ ...item })));
    checkpoint();
    setElements((previous) => previous.filter((item) => !copied.some((source) => source.id === item.id)));
    setSelectedId(""); setSelectedIds([]);
    setNotice(copied.length + " layer(s) cut. Paste to restore them on this screen.");
  }

  function pasteLayers() {
    if (!clipboardLayers.length) { setNotice("Your local layer clipboard is empty."); return; }
    const pasted = clipboardLayers.map((item) => ({
      ...item, id: layerId(), name: item.name + " copy",
      x: Math.min(Math.max(0, board.width - item.width), item.x + 16),
      y: Math.min(Math.max(0, board.height - item.height), item.y + 16),
      referenceWidth: board.width, referenceHeight: board.height,
    }));
    const ids = pasted.map((item) => item.id);
    checkpoint();
    setElements((previous) => [...previous, ...pasted]);
    setSelectedId(ids[ids.length - 1] || "");
    setSelectedIds(ids);
    setNotice(pasted.length + " layer(s) pasted.");
  }

  function groupSelectedLayers() {
    const ids = selectedLayers.map((item) => item.id);
    if (ids.length < 2) { setNotice("Select at least two layers (Shift+tap or Shift+click) before grouping."); return; }
    checkpoint();
    const groupId = "group-" + Date.now().toString(36);
    setElements((previous) => previous.map((item) => ids.includes(item.id) ? { ...item, groupId } : item));
    setNotice(ids.length + " layers grouped. Drag one grouped layer to move them together.");
  }

  function ungroupSelectedLayers() {
    const ids = selectedLayers.map((item) => item.id);
    if (!ids.length || !selectedLayers.some((item) => item.groupId)) { setNotice("Select one or more grouped layers first."); return; }
    checkpoint();
    setElements((previous) => previous.map((item) => ids.includes(item.id) ? { ...item, groupId: "" } : item));
    setNotice("Selected layers ungrouped.");
  }

  function alignSelectedLayers(edge: "left" | "center" | "right" | "top" | "middle" | "bottom") {
    if (selectedLayers.length < 2) { setNotice("Select at least two layers before aligning."); return; }
    const left = Math.min(...selectedLayers.map((item) => item.x));
    const top = Math.min(...selectedLayers.map((item) => item.y));
    const right = Math.max(...selectedLayers.map((item) => item.x + item.width));
    const bottom = Math.max(...selectedLayers.map((item) => item.y + item.height));
    checkpoint();
    const ids = selectedLayers.map((item) => item.id);
    setElements((previous) => previous.map((item) => {
      if (!ids.includes(item.id)) return item;
      const patch = edge === "left" ? { x: left } : edge === "center" ? { x: Math.round((left + right - item.width) / 2) } : edge === "right" ? { x: right - item.width } : edge === "top" ? { y: top } : edge === "middle" ? { y: Math.round((top + bottom - item.height) / 2) } : { y: bottom - item.height };
      return { ...item, ...patch };
    }));
    setNotice("Aligned " + ids.length + " selected layers.");
  }

  function distributeSelectedLayers(axis: "horizontal" | "vertical") {
    if (selectedLayers.length < 3) { setNotice("Select at least three layers before distributing."); return; }
    const ordered = [...selectedLayers].sort((a, b) => axis === "horizontal" ? a.x - b.x : a.y - b.y);
    const first = ordered[0], last = ordered[ordered.length - 1];
    const extent = axis === "horizontal" ? last.x + last.width - first.x : last.y + last.height - first.y;
    const total = ordered.reduce((sum, item) => sum + (axis === "horizontal" ? item.width : item.height), 0);
    const gap = (extent - total) / Math.max(1, ordered.length - 1);
    checkpoint();
    let cursor = axis === "horizontal" ? first.x : first.y;
    const positions = new Map<string, number>();
    ordered.forEach((item, index) => {
      positions.set(item.id, Math.round(cursor));
      cursor += (axis === "horizontal" ? item.width : item.height) + (index === ordered.length - 1 ? 0 : gap);
    });
    setElements((previous) => previous.map((item) => {
      const position = positions.get(item.id);
      if (position === undefined) return item;
      return axis === "horizontal" ? { ...item, x: position } : { ...item, y: position };
    }));
    setNotice("Distributed " + ordered.length + " layers " + axis + "ly.");
  }

  function openToolkit(id: string) {
    const toolkit = STUDIO_TOOLKITS.find((item) => item.id === id);
    if (!toolkit) return;
    toolkitContentRef.current?.scrollTo({ top: 0 });
    setActiveToolkitId(id);
    setToolkitPage(true);
    setToolkitSearch("");
    setLeftTab(toolkit.tab);
    if (["media", "illustrations", "assets", "inspiration"].includes(id)) setNotice("Use the import actions to bring a supported image or SVG into the project.");
    if (id === "device" || id === "platform") setNotice("Choose Mobile, Tablet or Desktop using the viewport selector above the mockup.");
  }

  function runDesignAudit() {
    const findings: string[] = [];
    if (!elements.length) findings.push("No layers have been added yet.");
    for (const item of elements) {
      if (!item.name.trim()) findings.push("Unnamed layer: " + item.id);
      if (item.x < 0 || item.y < 0 || item.x + item.width > board.width || item.y + item.height > board.height) findings.push(item.name + ": extends beyond the current artboard.");
      if (item.width < 44 || item.height < 44) findings.push(item.name + ": may be smaller than a comfortable touch target.");
      if (item.kind === "icon" && !item.iconSvg.trim()) findings.push(item.name + ": icon SVG content is missing.");
      if (item.kind === "image" && !item.imageDataUrl.trim()) findings.push(item.name + ": image source is missing.");
      if (["text","button","input","search","textarea"].includes(item.kind) && item.fontSize < 14) findings.push(item.name + ": text is below 14 px; verify readability and scaling.");
      if (item.borderWidth > 0 && (!item.borderColor || item.borderColor === "transparent")) findings.push(item.name + ": border width is set but the border color is transparent.");
    }
    for (let i = 0; i < elements.length; i++) for (let j = i + 1; j < elements.length; j++) {
      const a = elements[i], b = elements[j];
      const overlapWidth = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const overlapHeight = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      if (overlapWidth > 0 && overlapHeight > 0) findings.push(a.name + " overlaps " + b.name + " by " + Math.round(overlapWidth) + "×" + Math.round(overlapHeight) + " px.");
    }
    findings.push(...auditUxUiStudioTextContrast(elements, background));
    setQaReport(findings);
    setShowQaReport(true);
    telemetry?.finish("success");
    setNotice("Design QA completed: " + findings.length + " potential finding(s). Solid-color text contrast is included; gradients, images and complex rendered overlaps still need manual review. This is advisory, not conformance certification.");
  }

  function addSample(kind: LayerKind, name: string, copy: string) {
    const layer = { ...makeLayer(kind, Math.max(8, Math.round(board.width * 0.08)), Math.max(24, Math.round(board.height * 0.16) + elements.length * 74), board.width, board.height), name, text: copy, width: Math.min(kind === "text" ? board.width - 24 : 240, board.width - 24) };
    checkpoint();
    setElements((previous) => [...previous, layer]);
    selectLayer(layer.id); closeToolkit();
    setInspectorTab("design");
    setNotice(name + " added to the artboard.");
  }
  function addLayer(kind: LayerKind) {
    const x = Math.max(8, Math.round((board.width - Math.min(kind === "text" ? 250 : 180, board.width - 24)) / 2));
    const layer = makeLayer(kind, x, Math.max(24, Math.round(board.height * 0.28)), board.width, board.height);
    checkpoint();
    setElements((previous) => [...previous, layer]);
    selectLayer(layer.id); closeToolkit();
    setInspectorTab("design");
    setNotice(layer.name + " added to the artboard.");
  }

  function addShapePreset(preset: typeof STUDIO_SHAPE_PRESETS[number]) {
    const layer = { ...makeLayer(preset.kind as LayerKind, 24, Math.max(24, Math.round(board.height * 0.24)), board.width, board.height), ...preset.patch };
    layer.name = preset.label;
    if (["search", "input", "textarea", "navbar", "tabbar", "tabs", "menu", "modal", "list", "table"].includes(layer.kind)) {
      layer.width = Math.max(48, board.width - 48); layer.horizontalConstraint = "stretch";
    }
    layer.x = Math.max(0, Math.round((board.width - layer.width) / 2));
    checkpoint(); setElements(previous => [...previous, layer]); selectLayer(layer.id); closeToolkit();
    setEditTool("shape"); setNotice(preset.label + " added. Style its corners, fill and border below.");
  }

  function applyPreset(presetId: string) {
    const preset = PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    const created = createPreset(preset.target, preset.id);
    checkpoint();
    const size = boardSize(preset.target);
    setCustomArtboard(false); setCustomWidth(size.width); setCustomHeight(size.height);
    setTarget(preset.target);
    setProjectName(created.name);
    setBackground(created.background);
    replaceResponsiveDesign(created.elements, preset.target, size);
    setSelectedId(created.elements[0]?.id || "");
    setZoom(100);
    setNotice(preset.label + " loaded. Your previous canvas was replaced.");
  }

  function changeTarget(next: DeviceTarget) {
    setPreferredTarget(next);
    if (next === target) return;
    const nextBoard = boardSize(next);
    elementsRef.current = responsiveElements(responsiveRef.current, next, nextBoard);
    setElementsState(elementsRef.current); setResponsiveRevision(value => value + 1);
    setCustomArtboard(false); setCustomWidth(nextBoard.width); setCustomHeight(nextBoard.height);
    setTarget(next);
    setZoom(100);
    setNotice(hasResponsiveOverrides(responsiveRef.current, next) ? "Showing " + next + " with its saved device fixes." : "Showing the shared design on " + next + ".");
  }

  function resetDeviceOverrides() {
    checkpoint();
    responsiveRef.current = resetResponsiveDevice(responsiveRef.current, target);
    elementsRef.current = responsiveElements(responsiveRef.current, target, board);
    setElementsState(elementsRef.current); setResponsiveRevision(value => value + 1);
    setNotice("This device now follows the shared design. Undo restores its fixes.");
  }

  function movePointer(event: ReactPointerEvent<SVGSVGElement>) {
    const resizing = resizeRef.current;
    if (resizing && artboardRef.current) {
      const rect = artboardRef.current.getBoundingClientRect();
      const dx = (event.clientX - resizing.pointerX) * board.width / Math.max(1, rect.width);
      const dy = (event.clientY - resizing.pointerY) * board.height / Math.max(1, rect.height);
      const angle = resizing.rotation * Math.PI / 180;
      const width = Math.max(12, Math.min(board.width - resizing.x, Math.round(resizing.width + dx * Math.cos(angle) + dy * Math.sin(angle))));
      const height = Math.max(12, Math.min(board.height - resizing.y, Math.round(resizing.height - dx * Math.sin(angle) + dy * Math.cos(angle))));
      const fontSize = resizing.fontSize === undefined ? undefined : Math.max(1, Math.round(resizing.fontSize * Math.min(width / resizing.width, height / resizing.height)));
      updateLayer(resizing.id, { width, height, ...(fontSize === undefined ? {} : { fontSize }) }, false);
      return;
    }
    const drag = dragRef.current;
    if (!drag || !artboardRef.current) return;
    const rect = artboardRef.current.getBoundingClientRect();
    const px = (event.clientX - rect.left) * board.width / Math.max(1, rect.width);
    const py = (event.clientY - rect.top) * board.height / Math.max(1, rect.height);
    const dx = px - drag.pointerX;
    const dy = py - drag.pointerY;
    const step = event.shiftKey ? 1 : 4;
    const nextX = Math.max(0, Math.min(board.width - 1, Math.round((drag.startX + dx) / step) * step));
    const nextY = Math.max(0, Math.min(board.height - 1, Math.round((drag.startY + dy) / step) * step));
    const starts = drag.groupStarts?.length ? drag.groupStarts : [{ id: drag.id, x: drag.startX, y: drag.startY }];
    setElements((previous) => previous.map((item) => {
      const origin = starts.find((start) => start.id === item.id);
      return origin ? { ...item, x: Math.max(0, Math.min(board.width - item.width, origin.x + nextX - drag.startX)), y: Math.max(0, Math.min(board.height - item.height, origin.y + nextY - drag.startY)) } : item;
    }));
  }

  function onArtboardPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    const node = (event.target as Element).closest("[data-layer-id]");
    const id = node?.getAttribute("data-layer-id");
    if (prototypePreview) {
      event.preventDefault();
      dragRef.current = null;
      if (!id) return;
      const destination = elements.find((item) => item.id === id)?.prototypeTargetScreenId || "";
      if (destination && destination !== activeScreenId && screens.some((screen) => screen.id === destination)) navigatePrototype(destination);
      else setNotice("This element has no valid screen destination. Exit preview to assign one in Prototype Studio.");
      return;
    }
    if (editTool === "chroma" && keyPicking && selected?.kind === "image") {
      event.preventDefault(); dragRef.current = null;
      if (id !== selected.id || !(node instanceof SVGGraphicsElement)) { setNotice("Tap a color inside the selected image, or use the magnified color picker below."); return; }
      const matrix = node.getScreenCTM();
      if (matrix) {
        const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
        void sampleChromaColor(selected, point.x, point.y);
      }
      return;
    }
    if (!id) { selectCanvas(); return; }
    const found = elements.find((item) => item.id === id);
    if (!found) return;
    selectLayer(id, event.shiftKey);
    if (found.locked || found.hidden || found.display === "none") { dragRef.current = null; return; }
    if (multiSelectMode || event.shiftKey) { dragRef.current = null; return; }
    checkpoint();
    const rect = event.currentTarget.getBoundingClientRect();
    const groupStarts = found.groupId ? elements.filter((item) => item.groupId === found.groupId).map((item) => ({ id: item.id, x: item.x, y: item.y })) : [{ id: found.id, x: found.x, y: found.y }];
    dragRef.current = {
      id, pointerX: (event.clientX - rect.left) * board.width / Math.max(1, rect.width),
      pointerY: (event.clientY - rect.top) * board.height / Math.max(1, rect.height),
      startX: found.x, startY: found.y, groupStarts,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  async function sampleChromaColor(layer: DesignLayer, x: number, y: number) {
    const request = ++keySampleRequest.current;
    try {
      const image = new Image(); image.src = layer.imageOriginalDataUrl || layer.imageDataUrl; await image.decode();
      if (request !== keySampleRequest.current) return;
      const pixel = studioImagePixel({ x, y }, layer, { width: image.naturalWidth, height: image.naturalHeight });
      const canvas = document.createElement("canvas"); canvas.width = 1; canvas.height = 1;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("Color sampling is unavailable.");
      context.drawImage(image, pixel.x, pixel.y, 1, 1, 0, 0, 1, 1);
      const color = context.getImageData(0, 0, 1, 1).data;
      if (color[3] === 0) throw new Error("This pixel is transparent. Choose a visible color.");
      setKeyColor("#" + Array.from(color.slice(0, 3), value => value.toString(16).padStart(2, "0")).join(""));
      setKeyPicking(false); setNotice("Color sampled. Choose Apply chroma key to remove it.");
    } catch (error) { if (request === keySampleRequest.current) setNotice(error instanceof Error ? error.message : "Could not sample this pixel."); }
  }

  function selectCanvas() {
    if (prototypePreview) return;
    setSelectedId(""); setSelectedIds([]); setCanvasSelected(true); setInlineToolkit(false); setEditTool("canvas"); dragRef.current = null;

  }

  function toggleExpandedPreview() {
    if (isExpanded) {
      setIsExpanded(false);
      if (document.fullscreenElement && document.exitFullscreen) void document.exitFullscreen().catch(() => undefined);
      return;
    }
    setIsExpanded(true);
    const root = studioRootRef.current;
    if (root?.requestFullscreen) void root.requestFullscreen().catch(() => undefined);
  }

  function returnToProjects() {
    setHomeScrolled(false);
    setOnboarding(true);
    setIsExpanded(false);
    closeToolkit();
    setShowExportPanel(false);
    setShowInspector(false);


    setPrototypePreview(false);
    if (document.fullscreenElement && document.exitFullscreen) void document.exitFullscreen().catch(() => undefined);
  }

  useEffect(() => {
    const syncFullscreen = () => { if (!document.fullscreenElement) setIsExpanded(false); };
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  function normalizeImportedLayers(raw: unknown, referenceWidth = board.width, referenceHeight = board.height, preserveIds = false, preserveGeometry = false): DesignLayer[] {
    if (!Array.isArray(raw)) throw new Error("The file does not contain an element list.");
    if (raw.length > 512) throw new Error("Import up to 512 layers per screen. Split larger designs into separate screens first.");
    const validKinds = new Set<string>([...COMPONENTS.map((item) => item.kind), "ellipse", "spacer", "toggle", "dropdown", "search", "textarea", "table", "chart", "modal", "breadcrumb", "tooltip", "list", "video", "logo", "tabs", "menu", "progress", "slider", "radio", "switch", "triangle", "diamond", "hexagon", "star", "line", "pill"]);
    return raw.flatMap((value) => {
      if (!value || typeof value !== "object") return [];
      const rawLayer = value as Partial<DesignLayer>;
      const kind = typeof rawLayer.kind === "string" && validKinds.has(rawLayer.kind) ? rawLayer.kind as LayerKind : "rect";
      const x = Number.isFinite(rawLayer.x) ? Number(rawLayer.x) : 24;
      const y = Number.isFinite(rawLayer.y) ? Number(rawLayer.y) : 24;
      const defaults = makeLayer(kind, Math.max(0, x), Math.max(0, y), referenceWidth, referenceHeight);
      let safeIcon = { body: "", viewBox: "0 0 24 24" };
      if (kind === "icon" && typeof rawLayer.iconSvg === "string" && rawLayer.iconSvg) {
        try { safeIcon = sanitizeIconMarkup('<svg viewBox="' + String(rawLayer.iconViewBox || "0 0 24 24").replace(/["<>]/g, "") + '">' + rawLayer.iconSvg + "</svg>"); } catch { /* Ignore unsafe imported SVG markup. */ }
      }
      return [{ ...defaults, ...rawLayer, id: preserveIds && typeof rawLayer.id === "string" && /^[a-zA-Z0-9_-]{1,120}$/.test(rawLayer.id) ? rawLayer.id : layerId(), kind,
        name: typeof rawLayer.name === "string" ? rawLayer.name : defaults.name,
        x: preserveGeometry ? x : Math.max(0, Math.min(referenceWidth - 1, x)), y: preserveGeometry ? y : Math.max(0, Math.min(referenceHeight - 1, y)),
        width: Math.max(1, Math.min(preserveGeometry ? Infinity : referenceWidth, Number.isFinite(rawLayer.width) ? Number(rawLayer.width) : defaults.width)),
        height: Math.max(1, Math.min(preserveGeometry ? Infinity : referenceHeight, Number.isFinite(rawLayer.height) ? Number(rawLayer.height) : defaults.height)),
        text: typeof rawLayer.text === "string" ? rawLayer.text : defaults.text,
        iconSvg: safeIcon.body, iconViewBox: safeIcon.viewBox,
        rotation: Number.isFinite(rawLayer.rotation) ? Number(rawLayer.rotation) : 0 } as DesignLayer];
    });
  }

  function importedResponsiveDesign(raw: unknown, fallback: DesignLayer[], nextTarget: DeviceTarget, size: { width: number; height: number }) {
    const model = restoreResponsiveDesign(raw, fallback, nextTarget, size);
    model.baseElements = normalizeImportedLayers(model.baseElements, model.baseViewport.width, model.baseViewport.height, true, true);
    for (const device of ["mobile", "tablet", "desktop"] as DeviceTarget[]) {
      const local = model.overrides[device];
      if (!local) continue;
      const dimensions = local.viewport || boardSize(device);
      local.added = normalizeImportedLayers(local.added, dimensions.width, dimensions.height, true, true);
      for (const patch of Object.values(local.patches)) if (typeof patch.values.iconSvg === "string") {
        patch.values.iconSvg = sanitizeIconMarkup("<svg>" + patch.values.iconSvg + "</svg>").body;
      }
    }
    return model;
  }

  function applyScreenshotReconstruction(result: StudioScreenshotImportResult) {
    const nextTarget: DeviceTarget = result.matchMockup ? target : result.width <= 600 ? "mobile" : result.width <= 1024 ? "tablet" : "desktop";
    const size = { width: result.width, height: result.height };
    const layers = normalizeImportedLayers(result.elements, size.width, size.height, false, true);
    if (result.includeReference) layers.unshift({ ...makeLayer("image", 0, 0, size.width, size.height), name: "Original screenshot · reference", ...(result.referenceFrame || { x: 0, y: 0, ...size }), imageDataUrl: result.referenceDataUrl, padding: 0, radius: 0, hidden: true, locked: true });
    const current = activeScreenSnapshot();
    const id = newScreenId();
    const responsiveDesign = createResponsiveDesign(layers, nextTarget, size);
    const screen: DesignScreen = { id, name: "Screenshot · " + (screenshotFile?.name.replace(/\.[^.]+$/, "") || "reconstructed"), target: nextTarget, background: result.background, customArtboard: true, customWidth: size.width, customHeight: size.height, elements: layers, responsiveDesign, reconstruction: { sourceName: screenshotFile?.name || "Screenshot", stats: result.stats, warnings: result.warnings }, updatedAt: new Date().toISOString() };
    setScreens(previous => [...previous.map(item => item.id === current.id ? current : item), screen]);
    setActiveScreenId(id); setTarget(nextTarget); setBackground(result.background); setCustomArtboard(true); setCustomWidth(size.width); setCustomHeight(size.height);
    replaceResponsiveDesign(layers, nextTarget, size, responsiveDesign); setResponsiveEditMode("shared");
    setZoom(100); setSelectedId(layers.find(layer => !layer.hidden)?.id || ""); setUndoStack([]); setRedoStack([]); setScreenshotFile(null); closeToolkit();
    setNotice("Reconstructed " + result.stats.textLines + " text lines, " + result.stats.shapes + " shapes and " + result.stats.imageRegions + " artwork regions in a new editable screen. Review wording, fonts and geometry.");
  }

  function importElementsFile(file: File) {
    if (file.size > 8 * 1024 * 1024) { setNotice("Import files must be 8 MB or smaller."); return; }
    if (file.name.toLowerCase().endsWith(".svg")) { importIconFile(file); return; }
    if (file.type.startsWith("image/")) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== "string") return;
        const layer = { ...makeLayer("image", Math.round(board.width / 2 - 125), Math.round(board.height * 0.28), board.width, board.height), name: file.name.split(".").slice(0, -1).join(".") || "Image", text: file.name, imageDataUrl: reader.result };
        checkpoint(); setElements((previous) => [...previous, layer]); setSelectedId(layer.id); setNotice("Image added to your mockup.");
      };
      reader.onerror = () => setNotice("Could not read that image.");
      reader.readAsDataURL(file); return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as unknown;
        const rawLayers = Array.isArray(parsed) ? parsed : (parsed && typeof parsed === "object" ? (parsed as { elements?: unknown }).elements : null);
        const imported = normalizeImportedLayers(rawLayers);
        if (!imported.length) throw new Error("No usable elements were found in that file.");
        checkpoint(); setElements((previous) => [...previous, ...imported]); setSelectedId(imported[imported.length - 1].id); setNotice(imported.length + " element(s) imported.");
      } catch (error) { setNotice(error instanceof Error ? error.message : "Could not import those elements."); }
    };
    reader.onerror = () => setNotice("Could not read that file.");
    reader.readAsText(file);
  }

  function importPresetFile(file: File) {
    if (file.size > 16 * 1024 * 1024) { setNotice("Project files must be 16 MB or smaller."); return; }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = unpackStudioProjectAssets(JSON.parse(String(reader.result))) as Partial<SavedProject>;
        if (!Array.isArray(parsed.elements)) throw new Error("Choose an enV UX/UI Studio project or preset JSON file.");
        const nextTarget: DeviceTarget = parsed.target === "tablet" || parsed.target === "desktop" ? parsed.target : "mobile";
        const width = Number.isFinite(parsed.viewport?.width) ? Number(parsed.viewport?.width) : boardSize(nextTarget).width;
        const height = Number.isFinite(parsed.viewport?.height) ? Number(parsed.viewport?.height) : boardSize(nextTarget).height;
        const imported = normalizeImportedLayers(parsed.elements, width, height, Boolean(parsed.responsiveDesign), Boolean(parsed.responsiveDesign));
        checkpoint(); setTarget(nextTarget); setCustomArtboard(Boolean(parsed.viewport)); setCustomWidth(width); setCustomHeight(height);
        setProjectName(typeof parsed.name === "string" ? parsed.name : file.name.split(".").slice(0, -1).join("."));
        setProjectBrief(typeof parsed.description === "string" ? parsed.description : "");
        setBackground(typeof parsed.background === "string" ? parsed.background : "#FFFFFF");
        setTokens(parsed.tokens || DEFAULT_TOKENS); setReusableComponents(parsed.reusableComponents || []);
        const model = importedResponsiveDesign(parsed.responsiveDesign, imported, nextTarget, { width, height });
        const importedScreens: DesignScreen[] = Array.isArray(parsed.screens) ? parsed.screens.filter(screen => screen && Array.isArray(screen.elements)).map(screen => {
          const device = ["mobile", "tablet", "desktop"].includes(screen.target) ? screen.target : nextTarget;
          const size = screen.customArtboard ? { width: Math.max(160, Math.min(4096, screen.customWidth || boardSize(device).width)), height: Math.max(240, Math.min(4096, screen.customHeight || boardSize(device).height)) } : boardSize(device);
          const layers = normalizeImportedLayers(screen.elements, size.width, size.height, true, Boolean(screen.reconstruction));
          const responsiveDesign = importedResponsiveDesign(screen.responsiveDesign, layers, device, size);
          return { ...screen, target: device, elements: responsiveElements(responsiveDesign, device, size), responsiveDesign, customWidth: size.width, customHeight: size.height, updatedAt: new Date().toISOString() };
        }) : [];
        const active = importedScreens.find(screen => screen.id === parsed.activeScreenId);
        const id = active?.id || newScreenId();
        setScreens(importedScreens.length && active ? importedScreens : [{ id, name: "Screen 1", target: nextTarget, background: parsed.background || "#FFFFFF", customArtboard: Boolean(parsed.viewport), customWidth: width, customHeight: height, elements: imported, responsiveDesign: model, updatedAt: new Date().toISOString() }]);
        setActiveScreenId(id); replaceResponsiveDesign(imported, nextTarget, { width, height }, active?.responsiveDesign || model);
        setSelectedId(imported[0]?.id || ""); setResponsiveEditMode("shared"); closeToolkit(); setActiveDraftId(""); setOnboarding(false); setUndoStack([]); setRedoStack([]);
        setNotice("Preset imported. You can now customise every element.");
      } catch (error) { setNotice(error instanceof Error ? error.message : "Could not import that preset."); }
    };
    reader.onerror = () => setNotice("Could not read that preset file.");
    reader.readAsText(file);
  }

  function importIconFile(file: File) {
    if (file.size > 1024 * 1024) { setNotice("SVG icons must be 1 MB or smaller."); return; }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = sanitizeIconMarkup(String(reader.result));
        const name = file.name.toLowerCase().endsWith(".svg") ? file.name.slice(0, -4) : file.name;
        const details = { iconName: "custom:" + name, iconSvg: parsed.body, iconViewBox: parsed.viewBox, iconLicense: "User supplied", iconAuthor: "Imported by user", name };
        if (selected?.kind === "icon") updateLayer(selected.id, details);
        else { const icon = { ...makeLayer("icon", Math.round(board.width / 2 - 20), Math.round(board.height / 3), board.width, board.height), ...details }; checkpoint(); setElements((previous) => [...previous, icon]); setSelectedId(icon.id); }
        closeToolkit(); setNotice("SVG icon imported.");
      } catch (error) { setNotice(error instanceof Error ? error.message : "That SVG could not be imported."); }
    };
    reader.onerror = () => setNotice("Could not read that SVG.");
    reader.readAsText(file);
  }

  async function chooseIcon(iconName: string, addNew = false) {
    const split = iconName.split(":");
    if (split.length !== 2) return;
    setIconLoading(true);
    try {
      const parsed = await getStudioIcon(iconName);
      const collection = iconCollections[split[0]];
      const metadata = {
        iconName, iconSvg: parsed.body, iconViewBox: parsed.viewBox,
        iconLicense: collection?.license?.title || "See the source icon set for its current license",
        iconAuthor: collection?.author?.name || "Iconify collection",
      };
      if (selected?.kind === "icon" && !addNew) {
        updateLayer(selected.id, metadata);
        setNotice("Updated icon: " + iconName);
      } else {
        const icon = { ...makeLayer("icon", Math.round(board.width / 2 - 20), Math.round(board.height / 3), board.width, board.height), ...metadata, name: iconName };
        checkpoint();
        setElements((previous) => [...previous, icon]);
        setSelectedId(icon.id);
        setInspectorTab("design");
        setNotice("Added " + iconName + " with source details recorded.");
      }
      setIconError(""); closeToolkit();
    } catch (error) {
      setIconError(error instanceof Error ? error.message : "Could not load this icon.");
    } finally { setIconLoading(false); }
  }

  async function chooseFont(font: FontLibraryItem) {
    try {
      await (font.provider === "system" ? loadSystemStudioFont(font.family) : loadStudioFont(font.family));
      let fontDataUrl = "";
      if (BUNDLED_STUDIO_FONTS[font.family]) {
        const response = await fetch(BUNDLED_STUDIO_FONTS[font.family]);
        if (!response.ok) throw new Error("This font is unavailable. Please try another one.");
        const bytes = new Uint8Array(await response.arrayBuffer());
        let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
        fontDataUrl = "data:font/ttf;base64," + btoa(binary);
      }
      if (selected && selectedHasText) updateLayer(selected.id, { fontFamily: font.family, fontDataUrl });
      else {
        checkpoint();
        const layer = { ...makeLayer("text", 24, 120, board.width, board.height), fontFamily: font.family, fontDataUrl };
        setElements((previous) => [...previous, layer]); selectLayer(layer.id);
      }
      closeToolkit();
      setNotice(font.family + " is ready. Drag your text to place it.");
    } catch {
      setNotice("Connect to preview this font, or choose one marked Ready offline.");
    }
  }

  async function downloadAndEmbedFont(font: FontLibraryItem) {
    if (!selected || font.provider !== "google") return;
    const fontId = font.id || font.family.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    setFontDownloadId(fontId);
    setNotice("Downloading " + font.family + " for this project…");
    try {
      let assetUrl = BUNDLED_STUDIO_FONTS[font.family];
      if (!assetUrl) {
      const metaResponse = await fetch("https://api.fontsource.org/v1/fonts/" + encodeURIComponent(fontId));
      if (!metaResponse.ok) throw new Error("Font metadata could not be retrieved for " + font.family + ".");
      const metadata = await metaResponse.json() as { variants?: unknown };
      const candidates: Array<{url:string; score:number}> = [];
      const visit = (value: unknown, path: string[]) => {
        if (!value || typeof value !== "object") return;
        const object = value as Record<string, unknown>;
        const url = object.url;
        if (url && typeof url === "object") {
          const ttf = (url as Record<string, unknown>).ttf;
          if (typeof ttf === "string" && /^https:\/\//i.test(ttf)) {
            const context = path.join("/").toLowerCase();
            candidates.push({ url: ttf, score: (context.includes("latin") ? 8 : 0) + (context.includes("400") ? 4 : 0) + (context.includes("normal") ? 2 : 0) });
          }
        }
        for (const [key, child] of Object.entries(object)) visit(child, [...path, key]);
      };
      visit(metadata.variants, []);
      assetUrl = candidates.sort((a,b)=>b.score-a.score)[0]?.url;
      }
      if (!assetUrl) throw new Error("No TTF asset was listed for " + font.family + ".");
      const response = await fetch(assetUrl);
      if (!response.ok) throw new Error("The font file download failed.");
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length === 0 || bytes.length > 4 * 1024 * 1024) throw new Error("Font files must be between 1 byte and 4 MB.");
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
      updateLayer(selected.id, { fontFamily: font.family, fontDataUrl: "data:font/ttf;base64," + btoa(binary) });
      setNotice(font.family + " downloaded and embedded in this layer. Check the font licence before distributing the design.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Font download failed. You can import a licensed local font.");
    } finally { setFontDownloadId(""); }
  }

  function exportProject() {
    const content = JSON.stringify({ ...project, aiPrompt }, null, 2);
    downloadText((projectName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "env-design") + ".json", content, "application/json;charset=utf-8");
    setNotice("Project JSON downloaded with the full design specification and AI prompt.");
  }

  async function exportPdf(allDevices = false) {
    if (!artboardRef.current) return;
    setExporting(true);
    setNotice("");
    const originalView = { target, customArtboard, customWidth, customHeight, elements: elementsRef.current };
    try {
      await document.fonts.ready;
      const previews: Array<{ target: DeviceTarget; viewport: { width: number; height: number }; elements: DesignLayer[]; svg: SVGSVGElement }> = [];
      if (allDevices) {
        for (const device of ["mobile", "tablet", "desktop"] as DeviceTarget[]) {
          const size = boardSize(device);
          const deviceElements = responsiveElements(responsiveRef.current, device, size);
          setTarget(device); setCustomArtboard(false); setCustomWidth(size.width); setCustomHeight(size.height);
          elementsRef.current = deviceElements; setElementsState(deviceElements);
          await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
          await document.fonts.ready;
          if (!artboardRef.current) throw new Error("The device preview could not be rendered.");
          previews.push({ target: device, viewport: size, elements: deviceElements, svg: artboardRef.current.cloneNode(true) as SVGSVGElement });
        }
      }
      const bytes = await buildPdf(project, previews[0]?.svg || artboardRef.current, aiPrompt, project.target, previews.length ? previews : undefined);
      const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = (projectName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "env-design") + (allDevices ? "-all-devices-handoff.pdf" : "-design-spec.pdf");
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("PDF exported: " + (allDevices ? "mobile, tablet and desktop artboards" : "rendered artboard") + ", AI implementation prompt and complete JSON specification.");
      telemetry?.finish("success");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "PDF export failed. Download the JSON spec as a backup.");
      telemetry?.finish("failure", "UXUI_PDF_EXPORT_FAILED");
    } finally {
      if (allDevices) {
        setTarget(originalView.target); setCustomArtboard(originalView.customArtboard); setCustomWidth(originalView.customWidth); setCustomHeight(originalView.customHeight);
        elementsRef.current = originalView.elements; setElementsState(originalView.elements);
      }
      setExporting(false);
    }
  }

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(aiPrompt);
      setNotice("Full AI implementation prompt copied.");
    } catch {
      setNotice("Clipboard permission was blocked. Export the project JSON to get the full prompt.");
    }
  }

  function duplicateSelected() {
    if (!selected) return;
    const duplicate = { ...selected, id: layerId(), name: selected.name + " copy", x: Math.min(board.width - selected.width, selected.x + 16), y: Math.min(board.height - selected.height, selected.y + 16) };
    checkpoint();
    setElements((previous) => [...previous, duplicate]);
    setSelectedId(duplicate.id);
  }

  function deleteSelected() {
    if (!selected) return;
    checkpoint();
    setElements((previous) => previous.filter((item) => item.id !== selected.id));
    finishSelection();
    setNotice("Item deleted. Use Undo to bring it back.");
  }

  function finishSelection() {
    setSelectedId(""); setSelectedIds([]); setCanvasSelected(false);
    dragRef.current = null;
    closeToolkit();
    setNotice("Finished editing. Tap + for another item, or tap an item to edit it.");
  }

  async function sendArtboardToGameStudio() {
    if (!artboardRef.current) return;
    try {
      const clean = artboardRef.current.cloneNode(true) as SVGSVGElement;
      clean.querySelectorAll("[data-editor-only]").forEach(node => node.remove());
      clean.querySelectorAll("[tabindex]").forEach(node => node.removeAttribute("tabindex"));
      const blob = new Blob([new XMLSerializer().serializeToString(clean)], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const image = new Image();
      try {
        await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error("The Artboard could not be rendered.")); image.src = url; });
        const canvas = document.createElement("canvas"); canvas.width = board.width; canvas.height = board.height;
        const context = canvas.getContext("2d"); if (!context) throw new Error("The browser could not create an image canvas.");
        context.drawImage(image, 0, 0, board.width, board.height);
        const dataUrl = canvas.toDataURL("image/png");
        if (dataUrl.length > 20 * 1024 * 1024) throw new Error("This Artboard image is too large to send to the 3D Studio.");
        const projectId = activeDraftId || "draft-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
        const screenId = activeScreenId || "screen-home";
        // Persist the source before navigating away, including a newly created blank design.
        const saved = { ...project, id: projectId, description: projectBrief, category: savedProject?.category || "Uncategorized", isFavorite: savedProject?.isFavorite || false } as SavedProject;
        const raw = localStorage.getItem(DRAFTS_STORAGE_KEY);
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        const existing = Array.isArray(parsed) ? parsed.filter((item): item is SavedProject => Boolean(item && typeof item === "object" && (item as SavedProject).schemaVersion === 2)).map(unpackStudioProjectAssets) : [];
        const nextDrafts = [saved, ...existing.filter(item => item.id !== projectId)].sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || "")).slice(0, 50);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(packStudioProjectAssets(saved)));
        localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(nextDrafts.map(packStudioProjectAssets)));
        await saveArtboard({ id: `artboard-${projectId}-${screenId}`, name: `${projectName} · ${screens.find(screen => screen.id === activeScreenId)?.name || "Artboard"}`.slice(0, 160), kind: "artboard", dataUrl, width: board.width, height: board.height, source: { projectId, screenId, updatedAt: new Date().toISOString() } });
        window.location.assign("/3d-game-studio");
      } finally { URL.revokeObjectURL(url); }
    } catch (error) { setNotice(error instanceof Error ? error.message : "The Artboard could not be sent to the 3D Studio."); }
  }

  const visibleDrafts = drafts.filter((draft) =>
    ((draft.name + " " + (draft.description || "") + " " + (draft.category || "")).toLowerCase().includes(draftSearch.trim().toLowerCase()))
    && (!draftFavoritesOnly || draft.isFavorite)
  );

  if (onboarding) {
    return (
      <section
        ref={homeRootRef}
        style={{ "--uxui-home-height": availableHomeHeight > 0 ? `${availableHomeHeight}px` : "calc(100dvh - 160px)" } as CSSProperties}
        className="uxui-home mx-auto w-full max-w-7xl rounded-2xl border border-border bg-surface"
      >
        <header className="uxui-home-heading text-center">
          <h2 className="text-2xl font-extrabold tracking-tight text-fg sm:text-3xl">UX/UI Studio</h2>
          <p className="mx-auto max-w-xl text-sm leading-6 text-muted">Bring your idea to life. Start with a clean mockup, then add and style anything by tapping it.</p>
        </header>
        <div className="uxui-home-device-picker">
          <span className="uxui-home-device-picker-label">Start with</span>
          <div className="uxui-target-switch" role="group" aria-label="Starting device view">
            <button type="button" aria-label="Start with Mobile" aria-pressed={preferredTarget === "mobile"} onClick={() => chooseStartingTarget("mobile")} className={preferredTarget === "mobile" ? "is-active" : ""}><Smartphone size={17} /><span>Mobile</span></button>
            <button type="button" aria-label="Start with Tablet" aria-pressed={preferredTarget === "tablet"} onClick={() => chooseStartingTarget("tablet")} className={preferredTarget === "tablet" ? "is-active" : ""}><Tablet size={17} /><span>Tablet</span></button>
            <button type="button" aria-label="Start with Desktop" aria-pressed={preferredTarget === "desktop"} onClick={() => chooseStartingTarget("desktop")} className={preferredTarget === "desktop" ? "is-active" : ""}><Monitor size={17} /><span>Desktop</span></button>
          </div>
        </div>
        <div className="uxui-home-projects">
          <div className={"uxui-home-create-wrap" + (homeScrolled ? " is-compact" : "")}>
            <button type="button" onClick={() => startDesign(preferredTarget)} aria-label="Add project" className="uxui-new-project-card group rounded-2xl border border-dashed border-border bg-surface-2 text-left transition hover:border-accent hover:bg-accent/5 focus-visible:outline-2 focus-visible:outline-accent">
              <span className="uxui-new-project-plus grid place-items-center rounded-full border-2 border-current transition group-hover:scale-105"><Plus size={26} strokeWidth={1.8} /></span>
              <span className="uxui-new-project-copy"><strong className="text-base font-extrabold text-fg">Add project</strong><span className="text-sm text-muted">Start with a blank design</span></span>
            </button>
          </div>
          <section className="uxui-drafts" aria-labelledby="uxui-drafts-title">
            <div className="uxui-drafts-header">
              <div className="min-w-0"><h3 id="uxui-drafts-title" className="text-lg font-bold text-fg">Projects &amp; drafts</h3><span className="text-xs text-muted">{drafts.length ? drafts.length + (drafts.length === 1 ? " project" : " projects") : "Projects are stored locally in this browser"}</span></div>
              <div className="uxui-drafts-filter">
                <input type="search" aria-label="Search projects" placeholder="Search projects…" value={draftSearch} onChange={(event)=>setDraftSearch(event.target.value)} className="min-w-0 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"/>
                <button type="button" onClick={()=>setDraftFavoritesOnly((value)=>!value)} aria-pressed={draftFavoritesOnly} className={"rounded-lg border px-3 py-2 text-xs font-semibold " + (draftFavoritesOnly ? "border-accent bg-accent/10 text-accent" : "border-border text-fg")}>{draftFavoritesOnly ? "★ Favorites" : "☆ Favorites"}</button>
              </div>
            </div>
            <div className="uxui-draft-list" role="region" aria-label="Saved project drafts" tabIndex={0} onScroll={(event)=>setHomeScrolled(event.currentTarget.scrollTop > 12)}>
              {visibleDrafts.length ? <div className="uxui-draft-grid">
                {visibleDrafts.map((draft, index) => <article key={draft.id || draft.name + index} className="uxui-draft-card min-w-0 rounded-xl border border-border p-3 transition hover:border-accent">
                  <button type="button" onClick={() => continueSaved(draft)} className="uxui-draft-open w-full min-w-0 text-left focus-visible:outline-2 focus-visible:outline-accent">
                    <span className="grid place-items-center rounded-xl bg-surface-2 text-fg"><LayoutTemplate size={20} /></span>
                    <span className="uxui-draft-details min-w-0"><strong className="block truncate text-sm text-fg">{draft.name || "Untitled design"}</strong><span className="block text-xs text-muted">{draft.screens?.length || 1} {((draft.screens?.length || 1)===1?"screen":"screens")} · {draft.elements.length} layers · {draft.target}</span><span className="uxui-draft-description block truncate text-[10px] text-muted">{draft.description || "No project description"}</span></span>
                  </button>
                  <div className="uxui-draft-actions">
                    <label className="min-w-0"><span className="sr-only">Rename project {draft.name}</span><input aria-label={"Rename project "+draft.name} value={draft.name || ""} maxLength={100} onChange={(event)=>setDrafts((previous)=>previous.map((item)=>item.id===draft.id?{...item,name:event.target.value}:item))} onBlur={(event)=>renameDraft(draft.id || "",event.target.value)} onKeyDown={(event)=>{if(event.key==="Enter"){event.currentTarget.blur();}}} className="uxui-draft-rename w-full min-w-0 rounded-md border border-border bg-surface px-2 py-1 text-xs text-fg"/></label>
                    <button type="button" aria-label={(draft.isFavorite?"Remove favorite ":"Add favorite ")+draft.name} aria-pressed={!!draft.isFavorite} onClick={()=>toggleDraftFavorite(draft.id || "")} className="rounded-md border border-border px-2 py-1 text-xs text-fg">{draft.isFavorite ? "★" : "☆"}</button>
                    <button type="button" aria-label={"Duplicate "+draft.name} onClick={()=>duplicateDraft(draft.id || "")} className="rounded-md border border-border px-2 py-1 text-xs text-fg">Duplicate</button>
                    <button type="button" aria-label={"Delete "+draft.name} onClick={()=>deleteDraft(draft.id || "")} className="rounded-md border border-border px-2 py-1 text-xs text-fg">Delete</button>
                  </div>
                </article>)}
              </div> : <div className="uxui-empty-drafts rounded-xl border border-border px-5 py-8 text-center">
                <span className="mx-auto grid size-12 place-items-center rounded-full bg-surface-2 text-muted"><Layers size={22} /></span>
                <p className="mt-3 text-sm font-semibold text-fg">No drafts yet</p>
                <p className="mt-1 text-sm text-muted">Your designs will appear here as you work.</p>
              </div>}
            </div>
          </section>
        </div>
      </section>
    );
  }

  function closeToolkit() { setKeyPicking(false); keySampleRequest.current++; setShowToolsPanel(false); setInlineToolkit(false); setEditTool("move"); }
  function openToolkitHome() { setEditTool("move"); setInlineToolkit(false); setLeftTab("toolkits"); setToolkitPage(false); setToolkitSearch(""); setShowToolsPanel(true); }
  function chooseEditTool(tool: string) { setInlineToolkit(false); setEditTool(tool); setKeyPicking(tool === "chroma"); }
  function chooseToolkit(id: string) { setToolkitSearch(""); openToolkit(id); setShowToolsPanel(false); setInlineToolkit(true); setEditTool("library"); }
  function holdUpdate(id: string, patch: Partial<DesignLayer>) { updateLayer(id, patch, false); }
  async function processImage(operation: "cutout" | "chroma" | "icon" | "resize", edge = 1024) {
    if (!selected?.imageDataUrl || imageBusy) return;
    const id = selected.id; setImageBusy(true);
    try {
      const original = selected.imageOriginalDataUrl || selected.imageDataUrl;
      const source = operation === "cutout" || operation === "chroma" ? original : selected.imageDataUrl;
      const limit = operation === "cutout" || operation === "chroma" ? selected.imageEditMaxEdge || edge : edge;
      const result = await editStudioImage(source, operation, { tolerance: cutoutStrength, softness: keySoftness, mode: cutoutMode, ...(operation === "chroma" ? { keyColor, spill: keySpill } : {}) }, limit);
      updateLayer(id, operation === "icon" ? {kind:"icon",iconName:"Custom silhouette",iconSvg:sanitizeIconMarkup(result.data).body,iconViewBox:`0 0 ${result.width} ${result.height}`,background:"transparent",imageDataUrl:"",padding:0} : {imageDataUrl:result.data,imageOriginalDataUrl:original,...(operation === "resize" ? { imageEditMaxEdge: Math.max(result.width, result.height) } : {}),...(operation === "cutout" || operation === "chroma" ? {background:"transparent"} : {})});
      if (operation === "icon") closeToolkit();
      setNotice(operation === "icon" ? "Editable silhouette icon created. Change its color in Color." : operation === "cutout" || operation === "chroma" ? "Removed " + Math.round(result.removedFraction * 100) + "% of background pixels. " + (result.warning || "Reapply from the original, or use Erase / Restore for fine repairs.") : "Image pixels resized.");
      telemetry?.finish("success");
    } catch(error) {
      setNotice(error instanceof Error ? error.message : "Could not edit this image.");
      telemetry?.finish("failure", "UXUI_IMAGE_EDIT_FAILED");
    }
    finally { setImageBusy(false); }
  }
  function renderToolkit(inline = false) { return (<div className={inline ? "uxui-inline-library" : "uxui-toolkit-overlay"} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeToolkit(); }}><aside className="uxui-tools-drawer min-w-0 rounded-xl border border-border bg-surface p-3" role={inline ? "region" : "dialog"} aria-modal={inline ? undefined : true} aria-labelledby="uxui-toolkit-title">
          <div className="uxui-drawer-heading"><span id="uxui-toolkit-title">Studio toolkit</span><button type="button" onClick={() => closeToolkit()} aria-label="Cancel studio toolkit"><X size={17} /><span>Cancel</span></button></div>
          <label className="uxui-toolkit-search"><Search size={18} aria-hidden="true" /><input aria-label="Search the Studio Toolkit" type="search" value={toolkitSearch} onChange={(event) => { setToolkitSearch(event.target.value); setIconStart(0); setIconResults([]); setIconError(""); }} enterKeyHint="search" autoComplete="off" placeholder="Search elements, icons, fonts, presets…" />{toolkitSearch && <button type="button" aria-label="Clear toolkit search" onClick={() => { setToolkitSearch(""); setIconResults([]); setIconStart(0); }}><X size={18} /></button>}</label>
          {!inline && <button type="button" className="uxui-reconstruct-action" onClick={() => screenshotInputRef.current?.click()}><ImagePlus size={18} /><span>Screenshot to editable layers</span></button>}
          <div className="uxui-toolkit-tabs" role="tablist" aria-label="Studio Toolkit categories">
            {([
              { id: "toolkits", label: "All 26", icon: <LayoutTemplate size={18} strokeWidth={1.8} /> },
              { id: "components", label: "Elements", icon: <Grid2X2 size={18} strokeWidth={1.8} /> },
              { id: "icons", label: "Icons", icon: <ImagePlus size={18} strokeWidth={1.8} /> },
              { id: "shapes", label: "Shapes", icon: <Shapes size={18} strokeWidth={1.8} /> },
              { id: "fonts", label: "Fonts", icon: <Type size={18} strokeWidth={1.8} /> },
              { id: "presets", label: "Presets", icon: <Smartphone size={18} strokeWidth={1.8} /> },
              { id: "tokens", label: "Tokens", icon: <Palette size={18} strokeWidth={1.8} /> },
            ] as Array<{id:PanelTab;label:string;icon:ReactNode}>).map((tab) => <button key={tab.id} role="tab" aria-selected={leftTab === tab.id} type="button" onClick={() => { setLeftTab(tab.id); setToolkitPage(false); setToolkitSearch(""); toolkitContentRef.current?.scrollTo({ top: 0 }); }} className={leftTab === tab.id ? "is-active" : ""}><span className="uxui-toolkit-tab-icon">{tab.icon}</span><span className="uxui-toolkit-tab-label">{tab.label}</span></button>)}
          </div>
          <div ref={toolkitContentRef} className="uxui-toolkit-content">
          {searchingToolkit && <section className="uxui-search-results" aria-label="Toolkit search results">
            <p role="status" aria-live="polite">{searchCount} results for “{toolkitSearch}”{iconLoading ? " · searching more icons…" : ""}</p>
            {searchIcons.length > 0 && <section aria-label="Matching icons"><h3>Icons · {searchIcons.length}</h3><div className="uxui-search-icon-grid">{searchIcons.slice(0, 48).map(name => <button type="button" key={name} aria-label={"Add icon " + name} onClick={() => void chooseIcon(name, true)}><StudioIconPreview name={name} size={32} /><span>{name.split(":").pop()}</span></button>)}</div>{searchIcons.length > 48 && <button type="button" onClick={() => { setIconQuery(effectiveIconQuery); setToolkitSearch(""); setLeftTab("icons"); }}>Browse all matching icons</button>}</section>}
            {iconError && studioSearchIncludes(toolkitSearch, "icons") && <p role="status">Showing matching bundled assets. More icons are unavailable online right now.</p>}
            {searchComponents.length > 0 && <section aria-label="Matching elements"><h3>Elements</h3><div className="uxui-elements-grid">{searchComponents.map(item => <button type="button" className="uxui-element-tile" key={item.kind} aria-label={"Add element " + item.label} onClick={() => addLayer(item.kind)}><ElementVisual kind={item.kind} /><span>{item.label}</span></button>)}</div></section>}
            {searchShapes.length > 0 && <section aria-label="Matching shapes"><h3>Shapes</h3><div className="uxui-elements-grid">{searchShapes.map(item => <button type="button" className="uxui-element-tile" key={item.id} onClick={() => addShapePreset(item)} aria-label={"Add shape " + item.label}><ElementVisual kind={item.kind as LayerKind} /><span>{item.label}</span></button>)}</div></section>}
            {searchFonts.length > 0 && <section aria-label="Matching fonts"><h3>Fonts</h3><div className="uxui-search-list">{searchFonts.slice(0, 24).map(font => <button type="button" key={font.family} aria-label={"Use font " + font.family} onClick={() => void chooseFont(font)}><strong>{font.family}</strong><FontPreview family={font.family} provider={font.provider} sample={fontPreviewText} animated={false} /></button>)}</div></section>}
            {searchPresets.length > 0 && <section aria-label="Matching presets"><h3>Presets</h3><div className="uxui-search-list">{searchPresets.map(item => <button type="button" key={item.id} onClick={() => applyPreset(item.id)}>{item.label}<small>{item.description}</small></button>)}</div></section>}
            {searchColors.length > 0 && <section aria-label="Matching tokens"><h3>Color tokens</h3><div className="uxui-search-list">{searchColors.map((item, index) => <button type="button" key={index} onClick={() => { if (selected) updateLayer(selected.id, { color: item.value }); else { checkpoint(); setBackground(item.value); } closeToolkit(); }}><span style={{ color: item.value }}>●</span> {item.name} · {item.value}</button>)}</div></section>}
            {searchTools.length > 0 && <section aria-label="Matching tools"><h3>Tools</h3><div className="uxui-search-list">{searchTools.map(item => <button type="button" key={item.id} onClick={() => chooseToolkit(item.id)}>{item.name}<small>{item.description}</small></button>)}</div></section>}
            {!searchCount && !iconLoading && <div className="uxui-search-empty"><strong>No matches found</strong><p>Try “home icons”, “search bar”, “Inter” or “mobile presets”.</p><button type="button" onClick={() => setToolkitSearch("")}>Clear search and browse</button></div>}
          </section>}
          {inline && leftTab === "icons" && <section aria-label="Icons controls" className="uxui-compact-library">
            <div className="uxui-library-options"><input aria-label="Search icons" type="search" value={iconQuery} onChange={event=>setIconQuery(event.target.value)} placeholder="Search icons…"/><select aria-label="Icon category" value={iconBrowseCategory} onChange={event=>setIconBrowseCategory(event.target.value)}>{[{name:"All bundled"},...ICON_BROWSE_CATEGORIES].map(category=><option key={category.name}>{category.name}</option>)}</select><button type="button" onClick={()=>iconImportInputRef.current?.click()}>Import SVG</button></div>
            <div className="uxui-asset-strip">{visibleIconResults.map(name=><button type="button" key={name} title={"Add icon "+name} onClick={()=>void chooseIcon(name)}><StudioIconPreview name={name} size={38}/><span>{name.split(":").pop()}</span></button>)}</div>
          </section>}
          {inline && leftTab === "fonts" && <section aria-label="Typography controls" className="uxui-compact-library">
            <div className="uxui-library-options"><input aria-label="Search fonts" value={fontQuery} onChange={event=>setFontQuery(event.target.value)} placeholder="Find a font…"/><input aria-label="Font preview text" maxLength={80} value={fontPreviewText} onChange={event=>setFontPreviewText(event.target.value)} placeholder="Try your words…"/><button type="button" aria-pressed={animateFontPreviews} onClick={()=>setAnimateFontPreviews(value=>!value)}>{animateFontPreviews?"Pause previews":"Play previews"}</button></div>
            <div className="uxui-asset-strip uxui-font-strip">{filteredFonts.slice(0,fontVisibleCount).map(font=><button type="button" key={font.family} onClick={()=>void chooseFont(font)}><strong>{font.family}</strong><FontPreview family={font.family} provider={font.provider} className="text-lg" sample={fontPreviewText || "Design systems that scale 012345"} animated={animateFontPreviews}/><small>Tap to use</small></button>)}</div>
            {filteredFonts.length>fontVisibleCount && <button type="button" onClick={()=>setFontVisibleCount(count=>count+24)}>More font previews</button>}
          </section>}


          {!searchingToolkit && leftTab === "toolkits" && !toolkitPage && <div className="mt-3 space-y-3">
            <div className="rounded-xl border border-border bg-surface-2 p-3">
              <strong className="text-sm text-fg">26 design tools</strong>
              <p className="mt-1 text-xs leading-5 text-muted">Every tool connects to editable layers, project settings, assets, or export actions.</p>
              <div className="uxui-toolkit-tiles">
                {STUDIO_TOOLKITS.filter((toolkit) => !toolkitSearch.trim() || (toolkit.name + " " + toolkit.description).toLowerCase().includes(toolkitSearch.trim().toLowerCase())).map((toolkit) => <button key={toolkit.id} type="button" onClick={() => chooseToolkit(toolkit.id)} className={"uxui-toolkit-tile " + (activeToolkitId === toolkit.id ? "is-active" : "")} aria-pressed={activeToolkitId === toolkit.id} title={toolkit.description}><ToolkitPreview id={toolkit.id} /><span className="uxui-toolkit-tile-label">{toolkit.name}</span><span className="uxui-toolkit-tile-description">{toolkit.description}</span></button>)}
              </div>
            </div>
          </div>}
          {!searchingToolkit && toolkitPage && !(inline && ["fonts","icons"].includes(leftTab)) && <div className="mt-3 space-y-3">
            <button type="button" className="uxui-toolkit-back" onClick={() => { setToolkitPage(false); setLeftTab("toolkits"); toolkitContentRef.current?.scrollTo({ top: 0 }); }}><ArrowLeft size={16} /> All 26 tools</button>
            {(() => { const toolkit = STUDIO_TOOLKITS.find((item) => item.id === activeToolkitId) || STUDIO_TOOLKITS[0]; return <section className="uxui-toolkit-selection rounded-xl border border-border p-3" aria-label={toolkit.name + " controls"}>
              <ToolkitPreview id={toolkit.id} />
              <h3 className="text-sm font-extrabold text-fg">{toolkit.name}</h3><p className="mt-1 text-xs leading-5 text-muted">{toolkit.outcome}</p>

              {toolkit.id === "effects" && <div className="uxui-effects-library">
                <p className="text-xs text-muted">{selected ? "Apply a look to “" + selected.name + "”, then fine-tune it below the controllers." : "Explore each sample. Tap a look to add a styled sample card."}</p>
                <div className="uxui-effect-grid">{STUDIO_EFFECTS.map((effect) => {
                  const preview = { background: "#FFFFFF", color: "#2563EB", borderWidth: 0, borderColor: "#CBD5E1", radius: 10, opacity: 1, shadow: false, ...effect.patch };
                  return <button type="button" key={effect.id} className="uxui-effect-card" aria-label={(selected ? "Apply " : "Add sample: ") + effect.name + " effect"} onClick={() => {
                    if (selected) updateLayer(selected.id, effect.patch);
                    else { const sample = { ...makeLayer("card", 24, 120, board.width, board.height), name: effect.name + " sample", text: effect.name + "\nMake this look your own", width: Math.min(300, board.width - 48), height: 132, ...effect.patch }; checkpoint(); setElements((old) => [...old, sample]); selectLayer(sample.id); }
                    closeToolkit();
                    setNotice(effect.name + " applied. Styling controls are below the controllers.");
                  }}><span className="uxui-effect-stage"><span style={{ background: preview.background, color: preview.color, border: preview.borderWidth + "px solid " + preview.borderColor, borderRadius: Math.min(30, preview.radius), opacity: preview.opacity, boxShadow: preview.shadow ? "0 3px 10px #0F172A24" : "none" }}>Aa</span></span><strong>{effect.name}</strong><small>{effect.description}</small></button>;
                })}</div>
              </div>}
              {["effects","motion"].includes(toolkit.id) && <div className="mt-3 space-y-2">{selected ? <><label className="block text-[11px] font-semibold text-muted">Opacity · {Math.round(selected.opacity*100)}%<input type="range" min="0" max="1" step=".05" value={selected.opacity} onChange={(event)=>updateLayer(selected.id,{opacity:Number(event.target.value)})} className="mt-1 w-full"/></label><label className="block text-[11px] font-semibold text-muted">Rotation · {selected.rotation || 0}°<input type="range" min="-180" max="180" step="5" value={selected.rotation || 0} onChange={(event)=>updateLayer(selected.id,{rotation:Number(event.target.value)})} className="mt-1 w-full"/></label><label className="flex items-center justify-between gap-2 text-xs text-fg">Shadow <input type="checkbox" checked={selected.shadow} onChange={(event)=>updateLayer(selected.id,{shadow:event.target.checked})}/></label><label className="block text-[11px] font-semibold text-muted">Transition · {selected.transitionDuration ?? 180} ms<input type="range" min="0" max="2000" step="25" value={selected.transitionDuration ?? 180} onChange={(event)=>updateLayer(selected.id,{transitionDuration:Number(event.target.value)})} className="mt-1 w-full"/></label></> : <p className="text-xs text-muted">Select an element on the mockup first.</p>}</div>}
              {toolkit.id === "content" && <div className="mt-3 grid grid-cols-2 gap-2"><button type="button" onClick={()=>addSample("text","Heading","Your heading")} className="rounded-lg border border-border p-2 text-xs font-semibold text-fg">Add heading</button><button type="button" onClick={()=>addSample("text","Paragraph","Your paragraph")} className="rounded-lg border border-border p-2 text-xs font-semibold text-fg">Add paragraph</button><button type="button" onClick={()=>addSample("button","Button","Continue")} className="rounded-lg border border-border p-2 text-xs font-semibold text-fg">Add button</button><button type="button" onClick={()=>addSample("avatar","Avatar","A")} className="rounded-lg border border-border p-2 text-xs font-semibold text-fg">Add avatar</button></div>}
              {["accessibility","qa"].includes(toolkit.id) && showQaReport && <section className="uxui-qa-report mt-3 rounded-lg border border-border p-3" aria-label="Design QA results"><h4 className="text-xs font-bold text-fg" role="status">{qaReport.length ? qaReport.length + " potential findings" : "No issues found by these checks"}</h4><p className="mt-1 text-xs leading-5 text-muted">Review each finding in context. Decorative overlaps and small non-interactive details can be intentional.</p>{qaReport.length > 0 && <ol className="mt-2 list-decimal space-y-2 pl-4 text-xs leading-5 text-fg">{qaReport.map((finding,index) => <li key={index}>{finding}</li>)}</ol>}<button type="button" className="uxui-toolkit-back mt-2" onClick={() => setShowQaReport(false)}>Dismiss report</button></section>}
              {["accessibility","qa"].includes(toolkit.id) && <div className="mt-3"><button type="button" onClick={runDesignAudit} className="rounded-lg bg-accent px-3 py-2 text-xs font-bold text-white">{toolkit.id === "qa" ? "Run design QA" : "Run accessibility & structure review"}</button></div>}
              {toolkit.id === "patterns" && <div className="mt-3 grid grid-cols-2 gap-2"><button type="button" onClick={()=>setShowGrid(true)} className="rounded-lg border border-border p-2 text-xs font-semibold text-fg">Show canvas grid</button><button type="button" onClick={()=>addSample("star","Decorative star","")} className="rounded-lg border border-border p-2 text-xs font-semibold text-fg">Add star shape</button><button type="button" onClick={()=>addSample("hexagon","Geometric shape","")} className="rounded-lg border border-border p-2 text-xs font-semibold text-fg">Add hexagon</button><button type="button" onClick={()=>addSample("line","Decorative line","")} className="rounded-lg border border-border p-2 text-xs font-semibold text-fg">Add line</button></div>}
              {toolkit.id === "layers" && <div className="mt-3"><button type="button" onClick={()=>{ setShowMoreLayers(true); setShowInspector(true); closeToolkit(); }} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-fg">Show all layers</button>{selected && <button type="button" onClick={duplicateSelected} className="ml-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-fg">Duplicate selected</button>}</div>}
              {["device","platform"].includes(toolkit.id) && <div className="mt-3 flex flex-wrap gap-2">{(["mobile","tablet","desktop"] as DeviceTarget[]).map((device)=><button key={device} type="button" onClick={()=>changeTarget(device)} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold capitalize text-fg">{device}</button>)}</div>}
              {toolkit.id === "responsive" && <div className="mt-3 space-y-2"><button type="button" onClick={()=>{ setCustomArtboard(true); selectCanvas(); }} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-fg">Set custom viewport</button><button type="button" onClick={()=>setShowGrid((value)=>!value)} className="ml-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-fg">{showGrid ? "Hide grid" : "Show grid"}</button></div>}
              {toolkit.id === "responsive" && <div className="uxui-inline-fields"><Field label="Canvas width"><input type="number" min="160" max="4096" value={board.width} className={fieldClass()} onChange={(event) => { setCustomArtboard(true); setCustomWidth(Math.max(160, Math.min(4096, Number(event.target.value) || 160))); setCustomHeight(board.height); }} /></Field><Field label="Canvas height"><input type="number" min="240" max="4096" value={board.height} className={fieldClass()} onChange={(event) => { setCustomArtboard(true); setCustomHeight(Math.max(240, Math.min(4096, Number(event.target.value) || 240))); setCustomWidth(board.width); }} /></Field></div>}
              {toolkit.id === "device" && <div className="mt-3 space-y-3">
                <div className="space-y-2">
                  <p className="text-xs leading-5 text-muted">Switch the preview frame without compressing or changing the artboard's proportions.</p>
                  <div className="grid grid-cols-3 gap-2">
                    {([
                      { target: "mobile", label: "Mobile", icon: <Smartphone size={16} /> },
                      { target: "tablet", label: "Tablet", icon: <Tablet size={16} /> },
                      { target: "desktop", label: "Desktop", icon: <Monitor size={16} /> },
                    ] as Array<{ target: DeviceTarget; label: string; icon: ReactNode }>).map((option) => <button key={option.target} type="button" aria-pressed={target === option.target} onClick={() => changeTarget(option.target)} className={"flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg border px-2 py-2 text-xs font-semibold " + (target === option.target ? "border-accent bg-accent-soft text-fg" : "border-border text-fg")}>{option.icon}<span>{option.label}</span></button>)}
                  </div>
                </div>
                <div className="space-y-2 rounded-lg border border-border p-3">
                  <div>
                    <p className="text-xs font-semibold text-fg">Editing scope</p>
                    <p className="mt-1 text-xs leading-5 text-muted">New edits affect all previews by default. Choose this device only to create a responsive override.</p>
                  </div>
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label="Responsive editing scope">
                    <button type="button" aria-pressed={responsiveEditMode === "shared"} onClick={() => setResponsiveEditMode("shared")} className={"min-h-10 rounded-lg border px-2 py-2 text-xs font-semibold " + (responsiveEditMode === "shared" ? "border-accent bg-accent-soft text-fg" : "border-border text-muted")}>All devices</button>
                    <button type="button" aria-pressed={responsiveEditMode === "device"} onClick={() => setResponsiveEditMode("device")} className={"min-h-10 rounded-lg border px-2 py-2 text-xs font-semibold " + (responsiveEditMode === "device" ? "border-accent bg-accent-soft text-fg" : "border-border text-muted")}>This device</button>
                  </div>
                </div>
              </div>}
              {toolkit.id === "platform" && <div className="mt-3 space-y-2">
                {selected ? <>
                  <p className="text-xs leading-5 text-muted">Choose where “{selected.name}” is shown. Keep at least one viewport enabled.</p>
                  <div className="grid grid-cols-3 gap-2">
                    {([
                      { target: "mobile", label: "Mobile", icon: <Smartphone size={16} /> },
                      { target: "tablet", label: "Tablet", icon: <Tablet size={16} /> },
                      { target: "desktop", label: "Desktop", icon: <Monitor size={16} /> },
                    ] as Array<{ target: DeviceTarget; label: string; icon: ReactNode }>).map((option) => {
                      const isVisible = selected.visibleOn.includes(option.target);
                      return <button key={option.target} type="button" aria-pressed={isVisible} disabled={isVisible && selected.visibleOn.length === 1} onClick={() => updateLayer(selected.id, { visibleOn: isVisible ? selected.visibleOn.filter((value) => value !== option.target) : [...selected.visibleOn, option.target] })} className={"flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg border px-2 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40 " + (isVisible ? "border-accent bg-accent-soft text-fg" : "border-border text-muted")}>{option.icon}<span>{option.label}</span><span className="text-[10px]">{isVisible ? "Shown" : "Hidden"}</span></button>;
                    })}
                  </div>
                </> : <p className="text-xs leading-5 text-muted">Select a layer on the artboard to control whether it appears on mobile, tablet and desktop.</p>}
              </div>}
              {toolkit.id === "handoff" && <div className="mt-3"><button type="button" onClick={()=>{ closeToolkit(); setShowExportPanel(true); }} className="rounded-lg bg-accent px-3 py-2 text-xs font-bold text-white">Open export menu</button></div>}
              {toolkit.id === "transform" && <div className="mt-3 grid grid-cols-2 gap-2">{selected ? <><button type="button" onClick={() => updateLayer(selected.id, { x: Math.max(0, Math.round((board.width - selected.width) / 2)) })} className="rounded-lg border border-border p-2 text-xs font-semibold text-fg">Center horizontally</button><button type="button" onClick={() => updateLayer(selected.id, { y: Math.max(0, Math.round((board.height - selected.height) / 2)) })} className="rounded-lg border border-border p-2 text-xs font-semibold text-fg">Center vertically</button><button type="button" onClick={() => updateLayer(selected.id, { rotation: (((selected.rotation || 0) - 15 + 360) % 360) })} className="rounded-lg border border-border p-2 text-xs font-semibold text-fg">Rotate −15°</button><button type="button" onClick={() => updateLayer(selected.id, { rotation: (((selected.rotation || 0) + 15) % 360) })} className="rounded-lg border border-border p-2 text-xs font-semibold text-fg">Rotate +15°</button></> : <p className="col-span-2 text-xs text-muted">Select an artboard layer to use positioning and rotation actions.</p>}</div>}
              {toolkit.id === "flows" && <div className="mt-3 space-y-3 rounded-lg border border-border bg-surface-2 p-3">
                <p className="text-xs leading-5 text-muted">Assign a selected layer to another screen. During preview, tapping that layer opens its destination; Back follows the interaction history.</p>
                {selected ? <label className="block text-xs font-semibold text-fg">On tap, navigate to
                  <select aria-label="Prototype destination" value={selected.prototypeTargetScreenId || ""} onChange={(event) => updateLayer(selected.id, { prototypeTargetScreenId: event.target.value })} className={fieldClass()}>
                    <option value="">No navigation</option>
                    {screens.filter((screen) => screen.id !== activeScreenId).map((screen) => <option key={screen.id} value={screen.id}>{screen.name}</option>)}
                  </select>
                </label> : <p className="text-xs text-muted">Select an element on the artboard first, then choose its destination here.</p>}
                <button type="button" onClick={startPrototypePreview} disabled={!hasPrototypeLinks} className="w-full rounded-lg bg-accent px-3 py-2.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">Preview prototype</button>
                {!screens.some((screen) => screen.id !== activeScreenId) && <p className="text-xs text-muted">Add a second screen from App screens and layers to create a transition.</p>}
              </div>}
              {toolkit.id === "inspiration" && <div className="mt-3"><button type="button" onClick={()=>quickImageInputRef.current?.click()} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-fg">Import reference image</button><p className="mt-1 text-[10px] text-muted">Keep reference source and licensing notes with the project before redistribution.</p></div>}
              {toolkit.id === "background" && <div className="mt-3"><label className="block text-xs font-semibold text-fg">Canvas background<input type="color" aria-label="Toolkit canvas background" value={background.startsWith("#") ? background : "#FFFFFF"} onChange={(event)=>setBackground(event.target.value)} className="mt-2 block h-10 w-full"/></label><button type="button" onClick={()=>quickImageInputRef.current?.click()} className="mt-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-fg">Import background image as layer</button></div>}
              {toolkit.id === "projects" && <div className="mt-3"><button type="button" onClick={()=>{setShowInspector(true);setShowMoreLayers(true);closeToolkit();}} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-fg">Open screen manager</button><button type="button" onClick={()=>presetImportInputRef.current?.click()} className="ml-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-fg">Import project JSON</button></div>}
              {toolkit.id === "assets" && <div className="mt-3"><button type="button" onClick={()=>elementImportInputRef.current?.click()} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-fg">Import assets</button></div>}
              {toolkit.id === "data-viz" && <div className="mt-3"><button type="button" onClick={() => addLayer("chart")} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-fg">Add editable chart</button></div>}
              {toolkit.id === "illustrations" && <div className="mt-3"><button type="button" onClick={()=>elementImportInputRef.current?.click()} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-fg">Import illustration (SVG/image)</button></div>}
              {toolkit.id === "media" && <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={()=>quickImageInputRef.current?.click()} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-fg">Import image</button><button type="button" onClick={() => screenshotInputRef.current?.click()} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-fg">Screenshot to editable layers</button></div>}
            </section>; })()}
          </div>}
          {!searchingToolkit && leftTab === "components" && <div className="mt-3">
            <div className="mb-2 flex items-center justify-between"><h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Elements</h3><span className="text-[10px] text-muted">{COMPONENTS.length} types</span></div>
            <button type="button" onClick={() => elementImportInputRef.current?.click()} className="uxui-import-button mb-3 w-full justify-center"><FileJson size={14} /> Import elements</button>
            <div className="uxui-elements-grid">
              {COMPONENTS.filter((component) => !toolkitSearch.trim() || (component.label + " " + component.description).toLowerCase().includes(toolkitSearch.trim().toLowerCase())).map((component) => <button key={component.kind} type="button" onClick={() => addLayer(component.kind)} title={component.description} aria-label={component.label + ": " + component.description} className="uxui-element-tile"><ElementVisual kind={component.kind} /><span className="uxui-element-tile-label">{component.label}</span></button>)}
            </div>
            <div className="mt-5 border-t border-border pt-3">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-fg"><Layers size={14} /> Layers {elements.length > 0 && <span className="ml-auto font-normal text-muted">{elements.length}</span>}</div>
              <div className="max-h-64 space-y-1 overflow-y-auto">
                {[...elements].reverse().map((item) => <div key={item.id} className={"flex items-center gap-1 rounded-md border px-1.5 py-1 " + (selectedIds.includes(item.id) ? "border-accent bg-accent/10" : "border-transparent hover:bg-surface-2")}>
                  <button type="button" onClick={(event) => { selectLayer(item.id, event.shiftKey); setInspectorTab("design"); }} aria-pressed={selectedIds.includes(item.id)} className="min-w-0 flex-1 truncate py-1 text-left text-xs text-fg">{item.name}{item.groupId ? " · Group" : ""}{item.locked ? " · Locked" : ""}{item.hidden ? " · Hidden" : ""}</button>
                  <button type="button" aria-label={(item.hidden ? "Show " : "Hide ") + item.name} onClick={() => { checkpoint(); updateLayer(item.id, { hidden: !item.hidden }, false); }} className="rounded p-1 text-muted hover:text-fg">{item.hidden ? "Show" : "Hide"}</button>
                  <button type="button" aria-label={(item.locked ? "Unlock " : "Lock ") + item.name} onClick={() => { checkpoint(); updateLayer(item.id, { locked: !item.locked }, false); }} className="rounded p-1 text-muted hover:text-fg">{item.locked ? "Unlock" : "Lock"}</button>
                  <button type="button" aria-label={"Move " + item.name + " up in layer stack"} onClick={() => moveLayer(item.id, 1)} disabled={elements.findIndex((layer) => layer.id === item.id) === elements.length - 1} className="rounded p-1 text-muted hover:text-fg disabled:opacity-30"><ArrowUp size={12} /></button>
                  <button type="button" aria-label={"Move " + item.name + " down in layer stack"} onClick={() => moveLayer(item.id, -1)} disabled={elements.findIndex((layer) => layer.id === item.id) === 0} className="rounded p-1 text-muted hover:text-fg disabled:opacity-30"><ArrowDown size={12} /></button>
                  <button type="button" aria-label={"Duplicate " + item.name} onClick={() => { checkpoint(); const dup = { ...item, id: layerId(), name: item.name + " copy", x: item.x + 12, y: item.y + 12 }; setElements((old) => [...old, dup]); selectLayer(dup.id); }} className="rounded p-1 text-muted hover:text-fg"><Copy size={12} /></button>
                </div>)}
                {elements.length === 0 && <p className="uxui-empty-layers compact">No elements yet. Tap + to add one.</p>}
              </div>
              <div className="mt-3 border-t border-border pt-3">
                <div className="mb-2 flex items-center justify-between gap-2"><strong className="text-xs text-fg">Selection tools</strong><span className="text-[10px] text-muted">{selectedIds.length} selected · Shift+tap to add</span></div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button type="button" onClick={copySelectedLayers} className="rounded-md border border-border px-2 py-2 text-xs font-semibold text-fg">Copy</button>
                  <button type="button" onClick={cutSelectedLayers} className="rounded-md border border-border px-2 py-2 text-xs font-semibold text-fg">Cut</button>
                  <button type="button" onClick={pasteLayers} disabled={!clipboardLayers.length} className="rounded-md border border-border px-2 py-2 text-xs font-semibold text-fg disabled:opacity-40">Paste</button>
                  <button type="button" onClick={groupSelectedLayers} className="rounded-md border border-border px-2 py-2 text-xs font-semibold text-fg">Group selection</button>
                  <button type="button" onClick={ungroupSelectedLayers} className="rounded-md border border-border px-2 py-2 text-xs font-semibold text-fg">Ungroup selection</button>
                  {(["left","center","right","top","middle","bottom"] as const).map((edge)=><button key={edge} type="button" onClick={()=>alignSelectedLayers(edge)} disabled={selectedIds.length<2} className="rounded-md border border-border px-2 py-2 text-xs capitalize text-fg disabled:opacity-40">Align {edge}</button>)}
                  <button type="button" onClick={()=>distributeSelectedLayers("horizontal")} disabled={selectedIds.length<3} className="rounded-md border border-border px-2 py-2 text-xs text-fg disabled:opacity-40">Distribute horizontally</button>
                  <button type="button" onClick={()=>distributeSelectedLayers("vertical")} disabled={selectedIds.length<3} className="rounded-md border border-border px-2 py-2 text-xs text-fg disabled:opacity-40">Distribute vertically</button>
                </div>
              </div>
              {selected && <><button type="button" onClick={() => {const saved={...selected,id:"component-"+layerId(),componentKey:selected.componentKey || selected.id,name:selected.name};setReusableComponents((old)=>[...old.filter((item)=>item.componentKey!==saved.componentKey),saved]);setNotice("Saved "+saved.name+" as a reusable component template.");}} className="mt-2 inline-flex items-center gap-1 rounded-md border border-border px-2 py-1.5 text-xs text-fg"><Copy size={13} /> Save as component</button><button type="button" onClick={deleteSelected} className="mt-2 ml-1 inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-red-600 hover:bg-red-500/10"><Trash2 size={13} /> Delete selected</button></>}
              {reusableComponents.length > 0 && <div className="mt-3 border-t border-border pt-3"><h4 className="mb-2 text-xs font-semibold text-fg">Reusable components</h4>{reusableComponents.map((component)=> <button key={component.id} type="button" onClick={()=>{const copy={...component,id:layerId(),name:component.name+" instance",x:Math.min(board.width-component.width,component.x+16),y:Math.min(board.height-component.height,component.y+16),referenceWidth:board.width,referenceHeight:board.height};checkpoint();setElements((old)=>[...old,copy]);setSelectedId(copy.id);setNotice("Added reusable component: "+component.name);}} className="mb-1 block w-full truncate rounded-md border border-border p-2 text-left text-xs text-fg hover:bg-surface-2">{component.name} · Add instance</button>)}</div>}
            </div>
          </div>}

          {!searchingToolkit && leftTab === "shapes" && <div className="mt-3">
            <div className="uxui-toolkit-section-heading"><div><h3>Shapes &amp; UI controls</h3><p>Search bars, navigation, surfaces and geometry. Each has editable fill, corners and borders.</p></div><span>{STUDIO_SHAPE_PRESETS.length} shapes</span></div>
            <div className="uxui-elements-grid uxui-shapes-grid">
              {searchStudioShapes(toolkitSearch).map(preset => <button key={preset.id} type="button" onClick={() => addShapePreset(preset)} title={preset.description} aria-label={"Add " + preset.label} className="uxui-element-tile">{preset.patch?.iconSvg ? <svg viewBox={String(preset.patch.iconViewBox || "0 0 100 100")} aria-hidden="true" style={{ width: 40, height: 40, fill: "currentColor" }} dangerouslySetInnerHTML={{ __html: sanitizeIconMarkup("<svg>" + preset.patch.iconSvg + "</svg>").body }} /> : <ElementVisual kind={preset.kind as LayerKind} />}<span className="uxui-element-tile-label">{preset.label}</span></button>)}
            </div>
          </div>}

          {!searchingToolkit && leftTab === "icons" && !inline && <div className="mt-3">
            <div className="flex items-center justify-between gap-2"><h3 className="text-xs font-semibold text-fg">Icon library</h3><button type="button" onClick={() => iconImportInputRef.current?.click()} className="uxui-import-button">Import SVG</button></div>
            <p className="mt-1 text-[11px] leading-4 text-muted">Browse bundled, verified SVGs by category and style, or search for more online. Bundled icons work offline. Selected SVGs and collection identifiers are stored in the project.</p>
            <div className="mt-3 relative"><Search size={15} className="absolute left-2.5 top-2.5 text-muted" /><input value={iconQuery} aria-label="Search icons" onChange={(event)=>{setIconQuery(event.target.value);setIconStart(0);setIconResults([]);}} placeholder="Search icons: home, charts, payment…" className="w-full rounded-lg border border-border bg-surface pl-8 pr-2 py-2 text-sm text-fg outline-none focus:border-accent" /></div>
            <label className="mt-2 block text-[10px] font-medium text-muted">Visual style / icon family
              <select value={iconPrefix} onChange={(event)=>{setIconPrefix(event.target.value);setIconStart(0);setIconResults([]);}} className={fieldClass()}>{ICON_SET_OPTIONS.map((set)=><option key={set.prefix} value={set.prefix}>{set.label}</option>)}</select>
            </label>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[{ name: "All bundled", description: "Verified bundled vectors", icons: [] }, ...ICON_BROWSE_CATEGORIES].map((category)=><button key={category.name} type="button" onClick={()=>{setIconBrowseCategory(category.name);setIconQuery("");setIconStart(0);setIconResults([]);}} aria-pressed={iconBrowseCategory===category.name} className={"rounded-full border px-2.5 py-1.5 text-[10px] font-semibold "+(iconBrowseCategory===category.name?"border-accent bg-accent text-white":"border-border text-fg hover:bg-surface-2")}>{category.name}</button>)}
            </div>
            <div className="mt-2 flex items-center justify-between text-[10px] text-muted"><span>{iconQuery.trim().length>=2?(iconLoading?"Searching…":visibleIconResults.length.toLocaleString()+" matching icons"):iconBrowseCategory+" · curated examples by style"}</span><span>Iconify · SVG</span></div>
            {iconError && <p role="status" className="mt-2 rounded-md bg-red-500/10 p-2 text-xs text-red-600">{iconError}</p>}
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {visibleIconResults.map((name)=><button key={name} type="button" onClick={()=>void chooseIcon(name)} title={"Add icon "+name} className={"min-w-0 rounded-lg border border-border p-1.5 text-left hover:border-accent hover:bg-surface-2 "+(selected?.iconName===name?"border-accent bg-accent/10":"")}>
                <StudioIconPreview name={name} className="mx-auto size-7" size={28} />
                <span className="mt-1 block truncate text-[9px] text-muted">{name}</span>
              </button>)}
            </div>
            {iconQuery.trim().length>=2 && iconResults.length<iconTotal && <button type="button" disabled={iconLoading} onClick={()=>setIconStart((current)=>current+32)} className="mt-3 w-full rounded-lg border border-border px-2 py-2 text-xs font-semibold text-fg disabled:opacity-50">{iconLoading?"Searching…":"Load more results"}</button>}
            {!visibleIconResults.length && !iconLoading && <p className="mt-3 text-xs text-muted">No icons match this filter. Choose All styles, another category, or search a broader term.</p>}
            <p className="mt-3 text-[10px] leading-4 text-muted">The quick picker covers common UI categories and outline, filled, rounded and platform icon sets. The full online catalogue remains searchable. Check each collection’s licence; <a className="underline underline-offset-2" href="https://iconify.design/docs/api/search.html" target="_blank" rel="noreferrer">Iconify supports set filters and paging</a>.</p>
          </div>}

          {!searchingToolkit && leftTab === "fonts" && !inline && <div className="mt-3">
            <h3 className="text-xs font-semibold text-fg">Find your font</h3>
            <p className="mt-1 text-[11px] leading-4 text-muted">See your words in each font. Tap a card to use it in your design.</p>
            <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-muted">
              <span>{fontCatalogLoading ? "Finding fonts…" : remoteFonts.length ? remoteFonts.length.toLocaleString() + " fonts to explore" : "Fonts ready to preview"}</span>
              {fontCatalogError && <button type="button" onClick={() => { fontCatalogRequested.current = false; setFontCatalogReload((value) => value + 1); }} className="font-semibold text-accent">Retry</button>}
            </div>
            {fontCatalogError && <p role="status" className="mt-2 rounded-md bg-red-500/10 p-2 text-[10px] text-red-600">Showing ready-to-use fonts. Connect to see more choices.</p>}
            <input aria-label="Search fonts" value={fontQuery} onChange={(event)=>setFontQuery(event.target.value)} placeholder="Search font families…" className={fieldClass()} />
            <div className="uxui-font-preview-controls">
              <Field label="Try your words"><input aria-label="Font preview text" maxLength={80} value={fontPreviewText} onChange={(event) => setFontPreviewText(event.target.value)} placeholder="Type a few words…" className={fieldClass()} /></Field>
              <button type="button" aria-pressed={animateFontPreviews} onClick={() => setAnimateFontPreviews((value) => !value)}>{animateFontPreviews ? "Pause previews" : "Play previews"}</button>
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {["All","Sans serif","Serif","Monospace","Display","Handwriting","System"].map((category)=><button key={category} type="button" onClick={()=>setFontCategory(category)} aria-pressed={fontCategory===category} className={"rounded-full border px-2 py-1 text-[10px] font-medium "+(fontCategory===category?"border-accent bg-accent text-white":"border-border text-fg")}>{category}</button>)}
            </div>
            {selected && <details className="uxui-font-more mt-3 rounded-lg border border-border p-2"><summary>More font options</summary><div>
              <div className="text-[10px] text-muted">Selected layer</div>
              <div className="mt-1 truncate text-sm font-semibold text-fg" style={{fontFamily:selected.fontFamily}}>{selected.fontFamily}</div>
              <div className="mt-1 text-xs text-muted" style={{fontFamily:selected.fontFamily}}>Aa Bb Cc 123 — The quick brown fox.</div>
              {selected.fontDataUrl && <p className="mt-2 text-[10px] font-medium text-emerald-600">Font asset embedded in this project.</p>}
              <label className="mt-3 block text-[10px] font-medium text-muted">Import local font (TTF, OTF, WOFF, WOFF2 · up to 4 MB)
                <input type="file" accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2" className="mt-1 block w-full text-[10px] text-muted" onChange={(event)=>{const file=event.target.files?.[0];if(!file)return;if(file.size>4*1024*1024){setNotice("Font files must be 4 MB or smaller.");event.target.value="";return;}const reader=new FileReader();reader.onload=()=>{if(typeof reader.result!=="string")return;const family=(file.name.replace(/\.[^.]+$/,"").replace(/[^a-zA-Z0-9 -]/g,"").trim()||"Imported Font")+" (local)";updateLayer(selected.id,{fontFamily:family,fontDataUrl:reader.result});setNotice("Imported "+file.name+" into this design. The font bytes are preserved in project JSON.");};reader.onerror=()=>setNotice("Could not read the font file.");reader.readAsDataURL(file);event.target.value="";}} />
              </label>
            </div></details>}
            <div className="mt-3 space-y-1.5">
              {filteredFonts.slice(0, fontVisibleCount).map((font)=>{
                const fontId=font.id || font.family.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
                const weights=font.weights?.length ? font.weights.join(" · ") : "300–900 where supplied";
                return <div key={font.family} className={"rounded-lg border p-2.5 "+(selected?.fontFamily===font.family?"border-accent bg-accent/10":"border-border")}>
                  <button type="button" onClick={() => void chooseFont(font)} className="block w-full text-left disabled:opacity-40">
                    <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-fg">{font.family}</span><span className="text-[9px] text-muted">{BUNDLED_STUDIO_FONTS[font.family] ? "Ready offline" : font.provider==="google"?"Google Fonts":"System"}</span></div>
                    <FontPreview family={font.family} provider={font.provider} className="mt-1 text-lg text-fg" sample={fontPreviewText || "Design systems that scale 012345"} animated={animateFontPreviews} />
                    <div title={"Available weights: " + weights} className="mt-1 text-[10px] text-muted">{font.category} · Tap to use</div>
                  </button>
                  {font.provider==="google" && <button type="button" disabled={!selected||fontDownloadId===fontId} onClick={()=>void downloadAndEmbedFont(font)} className="mt-2 rounded-md border border-border px-2 py-1.5 text-[10px] font-semibold text-fg hover:bg-surface-2 disabled:opacity-40">{fontDownloadId===fontId?"Downloading…":"Use this font offline"}</button>}
                </div>;
              })}
              {filteredFonts.length > fontVisibleCount && <button type="button" onClick={() => setFontVisibleCount((count) => count + 24)} className="uxui-toolkit-back">Show 24 more fonts · {filteredFonts.length.toLocaleString()} families</button>}
              {!filteredFonts.length && <p className="mt-3 text-xs text-muted">No font matched this filter.</p>}
            </div>
            <p className="mt-3 text-[10px] leading-4 text-muted">Font binaries are fetched when selected instead of shipping the entire multi-gigabyte font archive inside enV. Check each font licence before redistribution.</p>
          </div>}

          {!searchingToolkit && leftTab === "presets" && <div className="mt-3">
            <h3 className="text-xs font-semibold text-fg">Starter layouts</h3><p className="mt-1 text-[11px] leading-4 text-muted">Curated responsive starting points, then customise every layer.</p>
            <button type="button" onClick={() => presetImportInputRef.current?.click()} className="uxui-import-button mb-3 w-full justify-center"><FileJson size={14} /> Import preset / project JSON</button>
            <div className="uxui-preset-grid">{PRESETS.filter((preset) => !toolkitSearch.trim() || (preset.label + " " + preset.description).toLowerCase().includes(toolkitSearch.trim().toLowerCase())).map((preset) => <button key={preset.id} type="button" onClick={() => applyPreset(preset.id)} className="uxui-preset-card"><span className={"uxui-preset-preview uxui-preset-preview-" + preset.target + " uxui-preset-preview-" + preset.id} aria-hidden="true"><span className="uxui-preset-mockup-top"><i /><i /></span><span className="uxui-preset-mockup-hero" /><span className="uxui-preset-mockup-grid"><i /><i /><i /></span><span className="uxui-preset-mockup-bottom"><i /><i /><i /></span></span><span className="uxui-preset-copy"><strong>{preset.label}</strong><span>{preset.description}</span><span className="uxui-preset-target">{preset.target === "mobile" ? <Smartphone size={11} /> : preset.target === "tablet" ? <Tablet size={11} /> : <Monitor size={11} />}{preset.target} canvas <ArrowRight size={11} /></span></span></button>)}</div>
          </div>}

          {!searchingToolkit && leftTab === "tokens" && <div className="mt-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-fg"><Palette size={14} /> Design tokens</div>
            <p className="mt-1 text-[11px] leading-4 text-muted">Extracted from the current layers and included in the PDF, JSON and AI prompt.</p>
            <Field label="Artboard background"><input type="color" value={background} onChange={(event) => setBackground(event.target.value)} className="mt-2 h-9 w-full rounded border border-border bg-surface p-1" /></Field>
            <h4 className="mt-4 text-[11px] font-semibold text-muted">Named color tokens</h4>
            <div className="mt-2 space-y-2">
              {tokens.colors.map((token, index) => <div key={token.name} className="flex items-center gap-2"><input aria-label={token.name + " token color"} type="color" value={token.value} onChange={(event) => setTokens((old) => ({...old, colors: old.colors.map((item, i) => i === index ? {...item, value:event.target.value} : item)}))} className="size-8 rounded border border-border bg-surface p-0.5" /><span className="min-w-0 flex-1 truncate text-[11px] text-fg">{token.name}</span><button type="button" onClick={() => selected && updateLayer(selected.id, { color: token.value })} disabled={!selected} className="rounded border border-border px-2 py-1 text-[10px] text-fg disabled:opacity-40">Apply text</button><button type="button" onClick={() => selected && updateLayer(selected.id, { background: token.value })} disabled={!selected} className="rounded border border-border px-2 py-1 text-[10px] text-fg disabled:opacity-40">Apply fill</button></div>)}
            </div>
            <div className="mt-2 grid grid-cols-[minmax(0,1fr)_64px_auto] gap-1">
              <input aria-label="New token name" value={tokenNameDraft} onChange={(event) => setTokenNameDraft(event.target.value)} className={fieldClass()} placeholder="Token name" />
              <input aria-label="New token color" type="color" value={tokenValueDraft} onChange={(event) => setTokenValueDraft(event.target.value)} className="h-9 w-full rounded border border-border bg-surface p-1" />
              <button type="button" onClick={() => { const name=tokenNameDraft.trim().toLowerCase().replace(/[^a-z0-9-]+/g,"-"); if(name && !tokens.colors.some((item)=>item.name===name)) {setTokens((old)=>({...old,colors:[...old.colors,{name,value:tokenValueDraft}]}));setTokenNameDraft("brand");} }} className="rounded-lg bg-accent px-2 text-[11px] font-semibold text-white">Add</button>
            </div>
            <h4 className="mt-4 text-[11px] font-semibold text-muted">Typography tokens</h4>
            <div className="mt-2 space-y-1">{tokens.typography.map((token) => <button key={token.name} type="button" onClick={() => selected && updateLayer(selected.id, {fontFamily:token.fontFamily,fontSize:token.fontSize,fontWeight:token.fontWeight,lineHeight:token.lineHeight})} className="flex w-full items-center justify-between rounded-md border border-border px-2 py-2 text-left text-xs text-fg"><span>{token.name}</span><span>{token.fontSize}px / {token.fontWeight}</span></button>)}</div>
            <h4 className="mt-4 text-[11px] font-semibold text-muted">Spacing tokens</h4>
            <div className="mt-2 flex flex-wrap gap-1.5">{tokens.spacing.map((spacing) => <button key={spacing} type="button" onClick={() => selected && updateLayer(selected.id, {padding:spacing})} className="rounded-md border border-border px-2 py-1.5 text-[10px] text-fg">{spacing}px</button>)}</div>
            <Field label="Add spacing token (px)"><div className="mt-1 flex gap-2"><input aria-label="New spacing token" id="ux-spacing-token" type="number" min="1" max="256" defaultValue={20} className={fieldClass()} /><button type="button" onClick={() => { const input=document.getElementById("ux-spacing-token") as HTMLInputElement | null; const value=Number(input?.value); if(Number.isFinite(value)&&value>0&&value<=256) setTokens((old)=>({...old,spacing:Array.from(new Set([...old.spacing,Math.round(value)])).sort((a,b)=>a-b)})); }} className="rounded-lg border border-border px-3 text-xs text-fg">Add</button></div></Field>
            <h4 className="mt-4 text-[11px] font-semibold text-muted">Detected colors ({uniqueColors.length})</h4>
            <div className="mt-2 grid grid-cols-3 gap-2">{uniqueColors.map((color) => <div key={color} className="min-w-0"><div className="h-8 rounded-md border border-border" style={{ background: color }} /><span className="mt-1 block truncate text-[9px] text-muted">{color.toUpperCase()}</span></div>)}</div>
            <h4 className="mt-4 text-[11px] font-semibold text-muted">Typography</h4>
            <div className="mt-2 space-y-1">{Array.from(new Set(elements.map((item) => item.fontFamily))).map((font) => <div key={font} className="rounded-md border border-border px-2 py-1.5 text-xs text-fg">{font}</div>)}</div>
            <h4 className="mt-4 text-[11px] font-semibold text-muted">Spacing scale</h4>
            <p className="mt-1 text-xs leading-5 text-fg">{Array.from(new Set(elements.flatMap((item) => [item.padding, item.marginTop, item.marginRight, item.marginBottom, item.marginLeft]))).sort((a,b)=>a-b).join(" · ") || "No spacing values yet"} px</p>
          </div>}
          </div>
        </aside></div>); }

  return (
    <section
      ref={studioRootRef}
      aria-label="UX/UI Studio editor workspace"
      style={{ "--uxui-available-height": availableEditorHeight > 0 ? `${availableEditorHeight}px` : "calc(100dvh - 160px)" } as CSSProperties}
      className={"ux-ui-studio target-" + target + " min-w-0 " + (isExpanded ? "is-expanded" : "")}
    >
      <header className="uxui-topbar">
        <div className="uxui-fullscreen-brand" aria-label="enV brand">
          <Logo size="hero" className="uxui-fullscreen-logo" />
        </div>
        <div className="uxui-topbar-left">
          <button type="button" className="uxui-header-zoom" onClick={() => setZoom((value) => Math.max(50, value - 10))} aria-label="Zoom out" title="Zoom out" disabled={prototypePreview || zoom <= 50}><ZoomOut size={17} /></button>
          <div className="uxui-target-switch" role="group" aria-label="Preview device">
            <button type="button" aria-label="Mobile" onClick={() => changeTarget("mobile")} aria-pressed={target === "mobile"} className={target === "mobile" ? "is-active" : ""}><Smartphone size={17} /><span>Mobile</span></button>
            <button type="button" aria-label="Tablet" onClick={() => changeTarget("tablet")} aria-pressed={target === "tablet"} className={target === "tablet" ? "is-active" : ""}><Tablet size={17} /><span>Tablet</span></button>
            <button type="button" aria-label="Desktop" onClick={() => changeTarget("desktop")} aria-pressed={target === "desktop"} className={target === "desktop" ? "is-active" : ""}><Monitor size={17} /><span>Desktop</span></button>
          </div>
          <button type="button" className="uxui-header-zoom" onClick={() => setZoom((value) => Math.min(150, value + 10))} aria-label="Zoom in" title="Zoom in" disabled={prototypePreview || zoom >= 150}><ZoomIn size={17} /></button>
        </div>
        <div className="uxui-topbar-actions">
          <button type="button" aria-label="Export" title="Export design" onClick={() => { setShowInspector(false); setShowExportPanel((value) => !value); }} aria-expanded={showExportPanel} className="uxui-export-trigger"><Download size={17} /><span>Export</span></button>
          <button type="button" onClick={returnToProjects} className="uxui-projects-trigger" aria-label="Exit Studio" title="Exit Studio"><LogOut size={17} /><span>Exit</span></button>
        </div>
        {showExportPanel && <div className="uxui-export-menu" role="dialog" aria-label="Export design handoff">
          <div className="uxui-export-menu-title">Export your design</div>
          <button type="button" onClick={() => { void sendArtboardToGameStudio(); setShowExportPanel(false); }}><span><strong>Send to 3D</strong><small>Use this design in Artboard Studio</small></span></button>
          <button type="button" onClick={() => { void exportPdf(); setShowExportPanel(false); }} disabled={exporting || elements.length === 0}><Download size={15} /><span><strong>PDF handoff</strong><small>Mockup preview, design brief and exact specs</small></span></button>
          <button type="button" aria-label="All-device PDF handoff" onClick={() => { void exportPdf(true); setShowExportPanel(false); }} disabled={exporting || elements.length === 0}><Download size={15} /><span><strong>All-device PDF handoff</strong><small>Mobile, tablet and desktop previews in one PDF</small></span></button>
          <button type="button" onClick={() => { exportProject(); setShowExportPanel(false); }}><FileJson size={15} /><span><strong>Project JSON</strong><small>Editable layers, fonts, colors and AI prompt</small></span></button>
          <button type="button" aria-label="React TSX" onClick={() => { downloadText(sourceName(projectName) + "Design.tsx", generateReactProject(project), "text/typescript;charset=utf-8"); setShowExportPanel(false); }}><Type size={15} /><span><strong>React TSX</strong><small>Web implementation</small></span></button>
          <button type="button" onClick={() => { downloadText(sourceName(projectName) + "Design.kt", generateKotlinProject(project), "text/plain;charset=utf-8"); setShowExportPanel(false); }}><Smartphone size={15} /><span><strong>Kotlin</strong><small>Android implementation</small></span></button>
          <button type="button" onClick={() => { downloadText(sourceName(projectName) + "DesignView.swift", generateSwiftProject(project), "text/plain;charset=utf-8"); setShowExportPanel(false); }}><Tablet size={15} /><span><strong>SwiftUI</strong><small>iOS implementation</small></span></button>
          <button type="button" onClick={() => { downloadText(sourceName(projectName) + ".html", generateHtmlProject(project), "text/html;charset=utf-8"); setShowExportPanel(false); }}><FileOutput size={15} /><span><strong>HTML + CSS</strong><small>Portable browser preview</small></span></button>
        </div>}
      </header>

      {prototypePreview && <div className="uxui-prototype-toolbar" role="status" aria-live="polite">
        <span>Prototype preview · {screens.find((screen) => screen.id === activeScreenId)?.name || "Current screen"}</span>
        <div>
          <button type="button" onClick={backPrototypePreview} disabled={prototypeHistory.length === 0}>Back</button>
          <button type="button" onClick={stopPrototypePreview}>Exit preview</button>
        </div>
      </div>}
      <div className="uxui-workspace grid min-w-0 gap-3">
        {showToolsPanel && renderToolkit()}

        <main className="uxui-canvas-panel min-w-0 overflow-hidden">
          <div ref={canvasStageRef} className="uxui-canvas-stage" role="region" aria-label={projectName + " design canvas"} tabIndex={0}>
            <div className="uxui-device-positioner">
              <div
                className={"uxui-device-shell uxui-device-" + target}
                data-target={target}
                onPointerDown={(event) => { if (event.target === event.currentTarget) selectCanvas(); }}
                style={{
                  "--uxui-device-scale": deviceFrameScale,
                  "--uxui-device-display-width": deviceDisplayWidth + "px",
                  "--uxui-device-padding": `${deviceFrameDimensions.padding * deviceFrameScale}px`,
                  "--uxui-device-border": `${deviceFrameDimensions.border * deviceFrameScale}px`,
                  "--uxui-device-radius": `${deviceFrameDimensions.radius * deviceFrameScale}px`,
                  "--uxui-screen-radius": `${deviceFrameDimensions.screenRadius * deviceFrameScale}px`,
                  "--uxui-cutout-top": `${13 * deviceFrameScale}px`,
                  "--uxui-cutout-width": `${108 * deviceFrameScale}px`,
                  "--uxui-cutout-height": `${21 * deviceFrameScale}px`,
                } as CSSProperties}
              >
              <div className="uxui-device-cutout" aria-hidden="true" />
              <svg ref={artboardRef} xmlns="http://www.w3.org/2000/svg" width={board.width} height={board.height} viewBox={"0 0 " + board.width + " " + board.height}
                style={{ width: deviceDisplayWidth + "px", maxWidth: "none", maxHeight: "none", height: "auto", display: "block", flex: "0 0 auto", touchAction: "none", background }} role="group" aria-label={projectName + " design artboard"} onPointerDown={onArtboardPointerDown} onPointerMove={movePointer} onPointerUp={() => { dragRef.current = null; resizeRef.current = null; }} onPointerCancel={() => { dragRef.current = null; resizeRef.current = null; }}>
                {customFonts.length > 0 && <defs><style>{Array.from(new Map(customFonts.filter(layer => layer.fontDataUrl.startsWith("data:")).map(layer => [layer.fontFamily, layer])).values()).map(layer => "@font-face{font-family:" + JSON.stringify(layer.fontFamily) + ";src:url(" + JSON.stringify(layer.fontDataUrl) + ");font-weight:" + studioFontWeightRange(layer.fontDataUrl) + ";font-display:block;}").join("\n")}</style></defs>}
                <rect width={board.width} height={board.height} fill={background} role="button" tabIndex={prototypePreview ? -1 : 0} aria-label="Select canvas background" onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectCanvas(); } }} />
                {showGrid && <defs><pattern id="ux-grid" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M 8 0 L 0 0 0 8" fill="none" stroke="#94A3B8" strokeWidth="0.55" opacity="0.35" /></pattern></defs>}
                {showGrid && <rect data-editor-only="true" width={board.width} height={board.height} fill="url(#ux-grid)" pointerEvents="none" />}
                {[...elements].filter((layer) => !layer.hidden && layer.display !== "none" && (!layer.visibleOn || layer.visibleOn.includes(target))).sort((a, b) => (a.zIndex ?? 1) - (b.zIndex ?? 1)).map((layer) => {
                  const boxFill = layer.background === "transparent" ? "none" : layer.background;
                  const stroke = layer.borderWidth > 0 ? layer.borderColor : "none";
                  const baseBox = (round = layer.radius) => <path d={roundedRectanglePath({ ...layer, radius: round }, layer.x, layer.y)} fill={boxFill} stroke={stroke} strokeWidth={layer.borderWidth} strokeDasharray={shapeStrokeDasharray(layer)} strokeLinecap={layer.borderStyle === "dotted" ? "round" : undefined} />;
                  const shadow = layer.shadow ? "0 3px 10px #0F172A24" : undefined;
                  const style: CSSProperties = { filter: shadow ? "drop-shadow(0px 3px 6px #0F172A22)" : undefined, opacity: layer.opacity, cursor: editTool === "chroma" && keyPicking && layer.id === selectedId ? "pointer" : prototypePreview ? (layer.prototypeTargetScreenId && screens.some((screen) => screen.id === layer.prototypeTargetScreenId) ? "pointer" : "not-allowed") : layer.cursor || "default", display: layer.display === "none" ? "none" : undefined };
                  return <g key={layer.id} data-layer-id={layer.id} style={style} transform={layer.rotation ? "rotate(" + layer.rotation + " " + (layer.x + layer.width / 2) + " " + (layer.y + layer.height / 2) + ")" : undefined}>
                    <rect x={layer.x} y={layer.y} width={layer.width} height={layer.height} fill="transparent" pointerEvents="all" />
                    {layer.kind === "divider" ? <line x1={layer.x} y1={layer.y} x2={layer.x + layer.width} y2={layer.y + layer.height} stroke={layer.background === "transparent" ? "#CBD5E1" : layer.background} strokeWidth={Math.max(1, layer.borderWidth || layer.height)} /> : null}
                    {["triangle","diamond","hexagon","star"].includes(layer.kind) ? <polygon
                      points={shapePoints(layer.kind,layer.x,layer.y,layer.width,layer.height)}
                      fill={boxFill==="none"?"#DBEAFE":boxFill} stroke={stroke} strokeWidth={layer.borderWidth}
                      strokeLinejoin="round" /> : null}
                    {layer.kind === "line" ? <line x1={layer.x} y1={layer.y+layer.height/2} x2={layer.x+layer.width} y2={layer.y+layer.height/2} stroke={layer.background==="transparent"?"#64748B":layer.background} strokeWidth={Math.max(1,layer.borderWidth||layer.height)} strokeLinecap="round" /> : null}
                    {layer.kind === "ellipse" || layer.kind === "avatar" ? <ellipse cx={layer.x + layer.width / 2} cy={layer.y + layer.height / 2} rx={layer.width / 2} ry={layer.height / 2} fill={boxFill === "none" ? "#DBEAFE" : boxFill} stroke={stroke} strokeWidth={layer.borderWidth} /> : null}
                    {layer.kind === "checkbox" ? <><rect x={layer.x} y={layer.y} width={layer.width} height={layer.height} rx={layer.radius} fill={boxFill === "none" ? "#FFFFFF" : boxFill} stroke={layer.borderColor} strokeWidth={Math.max(1, layer.borderWidth)} /><path d={"M " + (layer.x + 5) + " " + (layer.y + 12) + " l 4 4 l 9 -10"} fill="none" stroke={layer.color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></> : null}
                    {layer.kind === "radio" ? <><circle cx={layer.x + layer.width / 2} cy={layer.y + layer.height / 2} r={Math.min(layer.width, layer.height) / 2 - 1} fill="#FFFFFF" stroke={layer.borderColor} strokeWidth={Math.max(1, layer.borderWidth)} /><circle cx={layer.x + layer.width / 2} cy={layer.y + layer.height / 2} r={Math.min(layer.width, layer.height) / 4} fill={layer.color} /></> : null}
                    {layer.kind === "switch" || layer.kind === "toggle" ? <><rect x={layer.x} y={layer.y} width={layer.width} height={layer.height} rx={layer.height / 2} fill={boxFill === "none" ? "#2563EB" : boxFill} /><circle cx={layer.x + layer.width - layer.height / 2} cy={layer.y + layer.height / 2} r={layer.height / 2 - 3} fill="#FFFFFF" /></> : null}
                    {layer.kind === "progress" ? <><rect x={layer.x} y={layer.y} width={layer.width} height={layer.height} rx={layer.radius} fill={boxFill === "none" ? "#E5E7EB" : boxFill} /><rect x={layer.x} y={layer.y} width={layer.width * 0.72} height={layer.height} rx={layer.radius} fill={layer.color} /></> : null}
                    {layer.kind === "slider" ? <><rect x={layer.x} y={layer.y + layer.height / 2 - 2} width={layer.width} height={4} rx={2} fill={boxFill === "none" ? "#E5E7EB" : boxFill} /><rect x={layer.x} y={layer.y + layer.height / 2 - 2} width={layer.width * 0.62} height={4} rx={2} fill={layer.color} /><circle cx={layer.x + layer.width * 0.62} cy={layer.y + layer.height / 2} r={7} fill={layer.color} /></> : null}
                    {["text", "icon", "divider", "ellipse", "avatar", "checkbox", "radio", "switch", "toggle", "progress", "slider", "triangle", "diamond", "hexagon", "star", "line"].includes(layer.kind) ? null : baseBox()}
                    {layer.kind === "chart" ? (() => {
                      const chart = parseUxUiStudioChartData(layer.text);
                      const plotLeft = layer.x + layer.padding + 4;
                      const plotRight = layer.x + layer.width - layer.padding - 4;
                      const plotTop = layer.y + layer.padding + Math.min(22, layer.fontSize + 6);
                      const plotBottom = layer.y + layer.height - layer.padding - 17;
                      const plotHeight = Math.max(4, plotBottom - plotTop);
                      const plotWidth = Math.max(1, plotRight - plotLeft);
                      const maxValue = Math.max(1, ...chart.points.map((point) => point.value));
                      const slotWidth = plotWidth / Math.max(1, chart.points.length);
                      const labelSize = Math.max(5, Math.min(9, layer.fontSize * 0.64));
                      return <g role="img" aria-label={"Chart: " + chart.title + (chart.points.length ? ". " + chart.points.map((point) => point.label + " " + point.value).join(", ") : ". No valid data rows.")}>
                        <text x={layer.x + layer.padding} y={layer.y + layer.padding + Math.min(18, layer.fontSize + 3)} fontSize={Math.min(13, layer.fontSize)} fontWeight={layer.fontWeight} fill={layer.color}>{chart.title}</text>
                        {chart.points.length > 0 ? <>
                          {[0,1,2,3].map((grid) => <line key={"grid-"+grid} x1={plotLeft} y1={plotTop + plotHeight * grid / 3} x2={plotRight} y2={plotTop + plotHeight * grid / 3} stroke="#E5E7EB" strokeWidth="1" />)}
                          {chart.points.map((point, index) => {
                            const barHeight = plotHeight * point.value / maxValue;
                            const barWidth = Math.max(2, Math.min(26, slotWidth * 0.58));
                            const barX = plotLeft + index * slotWidth + (slotWidth - barWidth) / 2;
                            return <g key={point.label + "-" + index}>
                              <rect x={barX} y={plotBottom - barHeight} width={barWidth} height={barHeight} rx="3" fill={layer.color} opacity={index === chart.points.length - 1 ? 1 : 0.78} />
                              <text x={plotLeft + index * slotWidth + slotWidth / 2} y={Math.max(plotTop + 7, plotBottom - barHeight - 3)} fontSize={labelSize} fill={layer.color} textAnchor="middle">{point.value}</text>
                              <text x={plotLeft + index * slotWidth + slotWidth / 2} y={plotBottom + 12} fontSize={labelSize} fill={layer.color} textAnchor="middle">{point.label.slice(0, 8)}</text>
                            </g>;
                          })}
                        </> : <text x={layer.x + layer.width/2} y={plotTop + plotHeight/2} fontSize={labelSize} fill={layer.color} textAnchor="middle">Enter data as Label: value</text>}
                        {chart.invalidRows > 0 && <text x={layer.x + layer.width - layer.padding} y={layer.y + layer.height - 3} fontSize={Math.max(5, labelSize - 1)} fill="#B45309" textAnchor="end">{chart.invalidRows} invalid row(s)</text>}
                      </g>;
                    })() : null}
                    {layer.kind === "image" ? layer.imageDataUrl ? <image href={layer.imageDataUrl} x={layer.x} y={layer.y} width={layer.width} height={layer.height} preserveAspectRatio="xMidYMid slice" /> : <><path d={"M " + (layer.x + layer.width * 0.18) + " " + (layer.y + layer.height * 0.76) + " l " + (layer.width * 0.2 * -1) + " 0 l " + (layer.width * 0.2) + " -" + (layer.height * 0.27) + " l " + (layer.width * 0.16) + " " + (layer.height * 0.16) + " l " + (layer.width * 0.16 * -1) + " " + (layer.height * 0.11) + " l " + (layer.width * 0.22) + " -" + (layer.height * 0.33) + " l " + (layer.width * 0.18) + " " + (layer.height * 0.33)} fill="none" stroke="#94A3B8" strokeWidth="2" /><text x={layer.x + layer.width / 2} y={layer.y + layer.height - 10} fontSize="11" fill="#64748B" textAnchor="middle">{layer.text}</text></> : null}
                    {layer.kind === "icon" ? <svg x={layer.x + (layer.componentKey === "merged-vector" ? 0 : 2)} y={layer.y + (layer.componentKey === "merged-vector" ? 0 : 2)} width={Math.max(1, layer.width - (layer.componentKey === "merged-vector" ? 0 : 4))} height={Math.max(1, layer.height - (layer.componentKey === "merged-vector" ? 0 : 4))} viewBox={layer.iconViewBox || "0 0 24 24"} color={layer.color} fill="currentColor" aria-label={layer.iconName || "icon"}><g dangerouslySetInnerHTML={{ __html: layer.iconSvg || '<path d="M12 3l9 8h-3v9h-5v-6h-3v6H5v-9H3z" fill="currentColor"/>' }} /></svg> : null}
                    {["text", "button", "card", "input", "navbar", "tabbar", "row", "avatar", "badge", "dropdown", "search", "textarea", "table", "modal", "breadcrumb", "tooltip", "list", "video", "logo", "tabs", "menu"].includes(layer.kind) ? layerTextSvg(layer, layer.x, layer.y, layer.width) : null}
                    {selectedIds.includes(layer.id) && <rect data-editor-only="true" x={layer.x - 1.5} y={layer.y - 1.5} width={Math.max(1, layer.width + 3)} height={Math.max(1, layer.height + 3)} fill="none" stroke="var(--color-accent)" strokeWidth="1.5" strokeDasharray="5 3" pointerEvents="none" />}
                    {selectedId === layer.id && !prototypePreview && !layer.locked && !(editTool === "chroma" && keyPicking) && <g data-editor-only="true" role="button" tabIndex={0} aria-label="Drag to resize selected element" className="uxui-resize-handle"
                      onPointerDown={(event) => { event.preventDefault(); event.stopPropagation(); checkpoint(); dragRef.current = null; resizeRef.current = { id: layer.id, x: layer.x, y: layer.y, width: layer.width, height: layer.height, pointerX: event.clientX, pointerY: event.clientY, rotation: layer.rotation || 0, fontSize: TEXT_LAYER_KINDS.includes(layer.kind) ? layer.fontSize : undefined }; artboardRef.current?.setPointerCapture(event.pointerId); }}
                      onKeyDown={(event) => { if (["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(event.key)) { event.preventDefault(); updateLayer(layer.id, { width: Math.max(12, layer.width + (event.key === "ArrowRight" ? 4 : event.key === "ArrowLeft" ? -4 : 0)), height: Math.max(12, layer.height + (event.key === "ArrowDown" ? 4 : event.key === "ArrowUp" ? -4 : 0)) }); } }}>
                      <circle cx={layer.x + layer.width} cy={layer.y + layer.height} r={22 * board.width / Math.max(1, deviceDisplayWidth)} fill="transparent" />
                      <circle cx={layer.x + layer.width} cy={layer.y + layer.height} r={7 * board.width / Math.max(1, deviceDisplayWidth)} fill="white" stroke="black" strokeWidth={1.5 * board.width / Math.max(1, deviceDisplayWidth)} />
                    </g>}
                  </g>;
                })}
              </svg>
              <div className="uxui-device-neck" aria-hidden="true" /><div className="uxui-device-base" aria-hidden="true" />
              </div>
            </div>
          </div>
          <div className="uxui-bottom-toolbar">
            <div className="uxui-bottom-group">
              <button type="button" onClick={startPrototypePreview} disabled={!hasPrototypeLinks || prototypePreview} aria-label="Preview connected screen flow" title="Preview connected screen flow"><LayoutTemplate size={20} /></button>
              <button type="button" onClick={() => setShowGrid((value) => !value)} aria-pressed={showGrid} aria-label="Toggle alignment grid" title="Alignment grid" className={showGrid ? "is-active" : ""}><Grid2X2 size={20} /></button>
              <button type="button" onClick={() => { addLayer("text"); setEditTool("text"); }} aria-label="Add text" title="Add text"><Type size={20} /></button>
              <button type="button" onClick={undoLayout} disabled={!undoStack.length} aria-label="Undo" title="Undo"><Undo2 size={22} /></button>
              <button type="button" onClick={redoLayout} disabled={!redoStack.length} aria-label="Redo" title="Redo"><Redo2 size={22} /></button>
            </div>
            <button type="button" className="uxui-add-button" onClick={openToolkitHome} aria-expanded={showToolsPanel} aria-label="Add elements" title="Add elements"><Plus size={25} strokeWidth={1.7} aria-hidden="true" /></button>
            <div className="uxui-bottom-group">
              <button type="button" onClick={() => { setShowInspector((value) => !value); setShowMoreLayers(true); }} aria-label="App screens and layers" aria-expanded={showInspector} title="App screens" className={showInspector ? "is-active" : ""}><LayoutTemplate size={20} /></button>
              <button type="button" onClick={toggleExpandedPreview} aria-label={isExpanded ? "Exit full-screen studio" : "Expand studio to full screen"} title={isExpanded ? "Exit full screen" : "Full-screen studio"}>{isExpanded ? <Minimize2 size={20} /> : <Maximize2 size={20} />}</button>
            </div>
          </div>
          {selected && !prototypePreview && <div className="uxui-selection-bar" role="group" aria-label="Selected item">
            <span>{selectedIds.length > 1 ? selectedIds.length + " selected" : selected.name || "Selected item"}</span>
            {selectedIds.length > 1 && <button type="button" onClick={mergeSelectedIcons} aria-label="Merge icons">Merge</button>}
            <button type="button" onClick={deleteSelected} aria-label="Delete selected item"><Trash2 size={16} />Delete</button>
            <button type="button" onClick={finishSelection} aria-label="Done editing selected item"><Check size={17} />Done</button>
          </div>}
          {!prototypePreview && (selected || canvasSelected || inlineToolkit) && <div className="uxui-edit-tray" data-tool={editTool} aria-label="Editing controls">
            {editTool !== "move" && <div className="uxui-edit-tray-heading"><button type="button" onClick={closeToolkit} aria-label="Back to movement controls"><ArrowLeft size={18} /></button><strong>{editTool === "library" ? STUDIO_TOOLKITS.find(item => item.id === activeToolkitId)?.name : editTool === "lookup" ? "Look closer · choose a layer" : editTool === "cutout" ? "Image cutout" : editTool === "canvas" ? "Canvas" : editTool.charAt(0).toUpperCase() + editTool.slice(1)}</strong><button type="button" onClick={closeToolkit}>Close</button></div>}
            {selected && editTool === "move" && !prototypePreview && <div className="uxui-mobile-controls" key={selected.id} aria-label="Selected element movement and transform controls">
            <div className="uxui-gamepad" role="group" aria-label="Move selected element">
              <span className="uxui-gamepad-label">Move</span>
              <StudioRepeatButton begin={checkpoint} className="uxui-pad-up" aria-label="Move element up 8 pixels" action={() => holdUpdate(selected.id, { y: Math.max(0, selected.y - 8) })}><ArrowUp size={19} /></StudioRepeatButton>
              <StudioRepeatButton begin={checkpoint} className="uxui-pad-left" aria-label="Move element left 8 pixels" action={() => holdUpdate(selected.id, { x: Math.max(0, selected.x - 8) })}><ArrowLeft size={19} /></StudioRepeatButton>
              <StudioRepeatButton begin={checkpoint} className="uxui-pad-center" aria-label="Center selected element" action={() => holdUpdate(selected.id, { x: Math.max(0, Math.round((board.width - selected.width) / 2)), y: Math.max(0, Math.round((board.height - selected.height) / 2)) })}>•</StudioRepeatButton>
              <StudioRepeatButton begin={checkpoint} className="uxui-pad-right" aria-label="Move element right 8 pixels" action={() => holdUpdate(selected.id, { x: Math.min(Math.max(0, board.width - selected.width), selected.x + 8) })}><ArrowRight size={19} /></StudioRepeatButton>
              <StudioRepeatButton begin={checkpoint} className="uxui-pad-down" aria-label="Move element down 8 pixels" action={() => holdUpdate(selected.id, { y: Math.min(Math.max(0, board.height - selected.height), selected.y + 8) })}><ArrowDown size={19} /></StudioRepeatButton>
            </div>
            <div className="uxui-gamepad uxui-gamepad-transform" role="group" aria-label={selected.kind === "icon" ? "Icon transform controls" : "Selected element transform controls"}>
              <span className="uxui-gamepad-label">{selected.kind === "icon" ? "Icon" : "Adjust"}</span>
              <StudioRepeatButton begin={checkpoint} className="uxui-pad-up" aria-label="Increase element size 10 percent" action={() => holdUpdate(selected.id, { width: Math.max(12, Math.min(board.width - selected.x, Math.round(selected.width * 1.1))), height: Math.max(12, Math.min(board.height - selected.y, Math.round(selected.height * 1.1))), ...(selectedHasText ? { fontSize: Math.max(1, Math.round(selected.fontSize * 1.1)) } : {}) })}><ZoomIn size={18} /></StudioRepeatButton>
              <StudioRepeatButton begin={checkpoint} className="uxui-pad-left" aria-label="Rotate element left 15 degrees" action={() => holdUpdate(selected.id, { rotation: (((selected.rotation || 0) - 15 + 360) % 360) })}><RotateCw size={17} className="uxui-rotate-back" /></StudioRepeatButton>
              <StudioRepeatButton begin={checkpoint} className="uxui-pad-center" aria-label="Reset element rotation" action={() => holdUpdate(selected.id, { rotation: 0 })}>0°</StudioRepeatButton>
              <StudioRepeatButton begin={checkpoint} className="uxui-pad-right" aria-label="Rotate element right 15 degrees" action={() => holdUpdate(selected.id, { rotation: (((selected.rotation || 0) + 15) % 360) })}><RotateCw size={17} /></StudioRepeatButton>
              <StudioRepeatButton begin={checkpoint} className="uxui-pad-down" aria-label="Decrease element size 10 percent" action={() => holdUpdate(selected.id, { width: Math.max(12, Math.round(selected.width * 0.9)), height: Math.max(12, Math.round(selected.height * 0.9)), ...(selectedHasText ? { fontSize: Math.max(1, Math.round(selected.fontSize * 0.9)) } : {}) })}><ZoomOut size={18} /></StudioRepeatButton>
            </div>
          </div>}
{!prototypePreview && (selected || canvasSelected) && editTool !== "move" && editTool !== "library" && editTool !== "lookup" && editTool !== "cutout" && editTool !== "chroma" && <section className="uxui-style-dock" aria-label={selected ? "Selected element styling" : "Canvas styling"}>
            <div className="uxui-style-dock-heading"><strong>{selected ? selected.name + " · Style" : "Canvas · Style"}</strong><button type="button" onClick={() => { setShowInspector(true); setInspectorTab("design"); }} aria-label="Open all styling properties">More <ArrowRight size={14} /></button></div>
            {selected ? <>
              <p className="uxui-drag-hint">Drag to move · Pull the corner to resize</p><div className="uxui-inline-effect-choices">{[{name:"Flat",patch:{shadow:false,borderWidth:0,opacity:1}},{name:"Shadow",patch:{shadow:true}},{name:"Outline",patch:{borderWidth:2,borderColor:selected.color}},{name:"Faded",patch:{opacity:.5}}].map(effect => <button type="button" key={effect.name} onClick={() => updateLayer(selected.id,effect.patch)}><span style={{border:"2px solid currentColor",borderRadius:8,boxShadow:effect.name === "Shadow"?"3px 4px 0 #888":undefined,opacity:effect.name === "Faded"?.5:1}}/>{effect.name}</button>)}</div>{selected.kind === "image" && <div className="uxui-resample-actions"><span>Image pixels</span>{[256,512,1024].map(size => <button type="button" key={size} disabled={imageBusy} onClick={() => void processImage("resize",size)}>{size}px</button>)}</div>}
              <div className="uxui-shape-choices" role="group" aria-label="Quick shape style">
                {[{ name: "Square", radius: 0 }, { name: "Soft", radius: Math.min(14, Math.floor(Math.min(selected.width, selected.height) / 4)) }, { name: "Round", radius: Math.floor(Math.min(selected.width, selected.height) / 2) }].map((shape) => <button key={shape.name} type="button" aria-pressed={selected.radius === shape.radius} onClick={() => updateLayer(selected.id, { radius: shape.radius })}><span aria-hidden="true" style={{ borderRadius: shape.name === "Round" ? 99 : shape.name === "Soft" ? 7 : 0 }} /><strong>{shape.name}</strong></button>)}
              </div>
              <div className="uxui-inline-fields uxui-visual-controls" key={selected.id}>
                <Field label="Fill"><input type="color" aria-label="Selected fill color" value={/^#[0-9a-f]{6}$/i.test(selected.background) ? selected.background : "#FFFFFF"} onChange={(event) => updateLayer(selected.id, { background: event.target.value })} /></Field>
                <Field label={selected.kind === "icon" ? "Icon color" : "Text color"}><input type="color" aria-label="Selected content color" value={/^#[0-9a-f]{6}$/i.test(selected.color) ? selected.color : "#111827"} onChange={(event) => updateLayer(selected.id, { color: event.target.value })} /></Field>
                {selectedHasText && <StudioFader label="Text size" name="Selected font size" min={8} max={Math.max(160, selected.fontSize)} value={selected.fontSize} begin={checkpoint} change={next => updateLayer(selected.id, { fontSize: next }, false)} />}
                <StudioFader label={selectedHasText ? "Box width" : "Size"} name={selectedHasText ? "Selected box width" : "Selected size"} min={12} max={Math.max(12, board.width - selected.x)} value={selected.width} begin={checkpoint} change={next => { const width = next; updateLayer(selected.id, { width, height: Math.max(12, Math.round(selected.height * width / Math.max(1, selected.width))) }, false); }} />
                <StudioFader label="Turn" name="Selected rotation" min={-180} max={180} value={((selected.rotation || 0) + 540) % 360 - 180} begin={checkpoint} change={next => updateLayer(selected.id, { rotation: next }, false)} />
                <StudioFader label="Roundness" name="Selected corner radius" min={0} max={Math.max(selected.radius, Math.ceil(Math.min(selected.width, selected.height) / 2))} value={selected.radius} begin={checkpoint} change={next => updateLayer(selected.id, { radius: next }, false)} />
                <StudioFader label="Border" name="Selected border width" min={0} max={20} value={selected.borderWidth} begin={checkpoint} change={next => updateLayer(selected.id, { borderWidth: next }, false)} />
                <StudioFader label="Visibility" name="Selected opacity" min={0} max={1} value={selected.opacity} step={0.05} begin={checkpoint} change={next => updateLayer(selected.id, { opacity: next }, false)} />

              </div>
              {selectedHasText && ["text", "more"].includes(editTool) && <StudioTextStyle layer={selected} begin={checkpoint} change={patch => updateLayer(selected.id, patch, false)} />}
              {["shape", "more"].includes(editTool) && <><StudioShapeStyle layer={selected} change={patch => updateLayer(selected.id, patch)} /><button type="button" className="uxui-add-shape" onClick={() => { setLeftTab("shapes"); setToolkitSearch(""); setShowToolsPanel(true); }}>Add another shape</button></>}
              {selectedHasText && <div className="uxui-inline-fields uxui-inline-text-fields"><Field label={selected.kind === "chart" ? "Chart title and values" : "Your words"}><textarea aria-label="Selected text content" rows={selected.kind === "chart" ? 4 : 2} value={selected.text} onChange={(event) => updateLayer(selected.id, { text: event.target.value })} /></Field><button type="button" onClick={() => { openToolkit("typography"); setShowToolsPanel(true); }}>Choose font</button></div>}
              {editTool === "more" && <div className="uxui-inline-fields"><Field label="Name"><input aria-label="Selected layer name" value={selected.name} onChange={event => updateLayer(selected.id, { name: event.target.value })} /></Field><Field label="Padding"><input aria-label="Selected padding" type="number" min="0" value={selected.padding} onChange={event => updateLayer(selected.id, { padding: Math.max(0, Number(event.target.value) || 0) })} /></Field></div>}
              <details className="uxui-exact-options" open={editTool === "more"}><summary>More options</summary><div className="uxui-inline-fields"><Field label="X"><input type="number" aria-label="Selected X" min="0" value={selected.x} onChange={event=>updateLayer(selected.id,{x:Math.max(0,Number(event.target.value)||0)})}/></Field><Field label="Y"><input type="number" aria-label="Selected Y" min="0" value={selected.y} onChange={event=>updateLayer(selected.id,{y:Math.max(0,Number(event.target.value)||0)})}/></Field><Field label="Width"><input type="number" aria-label="Selected width" min="1" value={selected.width} onChange={(event) => updateLayer(selected.id, { width: Math.max(1, Number(event.target.value) || 1) })} /></Field><Field label="Height"><input type="number" aria-label="Selected height" min="1" value={selected.height} onChange={(event) => updateLayer(selected.id, { height: Math.max(1, Number(event.target.value) || 1) })} /></Field><Field label="Border color"><input type="color" aria-label="Selected border color" value={/^#[0-9a-f]{6}$/i.test(selected.borderColor) ? selected.borderColor : "#CCCCCC"} onChange={(event) => updateLayer(selected.id, { borderColor: event.target.value })} /></Field></div></details>
              <div className="uxui-inline-actions"><label><input type="checkbox" aria-label="Selected drop shadow" checked={selected.shadow} onChange={(event) => updateLayer(selected.id, { shadow: event.target.checked })} /> Soft shadow</label><button type="button" onClick={() => updateLayer(selected.id, { background: "transparent" })}>No fill</button><button type="button" onClick={() => { openToolkit("motion"); setShowToolsPanel(true); }}>Motion</button><button type="button" onClick={duplicateSelected}>Duplicate</button><button type="button" onClick={() => updateLayer(selected.id, { hidden: !selected.hidden })}>{selected.hidden ? "Show" : "Hide"}</button><button type="button" onClick={deleteSelected}>Delete</button>{selectedIds.length > 1 && <button type="button" onClick={groupSelectedLayers}>Group selection</button>}{selected.groupId && <button type="button" onClick={ungroupSelectedLayers}>Ungroup</button>}</div>
            </> : <>
              <div className="uxui-inline-fields"><Field label="Background"><input type="color" aria-label="Canvas background color" value={/^#[0-9a-f]{6}$/i.test(background) ? background : "#FFFFFF"} onChange={(event) => setBackground(event.target.value)} /></Field><Field label="Canvas width"><input type="number" aria-label="Canvas width" min="160" max="4096" value={board.width} onChange={(event) => { setCustomWidth(Math.min(4096, Math.max(160, Number(event.target.value) || 160))); setCustomHeight(board.height); setCustomArtboard(true); }} /></Field><Field label="Canvas height"><input type="number" aria-label="Canvas height" min="240" max="4096" value={board.height} onChange={(event) => { setCustomHeight(Math.min(4096, Math.max(240, Number(event.target.value) || 240))); setCustomWidth(board.width); setCustomArtboard(true); }} /></Field><label className="uxui-inline-toggle"><input type="checkbox" checked={showGrid} onChange={(event) => setShowGrid(event.target.checked)} /> Alignment grid</label></div>
              <div className="uxui-context-swatches">{SWATCHES.map((color) => <button type="button" key={color} aria-label={"Set canvas background " + color} style={{ background: color }} onClick={() => setBackground(color)} />)}</div>
              <div className="uxui-inline-actions"><button type="button" onClick={() => quickImageInputRef.current?.click()}>Add background image layer</button><button type="button" onClick={() => { setCustomArtboard(false); }}>Use device dimensions</button></div>
            </>}
          </section>}
            {editTool === "lookup" && <div className="uxui-layer-lookup" aria-label="Layer lookup">
              {selected && <div className="uxui-detail-preview" aria-label="Magnified selected item">{selected.kind === "icon" ? <svg viewBox={selected.iconViewBox || "0 0 24 24"} style={{ color: selected.color }} dangerouslySetInnerHTML={{ __html: sanitizeIconMarkup("<svg>" + selected.iconSvg + "</svg>").body }} /> : selected.imageDataUrl ? <img src={selected.imageDataUrl} alt={selected.name} /> : <span style={{ color: selected.color }}>{selected.text || selected.name}</span>}</div>}
              <div className="uxui-layer-finder">{elements.filter(item => !item.hidden).map(item => <button type="button" key={item.id} aria-pressed={selectedId === item.id} onClick={() => selectLayer(item.id)}><span>{item.kind === "icon" ? <svg viewBox={item.iconViewBox || "0 0 24 24"} dangerouslySetInnerHTML={{ __html: sanitizeIconMarkup("<svg>" + item.iconSvg + "</svg>").body }} /> : item.imageDataUrl ? <img src={item.imageDataUrl} alt="" /> : item.text.slice(0, 3) || "□"}</span><strong>{item.name}</strong></button>)}</div>
            </div>}
            {selected?.kind === "image" && ["cutout", "chroma"].includes(editTool) && <div className="uxui-image-actions uxui-key-controls">
              <p>{editTool === "chroma" ? "Remove a chosen color, including green or blue screens." : "Remove solid background colors from the edges."} Each application starts from your original. Use Erase / Restore to repair complex backgrounds.</p>
              {editTool === "chroma" && <StudioChromaPicker key={selected.id} source={selected.imageOriginalDataUrl || selected.imageDataUrl} color={keyColor} picking={keyPicking} onPicking={setKeyPicking} onColor={color => { keySampleRequest.current++; setKeyColor(color); setKeyPicking(false); }} />}
              {editTool === "chroma" && <label>Key color<input aria-label="Chroma key color" type="color" value={keyColor} onChange={event => setKeyColor(event.target.value)} /></label>}
              <StudioFader label="Tolerance" name="Background tolerance" min={0} max={255} value={cutoutStrength} begin={() => {}} change={setCutoutStrength} />
              <StudioFader label="Softness" name="Background softness" min={0} max={100} value={keySoftness} begin={() => {}} change={setKeySoftness} />
              {editTool === "chroma" && <StudioFader label="Spill" name="Chroma spill suppression" min={0} max={1} step={.05} value={keySpill} begin={() => {}} change={setKeySpill} />}
              <label>Remove<select aria-label="Background matching mode" value={cutoutMode} onChange={event => setCutoutMode(event.target.value as "edge" | "global")}><option value="edge">Connected to edges</option><option value="global">All matching colors</option></select></label>
              <button type="button" disabled={imageBusy} onClick={() => void processImage(editTool === "chroma" ? "chroma" : "cutout")}>{imageBusy ? "Working…" : editTool === "chroma" ? "Apply chroma key" : "Remove background"}</button>
              <button type="button" disabled={imageBusy} onClick={() => setRepairImageId(selected.id)}>Erase / Restore</button>
              <button type="button" disabled={imageBusy || !selected.imageOriginalDataUrl} onClick={() => updateLayer(selected.id, { imageDataUrl: selected.imageOriginalDataUrl })}>Restore original</button>
            </div>}
            {inlineToolkit && renderToolkit(true)}
          </div>}
          {multiSelectMode && !prototypePreview && <section className="uxui-merge-picker" aria-label="Merge layer selection">
            <strong>{selectedIds.length} layers selected</strong><p>Tap icons or shapes to select them. Merging keeps their colors and positions. Undo restores the separate layers.</p>
            <div>{elements.filter(layer => !layer.hidden && layer.display !== "none").map(layer => <label key={layer.id}><input type="checkbox" aria-label={"Select for merge: " + layer.name} checked={selectedIds.includes(layer.id)} disabled={!selectedIds.includes(layer.id) && (!isStudioMergeableLayer(layer) || Boolean(layer.locked))} onChange={() => selectLayer(layer.id, true)} /><span>{layer.name}</span>{!isStudioMergeableLayer(layer) && <small>Keep separate</small>}</label>)}</div>
            <button type="button" disabled={selectedIds.length < 2 || selectedLayers.some(layer => !isStudioMergeableLayer(layer) || layer.locked)} onClick={mergeSelectedIcons}>Merge {selectedIds.length} selected layers</button>
            <button type="button" onClick={() => setMultiSelectMode(false)}>Finish selecting</button>
          </section>}
          {selected && !prototypePreview && <div className="uxui-context-controls">
            <div className="uxui-context-toolbar" role="toolbar" aria-label={selected.kind + " editing actions"}>
              <span className="uxui-context-selection" aria-live="polite">{selected.name || selected.kind + " selected"}</span>
              <button type="button" className="uxui-context-action" onClick={closeToolkit} aria-pressed={editTool === "move"}><ArrowUp size={21}/><span>Move</span></button>
              <button type="button" className="uxui-context-action" onClick={() => { setMultiSelectMode(value => !value); if (!multiSelectMode && selected) setSelectedIds([selected.id]); }} aria-pressed={multiSelectMode} aria-label="Select multiple layers"><Layers size={21}/><span>Multi-select</span></button>
              {multiSelectMode && <button type="button" className="uxui-context-action" aria-label="Merge selected icons" disabled={selectedIds.length < 2} onClick={mergeSelectedIcons}><Shapes size={21}/><span>Merge icons</span></button>}
              {selected.kind === "image" && <button type="button" className="uxui-context-action" onClick={() => { imageReplaceId.current = selected.id; quickImageInputRef.current?.click(); }}><ImagePlus size={21}/><span>Replace</span></button>}
              {selected.kind === "icon" && <button type="button" className="uxui-context-action" onClick={() => chooseToolkit("icons")}><Shapes size={21}/><span>Icons</span></button>}
              {selectedHasText && <button type="button" className="uxui-context-action" onClick={() => chooseEditTool("text")}><Type size={21}/><span>Text</span></button>}
              {selectedHasText && <button type="button" className="uxui-context-action" onClick={() => chooseToolkit("typography")}><Type size={21}/><span>Fonts</span></button>}
              {[{id:"color",label:"Color",icon:<Palette size={21}/>},{id:"shape",label:"Shape",icon:<Shapes size={21}/>},{id:"effects",label:"Effects",icon:<Palette size={21}/>},{id:"adjust",label:"Adjust",icon:<LayoutTemplate size={21}/>}].map(tool => <button type="button" className="uxui-context-action" key={tool.id} onClick={() => chooseEditTool(tool.id)} aria-pressed={editTool === tool.id}>{tool.icon}<span>{tool.label}</span></button>)}
              {selected.kind === "image" && <><button type="button" className="uxui-context-action" onClick={() => chooseEditTool("cutout")}><Shapes size={21}/><span>Cutout</span></button><button type="button" className="uxui-context-action" onClick={() => { setCutoutMode("global"); chooseEditTool("chroma"); }}><Palette size={21}/><span>Chroma key</span></button><button type="button" className="uxui-context-action" onClick={() => setRepairImageId(selected.id)}><Shapes size={21}/><span>Repair</span></button><button type="button" className="uxui-context-action" disabled={imageBusy} onClick={() => void processImage("icon")}><Shapes size={21}/><span>Make icon</span></button><button type="button" className="uxui-context-action" onClick={() => chooseEditTool("resize")}><ZoomIn size={21}/><span>Resize</span></button></>}
              <button type="button" className="uxui-context-action" onClick={() => chooseEditTool("lookup")}><Search size={21}/><span>Look closer</span></button>
              <button type="button" className="uxui-context-action" onClick={duplicateSelected}><Copy size={21}/><span>Duplicate</span></button>
              <button type="button" className="uxui-context-action" onClick={()=>chooseEditTool("more")}><LayoutTemplate size={21}/><span>More</span></button>
            </div>
          </div>}


          <input ref={elementImportInputRef} type="file" accept=".json,application/json,image/png,image/jpeg,image/webp,image/gif,.svg,image/svg+xml" className="sr-only" aria-label="Import elements" onChange={(event) => { const file = event.target.files?.[0]; if (file) importElementsFile(file); event.target.value = ""; }} />
          <input ref={screenshotInputRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Import screenshot as editable layers" onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (!file) return; if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 4 * 1024 * 1024) { setNotice("Choose a PNG, JPEG or WebP screenshot up to 4 MB."); return; } closeToolkit(); setScreenshotFile(file); }} />
          <input ref={presetImportInputRef} type="file" accept=".json,application/json" className="sr-only" aria-label="Import preset" onChange={(event) => { const file = event.target.files?.[0]; if (file) importPresetFile(file); event.target.value = ""; }} />
          <input ref={iconImportInputRef} type="file" accept=".svg,image/svg+xml" className="sr-only" aria-label="Import SVG icon" onChange={(event) => { const file = event.target.files?.[0]; if (file) importIconFile(file); event.target.value = ""; }} />
          <input ref={quickImageInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" aria-label="Choose an image" onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            if (!file.type.startsWith("image/") || file.size > 4 * 1024 * 1024) { setNotice("Choose a supported image up to 4 MB."); event.target.value = ""; return; }
            const reader = new FileReader();
            reader.onload = () => {
              if (typeof reader.result !== "string") return;
              const layer = { ...makeLayer("image", Math.round(board.width / 2 - 125), Math.round(board.height * 0.28), board.width, board.height), name: file.name.replace(/\\.[^.]+$/, "") || "Image", text: file.name, imageDataUrl: reader.result };
              const replacementId = imageReplaceId.current; imageReplaceId.current = "";
              const decoded = new Image(); decoded.src = reader.result;
              decoded.onload = () => {
                const fit = Math.min(layer.width / Math.max(1,decoded.naturalWidth), (board.height - layer.y) / Math.max(1,decoded.naturalHeight));
                const width = Math.max(12,Math.round(decoded.naturalWidth * fit));
                const height = Math.max(12,Math.round(decoded.naturalHeight * fit));
                checkpoint();
                if (replacementId) setElements(previous => previous.map(item => item.id === replacementId ? {...item,imageDataUrl:layer.imageDataUrl,imageOriginalDataUrl:layer.imageDataUrl} : item));
                else setElements(previous => [...previous,{...layer,x:Math.max(0,Math.round((board.width-width)/2)),width,height,background:"transparent",padding:0}]);
                selectLayer(replacementId || layer.id); closeToolkit(); setNotice(replacementId ? "Image replaced." : "Image added. Try Cutout, Resize or Make icon.");
              };
              decoded.onerror = () => setNotice("Could not decode this image. Try PNG or JPEG.");
            };
            reader.onerror = () => setNotice("Could not read the selected image.");
            reader.readAsDataURL(file);
            event.target.value = "";
          }} />
        </main>

        {showInspector && <aside className="uxui-inspector min-w-0 rounded-xl border border-border bg-surface p-3">
          <section className="uxui-screen-manager" aria-labelledby="uxui-screens-heading">
            <div className="uxui-screen-manager-heading">
              <div><h2 id="uxui-screens-heading">App screens</h2><p>{screens.length} {screens.length === 1 ? "screen" : "screens"} · {screens.find((screen) => screen.id === activeScreenId)?.name || "Screen 1"}</p></div>
              <div className="flex shrink-0 items-center gap-2">
                <button type="button" onClick={() => setShowInspector(false)} aria-label="Close app screens and layers" title="Close app screens and layers" className="grid size-8 place-items-center rounded-lg border border-border text-fg hover:bg-surface-2"><X size={15}/></button>
                <button type="button" onClick={addScreen} aria-label="Add app screen" title="Add app screen" className="uxui-screen-add"><Plus size={20}/><span>New screen</span></button>
              </div>
            </div>
            <div className="uxui-screen-grid">
              {screens.map((screen,index) => {
                const viewportWidth = screen.customArtboard ? screen.customWidth : boardSize(screen.target).width;
                const viewportHeight = screen.customArtboard ? screen.customHeight : boardSize(screen.target).height;
                return <article key={screen.id} className={"uxui-screen-card " + (screen.id === activeScreenId ? "is-active" : "")}>
                  <button type="button" className="uxui-screen-thumb-button" onClick={() => openScreen(screen.id)} aria-label={"Open " + screen.name} aria-pressed={screen.id === activeScreenId}>
                    <div className={"uxui-screen-thumb uxui-screen-thumb-" + screen.target} style={{background:screen.background}}>
                      {screen.elements.slice(0,6).map((layer) => <span key={layer.id} style={{left:Math.max(1,Math.min(94,layer.x/Math.max(1,viewportWidth)*100))+"%",top:Math.max(1,Math.min(94,layer.y/Math.max(1,viewportHeight)*100))+"%",width:Math.max(3,Math.min(84,layer.width/Math.max(1,viewportWidth)*100))+"%",height:Math.max(2,Math.min(48,layer.height/Math.max(1,viewportHeight)*100))+"%",background:layer.background==="transparent"?(layer.kind==="text"?"#cbd5e1":layer.color):layer.background,opacity:layer.opacity}} />)}
                    </div>
                  </button>
                  <div className="uxui-screen-card-meta">
                    <input aria-label={"Screen name " + (index+1)} value={screen.name} maxLength={70} onChange={(event)=>renameScreen(screen.id,event.target.value)} />
                    <small>{screen.target} · {screen.elements.length} layers</small>
                  </div>
                  <div className="uxui-screen-card-actions">
                    <button type="button" onClick={()=>reorderScreen(screen.id,-1)} disabled={index===0} aria-label={"Move "+screen.name+" earlier"} title="Move earlier"><ArrowLeft size={13}/></button>
                    <button type="button" onClick={()=>reorderScreen(screen.id,1)} disabled={index===screens.length-1} aria-label={"Move "+screen.name+" later"} title="Move later"><ArrowRight size={13}/></button>
                    <button type="button" onClick={()=>duplicateScreen(screen.id)} aria-label={"Duplicate "+screen.name} title="Duplicate screen"><Copy size={13}/></button>
                    <button type="button" onClick={()=>deleteScreen(screen.id)} disabled={screens.length===1} aria-label={"Delete "+screen.name} title="Delete screen"><Trash2 size={13}/></button>
                  </div>
                </article>;
              })}
            </div>
          </section>
          <div className="uxui-project-heading">
            <div className="flex items-start justify-between gap-2"><h2>Project title</h2><button type="button" onClick={() => setHelpOpen((value) => !value)} aria-label="Project help" title="Project help"><CircleHelp size={19} /></button></div>
            <input aria-label="Project name" value={projectName} onChange={(event) => setProjectName(event.target.value)} className="uxui-project-title-input" maxLength={90} />
            <label className="uxui-project-brief"><span>Design brief for your builder</span><textarea aria-label="Project design brief" value={projectBrief} onChange={event => setProjectBrief(event.target.value)} rows={4} maxLength={12000} placeholder="Describe the features, flow and requirements to include in the PDF and AI handoff." /></label>
            <p>{elements.length ? elements.length + (elements.length === 1 ? " element" : " elements") : "Add your first element using +"}</p>
          </div>
          {helpOpen && <div className="uxui-help-note" role="status"><strong>Make it by eye.</strong><span>Drag and style your layers on the mockup. enV quietly records exact measurements, type, spacing, colours and icon identity for developer or AI handoff.</span></div>}
          <div className="uxui-layer-heading"><strong>Layers</strong>{elements.length > 0 && <span>{elements.length}</span>}</div>
          <div className="uxui-layer-list">
            {elements.length ? [...elements].reverse().slice(0, showMoreLayers ? elements.length : 6).map((item, index) => {
              const outlines = ["#8EC8E7", "#D48D91", "#A8CE79", "#D8C87D", "#C8C8C8", "#8FC6B3"];
              return <button key={item.id} type="button" onClick={event => { selectLayer(item.id, event.shiftKey); setInspectorTab("design"); }} aria-pressed={selectedId === item.id} className={"uxui-layer-chip " + (selectedId === item.id ? "is-selected" : "")} style={{ "--layer-tint": outlines[index % outlines.length] } as CSSProperties}>
                <span className="uxui-layer-number">{index + 1}.</span><span className="uxui-layer-name">{item.name || item.kind}</span><span className="uxui-layer-kind">{item.kind}</span>
              </button>;
            }) : <div className="uxui-empty-layers"><Layers size={18} /><span>No layers yet</span><small>Add an element to see it here.</small></div>}
            {elements.length > 6 && <button type="button" className="uxui-see-more" onClick={() => setShowMoreLayers((value) => !value)}>{showMoreLayers ? "see less" : "see more"}</button>}
          </div>
          <div className="uxui-palette-panel">
            <div className="uxui-palette-heading"><strong>Colours</strong><div role="group" aria-label="Apply colour to"><button type="button" onClick={() => setPaletteMode("fill")} aria-pressed={paletteMode === "fill"} className={paletteMode === "fill" ? "is-active" : ""}>Fill</button><button type="button" onClick={() => setPaletteMode("text")} aria-pressed={paletteMode === "text"} className={paletteMode === "text" ? "is-active" : ""}>Text</button></div></div>
            <div className="uxui-color-grid">
              {Array.from({ length: 96 }, (_, index) => {
                const row = Math.floor(index / 12);
                const column = index % 12;
                const gray = Math.round(column / 11 * 255).toString(16).padStart(2, "0");
                const color = row === 0 ? "#" + gray.repeat(3) : "hsl(" + (column * 30) + " 76% " + (88 - (row - 1) * 10) + "%)";
                return <button key={index} type="button" style={{ backgroundColor: color }} onClick={() => { if (selected) updateLayer(selected.id, paletteMode === "fill" ? { background: color } : { color }); else setBackground(color); }} title={color.toUpperCase()} aria-label={"Apply " + color + " to " + paletteMode} />;
              })}
            </div>
            <div className="uxui-active-color"><span style={{ backgroundColor: selected ? (paletteMode === "fill" ? selected.background : selected.color) : background }} /><small>{paletteMode === "fill" ? "Fill colour" : "Text colour"}</small><code>{selected ? (paletteMode === "fill" ? selected.background : selected.color) : background}</code></div>
          </div>
          {selected && <div className="uxui-quick-style">
            <div className="uxui-quick-style-heading"><strong>Corner style</strong><span>Round the edges</span></div>
            <div className="uxui-radius-buttons" role="group" aria-label="Corner style">
              <button type="button" aria-pressed={selected.radius === 0} onClick={() => updateLayer(selected.id, { radius: 0 })}>Sharp</button>
              <button type="button" aria-pressed={selected.radius === Math.min(14, Math.floor(Math.min(selected.width, selected.height) / 4))} onClick={() => updateLayer(selected.id, { radius: Math.min(14, Math.floor(Math.min(selected.width, selected.height) / 4)) })}>Soft</button>
              <button type="button" aria-pressed={selected.radius >= Math.floor(Math.min(selected.width, selected.height) / 2)} onClick={() => updateLayer(selected.id, { radius: Math.floor(Math.min(selected.width, selected.height) / 2) })}>Round</button>
            </div>
            <label className="uxui-quick-style-shadow"><span>Soft shadow</span><input type="checkbox" checked={selected.shadow} onChange={(event) => updateLayer(selected.id, { shadow: event.target.checked })} /></label>
          </div>}
          <details className="uxui-advanced-controls">
            <summary>Fine-tune design</summary>
            <div className="uxui-advanced-body">
              <div className="uxui-artboard-settings">
                <label>Custom canvas<input type="checkbox" checked={customArtboard} onChange={(event) => setCustomArtboard(event.target.checked)} /></label>
                <label>Width<input aria-label="Custom canvas width" type="number" min="160" max="4096" disabled={!customArtboard} value={customWidth} onChange={(event) => setCustomWidth(Math.min(4096, Math.max(160, Number(event.target.value) || 160)))} /></label>
                <label>Height<input aria-label="Custom canvas height" type="number" min="240" max="4096" disabled={!customArtboard} value={customHeight} onChange={(event) => setCustomHeight(Math.min(4096, Math.max(240, Number(event.target.value) || 240)))} /></label>
              </div>
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface-2 p-1">
            <button type="button" onClick={() => setInspectorTab("design")} className={"rounded-md px-2 py-2 text-xs font-semibold " + (inspectorTab === "design" ? "bg-surface text-fg shadow-sm" : "text-muted")}>Properties</button>
            <button type="button" onClick={() => setInspectorTab("spec")} className={"rounded-md px-2 py-2 text-xs font-semibold " + (inspectorTab === "spec" ? "bg-surface text-fg shadow-sm" : "text-muted")}>Specs</button>
          </div>
          {!selected && <div className="py-8 text-center"><Layers size={24} className="mx-auto text-muted" /><p className="mt-3 text-sm font-semibold text-fg">Nothing selected</p><p className="mt-1 text-xs leading-5 text-muted">Select a layer on the artboard or in the layer list to edit its details.</p><button type="button" onClick={() => addLayer("text")} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-white"><Plus size={14} /> Add text</button></div>}
          {selected && inspectorTab === "spec" && <div className="mt-3">
            <p className="text-xs font-semibold text-fg">{selected.name}</p><p className="mt-1 text-[10px] text-muted">Exact selected-layer handoff record</p>
            <pre className="mt-3 max-h-[420px] overflow-auto rounded-lg bg-surface-2 p-2 text-[10px] leading-4 text-fg">{JSON.stringify(selected, null, 2)}</pre>
            <button type="button" onClick={() => { if (!navigator.clipboard) { setNotice("Clipboard access is unavailable in this browser."); return; } void navigator.clipboard.writeText(JSON.stringify(selected, null, 2)).then(() => setNotice("Layer specification copied."), () => setNotice("Clipboard access was blocked.")); }} className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold text-fg"><Copy size={13} /> Copy layer spec</button>
          </div>}
          {selected && inspectorTab === "design" && <div className="mt-3 space-y-3">
            <div className="flex items-center justify-between gap-2"><p className="truncate text-sm font-semibold text-fg">{selected.kind.charAt(0).toUpperCase() + selected.kind.slice(1)} properties</p><button type="button" title="Duplicate selected layer" onClick={duplicateSelected} className="rounded-md border border-border p-2 text-muted hover:text-fg"><Copy size={13} /></button></div>
            <Field label="Layer name"><input className={fieldClass()} value={selected.name} onChange={(event) => updateLayer(selected.id, { name: event.target.value })} /></Field>
            {["text", "button", "card", "input", "image", "navbar", "tabbar", "row", "avatar", "badge", "dropdown", "search", "textarea", "table", "chart", "modal", "breadcrumb", "tooltip", "list", "video", "logo", "tabs", "menu"].includes(selected.kind) && <Field label={selected.kind === "chart" ? "Chart data (title, then Label: value)" : "Text content"}><textarea rows={selected.kind === "chart" ? 7 : selected.kind === "card" || selected.kind === "row" ? 3 : 2} spellCheck={selected.kind !== "chart"} className={fieldClass()} value={selected.text} onChange={(event) => updateLayer(selected.id, { text: event.target.value })} /></Field>}
            {selected.kind === "image" && <Field label="Replace image"><input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" className="mt-2 block w-full text-[11px] text-muted file:mr-2 file:rounded-md file:border-0 file:bg-surface-2 file:px-2 file:py-1.5 file:text-xs file:font-semibold" onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; if (file.size > 4 * 1024 * 1024) { setNotice("Image assets must be 4 MB or smaller for a portable design project."); event.target.value = ""; return; } if (!file.type.startsWith("image/")) { setNotice("Choose a supported image file."); event.target.value = ""; return; } const reader = new FileReader(); reader.onload = () => { if (typeof reader.result === "string") updateLayer(selected.id, { imageDataUrl: reader.result }); }; reader.onerror = () => setNotice("Could not read the selected image."); reader.readAsDataURL(file); }} /></Field>}
            {selected.kind === "icon" && <div className="rounded-lg border border-border p-2"><p className="break-all text-xs font-semibold text-fg">{selected.iconName || "Built-in home icon"}</p><p className="mt-1 text-[10px] leading-4 text-muted">{selected.iconAuthor || "Built-in icon"} · {selected.iconLicense || "No external license metadata"}</p><button type="button" onClick={() => { openToolkit("icons"); setShowToolsPanel(true); }} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-accent"><Search size={12} /> Replace icon</button></div>}
            <div className="grid grid-cols-2 gap-2">
              <Field label="X position (px)"><input type="number" className={fieldClass()} value={selected.x} onChange={(event) => updateLayer(selected.id, { x: Number(event.target.value) || 0 })} /></Field>
              <Field label="Y position (px)"><input type="number" className={fieldClass()} value={selected.y} onChange={(event) => updateLayer(selected.id, { y: Number(event.target.value) || 0 })} /></Field>
              <Field label="Width (px)"><input type="number" min="1" className={fieldClass()} value={selected.width} onChange={(event) => updateLayer(selected.id, { width: Math.max(1, Number(event.target.value) || 1) })} /></Field>
              <Field label="Height (px)"><input type="number" min="1" className={fieldClass()} value={selected.height} onChange={(event) => updateLayer(selected.id, { height: Math.max(1, Number(event.target.value) || 1) })} /></Field>
            </div>
            <details className="uxui-css-controls rounded-lg border border-border p-3">
              <summary className="cursor-pointer text-xs font-semibold text-fg">Technical styling · CSS</summary>
              <p className="mt-2 text-[10px] leading-4 text-muted">Visual controls handle everyday edits. These implementation values are included in the project specification and web handoff.</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Field label="Display"><select className={fieldClass()} value={selected.display || "flex"} onChange={(event) => updateLayer(selected.id, { display: event.target.value })}><option value="block">Block</option><option value="inline-flex">Inline flex</option><option value="flex">Flex</option><option value="grid">Grid</option><option value="none">Hidden</option></select></Field>
                <Field label="Cursor"><select className={fieldClass()} value={selected.cursor || "default"} onChange={(event) => updateLayer(selected.id, { cursor: event.target.value })}><option value="default">Default</option><option value="pointer">Pointer</option><option value="grab">Grab</option><option value="text">Text</option><option value="move">Move</option><option value="not-allowed">Not allowed</option></select></Field>
                <Field label="Z-index"><input type="number" className={fieldClass()} value={selected.zIndex ?? 1} onChange={(event) => updateLayer(selected.id, { zIndex: Math.max(-999, Math.min(9999, Number(event.target.value) || 0)) })} /></Field>
                <Field label="Transition (ms)"><input type="number" min="0" max="5000" step="25" className={fieldClass()} value={selected.transitionDuration ?? 180} onChange={(event) => updateLayer(selected.id, { transitionDuration: Math.max(0, Math.min(5000, Number(event.target.value) || 0)) })} /></Field>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Field label=":hover fill"><input type="color" className={fieldClass()} value={/^#[0-9a-f]{6}$/i.test(selected.hoverColor || "") ? selected.hoverColor : "#2563EB"} onChange={(event) => updateLayer(selected.id, { hoverColor: event.target.value })} /></Field>
                <Field label=":active fill"><input type="color" className={fieldClass()} value={/^#[0-9a-f]{6}$/i.test(selected.activeColor || "") ? selected.activeColor : "#1D4ED8"} onChange={(event) => updateLayer(selected.id, { activeColor: event.target.value })} /></Field>
                <Field label=":focus-visible fill"><input type="color" className={fieldClass()} value={/^#[0-9a-f]{6}$/i.test(selected.focusColor || "") ? selected.focusColor : "#7C3AED"} onChange={(event) => updateLayer(selected.id, { focusColor: event.target.value })} /></Field>
              </div>
              <p className="mt-2 text-[10px] text-muted">Empty interaction colours mean inherit the base style. Values are retained in the design specification.</p>
            </details>
            <div className="mt-3 rounded-lg border border-border p-3">
              <h4 className="mb-2 text-xs font-semibold text-fg">Responsive constraints</h4>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Horizontal anchor"><select className={fieldClass()} value={selected.horizontalConstraint || "left"} onChange={(event)=>updateLayer(selected.id,{horizontalConstraint:event.target.value as HorizontalConstraint})}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option><option value="stretch">Stretch</option></select></Field>
                <Field label="Vertical anchor"><select className={fieldClass()} value={selected.verticalConstraint || "top"} onChange={(event)=>updateLayer(selected.id,{verticalConstraint:event.target.value as VerticalConstraint})}><option value="top">Top</option><option value="center">Center</option><option value="bottom">Bottom</option><option value="stretch">Stretch</option></select></Field>
                <Field label="Minimum width (px)"><input type="number" min="0" className={fieldClass()} value={selected.minWidth || 0} onChange={(event)=>updateLayer(selected.id,{minWidth:Math.max(0,Number(event.target.value)||0)})}/></Field>
                <Field label="Maximum width (px, 0 = none)"><input type="number" min="0" className={fieldClass()} value={selected.maxWidth || 0} onChange={(event)=>updateLayer(selected.id,{maxWidth:Math.max(0,Number(event.target.value)||0)})}/></Field>
              </div>
              <p className="mt-2 text-[10px] text-muted">Reference viewport: {selected.referenceWidth || board.width} × {selected.referenceHeight || board.height}px.</p>
              <fieldset className="mt-2"><legend className="mb-1 text-[11px] font-medium text-muted">Visible on devices</legend><div className="flex flex-wrap gap-3">{(["mobile","tablet","desktop"] as DeviceTarget[]).map((device)=> <label key={device} className="inline-flex items-center gap-1 text-xs text-fg"><input type="checkbox" checked={(selected.visibleOn || ["mobile","tablet","desktop"]).includes(device)} onChange={(event)=>updateLayer(selected.id,{visibleOn:event.target.checked?[...(selected.visibleOn||["mobile","tablet","desktop"]),device]:(selected.visibleOn||["mobile","tablet","desktop"]).filter((item)=>item!==device)})}/>{device}</label>)}</div></fieldset>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Font family"><select className={fieldClass()} value={selected.fontFamily} onChange={(event) => updateLayer(selected.id, { fontFamily: event.target.value })}>{FONT_OPTIONS.map((font) => <option key={font}>{font}</option>)}</select></Field>
              <Field label="Font size (px)"><input type="number" min="1" max="240" className={fieldClass()} value={selected.fontSize} onChange={(event) => updateLayer(selected.id, { fontSize: Math.max(1, Number(event.target.value) || 1) })} /></Field>
              <Field label="Font weight"><select className={fieldClass()} value={selected.fontWeight} onChange={(event) => updateLayer(selected.id, { fontWeight: Number(event.target.value) })}>{[300,400,500,600,700,800,900].map((weight) => <option key={weight} value={weight}>{weight}</option>)}</select></Field>
              <Field label="Line height"><input type="number" min="0.7" max="3" step="0.05" className={fieldClass()} value={selected.lineHeight} onChange={(event) => updateLayer(selected.id, { lineHeight: Math.max(0.7, Number(event.target.value) || 1) })} /></Field>
              <Field label="Text alignment"><select className={fieldClass()} value={selected.textAlign} onChange={(event) => updateLayer(selected.id, { textAlign: event.target.value as Align })}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></Field>
              <Field label="Letter spacing (px)"><input type="number" step="0.1" className={fieldClass()} value={selected.letterSpacing} onChange={(event) => updateLayer(selected.id, { letterSpacing: Number(event.target.value) || 0 })} /></Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Text / icon color"><input type="color" value={selected.color.startsWith("#") ? selected.color : "#111827"} onChange={(event) => updateLayer(selected.id, { color: event.target.value })} className="mt-1 h-10 w-full rounded-lg border border-border bg-surface p-1" /></Field>
              <Field label="Fill color"><div className="mt-1 flex items-center gap-1"><input type="color" value={selected.background.startsWith("#") ? selected.background : "#FFFFFF"} onChange={(event) => updateLayer(selected.id, { background: event.target.value })} className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-surface p-1" /><button type="button" onClick={() => updateLayer(selected.id, { background: "transparent" })} className="h-10 rounded-lg border border-border px-2 text-[10px] text-fg">None</button></div></Field>
              <Field label="Border color"><input type="color" value={selected.borderColor} onChange={(event) => updateLayer(selected.id, { borderColor: event.target.value })} className="mt-1 h-10 w-full rounded-lg border border-border bg-surface p-1" /></Field>
              <Field label="Border width (px)"><input type="number" min="0" max="30" className={fieldClass()} value={selected.borderWidth} onChange={(event) => updateLayer(selected.id, { borderWidth: Math.max(0, Number(event.target.value) || 0) })} /></Field>
              <Field label="Corner radius (px)"><input type="number" min="0" max="300" className={fieldClass()} value={selected.radius} onChange={(event) => updateLayer(selected.id, { radius: Math.max(0, Number(event.target.value) || 0) })} /></Field>
              <Field label="Padding (px)"><input type="number" min="0" className={fieldClass()} value={selected.padding} onChange={(event) => updateLayer(selected.id, { padding: Math.max(0, Number(event.target.value) || 0) })} /></Field>
            </div>
            <div className="rounded-lg border border-border p-2.5">
              <p className="text-[11px] font-semibold text-fg">Margins (px)</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Field label="Top"><input type="number" className={fieldClass()} value={selected.marginTop} onChange={(event) => updateLayer(selected.id, { marginTop: Number(event.target.value) || 0 })} /></Field>
                <Field label="Right"><input type="number" className={fieldClass()} value={selected.marginRight} onChange={(event) => updateLayer(selected.id, { marginRight: Number(event.target.value) || 0 })} /></Field>
                <Field label="Bottom"><input type="number" className={fieldClass()} value={selected.marginBottom} onChange={(event) => updateLayer(selected.id, { marginBottom: Number(event.target.value) || 0 })} /></Field>
                <Field label="Left"><input type="number" className={fieldClass()} value={selected.marginLeft} onChange={(event) => updateLayer(selected.id, { marginLeft: Number(event.target.value) || 0 })} /></Field>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Opacity"><input type="number" min="0" max="1" step="0.05" className={fieldClass()} value={selected.opacity} onChange={(event) => updateLayer(selected.id, { opacity: Math.max(0, Math.min(1, Number(event.target.value) || 0)) })} /></Field>
              <label className="flex items-end gap-2 rounded-lg border border-border p-2 text-xs text-fg"><input type="checkbox" checked={selected.shadow} onChange={(event) => updateLayer(selected.id, { shadow: event.target.checked })} /> Drop shadow</label>
            </div>
            <div className="grid grid-cols-2 gap-2 border-t border-border pt-3">
              <button type="button" onClick={duplicateSelected} className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-border text-xs font-semibold text-fg hover:bg-surface-2"><Copy size={13} /> Duplicate</button>
              <button type="button" onClick={deleteSelected} className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-red-500/30 text-xs font-semibold text-red-600 hover:bg-red-500/10"><Trash2 size={13} /> Delete</button>
            </div>
          </div>}
          <div className="mt-4 border-t border-border pt-3">
            <button type="button" onClick={() => void copyPrompt()} className="flex w-full items-center justify-center gap-2 rounded-lg border border-border px-3 py-2.5 text-xs font-semibold text-fg hover:bg-surface-2"><Copy size={14} /> Copy full AI prompt</button>
            <p className="mt-2 text-[10px] leading-4 text-muted">PDF export includes the visual artboard, a written implementation prompt and the complete JSON specification.</p>
          </div>
            </div>
          </details>
        </aside>}
      </div>
      {repairImageId && (() => { const image = elements.find(layer => layer.id === repairImageId); return image?.imageDataUrl ? <StudioImageRepair original={image.imageOriginalDataUrl || image.imageDataUrl} source={image.imageDataUrl} busy={imageBusy} onClose={() => setRepairImageId("")} onApply={data => { updateLayer(image.id, { imageDataUrl: data, imageOriginalDataUrl: image.imageOriginalDataUrl || image.imageDataUrl, background: "transparent" }); setNotice("Image repair applied. Undo restores the previous mask."); }} /> : null; })()}
      {screenshotFile && <StudioScreenshotImport file={screenshotFile} screenSize={board} onClose={() => setScreenshotFile(null)} onApply={applyScreenshotReconstruction} />}
      {notice && <div role="status" className="flex items-start gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs leading-5 text-muted"><Check size={14} className="mt-0.5 shrink-0 text-emerald-600" /> <span className="min-w-0 flex-1">{notice}</span><button aria-label="Dismiss notice" type="button" onClick={() => setNotice("")} className="rounded p-0.5 text-muted hover:text-fg"><X size={13} /></button></div>}

    </section>
  );
}
