import type { PiWorkUiCatalogComponent, PiWorkUiCatalogGroup } from "./types";

export const PI_WORK_UI_CATALOG_SOURCE = "lib/shared/pi-work-ui-catalog/library.ts extend(openuiLibrary).toSpec()";
export const PI_WORK_UI_CATALOG_REGENERATE_COMMAND = "node scripts/generate-pi-work-ui-catalog.mjs";
export const PI_WORK_UI_CATALOG_ROOT = "Stack";

export const PI_WORK_UI_RETIRED_COMPONENTS: string[] = [
  "Modal",
  "TextContent",
  "MarkDownRenderer",
  "CodeBlock",
  "InlineHeader",
  "Table",
  "Col",
  "EditableTable",
  "Form",
  "FormControl",
  "Label",
  "Input",
  "TextArea",
  "Select",
  "SelectItem",
  "DatePicker",
  "Slider",
  "CheckBoxGroup",
  "CheckBoxItem",
  "RadioGroup",
  "RadioItem",
  "SwitchGroup",
  "SwitchItem",
  "Chips",
  "ChipItem",
  "OptionCards",
  "OptionCard",
  "Button",
  "Buttons",
  "IconButton",
  "TagBlock",
  "Tag",
  "Icon",
  "EntityList",
  "ListBlock",
  "ListItem",
  "IconText",
  "CompositeCardItem",
  "CompositeCardBlock",
  "VisualCardItem",
  "VisualCardBlock"
];

export const PI_WORK_UI_CATALOG_GROUPS: PiWorkUiCatalogGroup[] = [
  {
    "name": "Layout",
    "components": [
      "Stack",
      "Tabs",
      "TabItem",
      "Accordion",
      "AccordionItem",
      "Steps",
      "StepsItem",
      "Carousel",
      "Separator",
      "Timeline",
      "TimelineItem"
    ]
  },
  {
    "name": "Content",
    "components": [
      "Card",
      "CardHeader",
      "Callout",
      "TextCallout",
      "Image",
      "ImageBlock",
      "ImageGallery"
    ]
  },
  {
    "name": "Charts (2D)",
    "components": [
      "BarChart",
      "LineChart",
      "AreaChart",
      "RadarChart",
      "HorizontalBarChart",
      "Series"
    ]
  },
  {
    "name": "Charts (1D)",
    "components": [
      "PieChart",
      "RadialChart",
      "SingleStackedBarChart",
      "Slice"
    ]
  },
  {
    "name": "Charts (Scatter)",
    "components": [
      "ScatterChart",
      "ScatterSeries",
      "Point"
    ]
  },
  {
    "name": "Cards",
    "components": [
      "SnippetCardBlock",
      "SnippetCardItem",
      "OverviewCardBlock",
      "OverviewCardItem",
      "ContextCardBlock",
      "ContextCardItem",
      "Text",
      "BoldText",
      "ImageText",
      "ImageTextLarge",
      "MetricIndicatorInline",
      "MetricIndicatorWithStrikethrough"
    ]
  }
];

export const PI_WORK_UI_CATALOG_COMPONENTS: PiWorkUiCatalogComponent[] = [
  {
    "name": "Stack",
    "group": "Layout",
    "signature": "Stack(children: any[], direction?: \"row\" | \"column\", gap?: \"none\" | \"xs\" | \"s\" | \"m\" | \"l\" | \"xl\" | \"2xl\", align?: \"start\" | \"center\" | \"end\" | \"stretch\" | \"baseline\", justify?: \"start\" | \"center\" | \"end\" | \"between\" | \"around\" | \"evenly\", wrap?: boolean)",
    "description": "Flex container. direction: \"row\"|\"column\" (default \"column\"). gap: \"none\"|\"xs\"|\"s\"|\"m\"|\"l\"|\"xl\"|\"2xl\" (default \"m\"). align: \"start\"|\"center\"|\"end\"|\"stretch\"|\"baseline\". justify: \"start\"|\"center\"|\"end\"|\"between\"|\"around\"|\"evenly\".",
    "params": [
      {
        "name": "children",
        "required": true
      },
      {
        "name": "direction",
        "required": false
      },
      {
        "name": "gap",
        "required": false
      },
      {
        "name": "align",
        "required": false
      },
      {
        "name": "justify",
        "required": false
      },
      {
        "name": "wrap",
        "required": false
      }
    ]
  },
  {
    "name": "Tabs",
    "group": "Layout",
    "signature": "Tabs(items: TabItem[])",
    "description": "Tabbed container",
    "params": [
      {
        "name": "items",
        "required": true
      }
    ]
  },
  {
    "name": "TabItem",
    "group": "Layout",
    "signature": "TabItem(value: string, trigger: string, content: (CardHeader | Callout | TextCallout | Image | ImageBlock | ImageGallery | Separator | HorizontalBarChart | RadarChart | PieChart | RadialChart | SingleStackedBarChart | ScatterChart | AreaChart | BarChart | LineChart | Steps | SnippetCardBlock | OverviewCardBlock | ContextCardBlock)[])",
    "description": "value is unique id, trigger is tab label, content is array of components",
    "params": [
      {
        "name": "value",
        "required": true
      },
      {
        "name": "trigger",
        "required": true
      },
      {
        "name": "content",
        "required": true
      }
    ]
  },
  {
    "name": "Accordion",
    "group": "Layout",
    "signature": "Accordion(items: AccordionItem[])",
    "description": "Collapsible sections",
    "params": [
      {
        "name": "items",
        "required": true
      }
    ]
  },
  {
    "name": "AccordionItem",
    "group": "Layout",
    "signature": "AccordionItem(value: string, trigger: string, content: (CardHeader | Callout | TextCallout | Image | ImageBlock | ImageGallery | Separator | HorizontalBarChart | RadarChart | PieChart | RadialChart | SingleStackedBarChart | ScatterChart | AreaChart | BarChart | LineChart | Steps | SnippetCardBlock | OverviewCardBlock | ContextCardBlock)[])",
    "description": "value is unique id, trigger is section title",
    "params": [
      {
        "name": "value",
        "required": true
      },
      {
        "name": "trigger",
        "required": true
      },
      {
        "name": "content",
        "required": true
      }
    ]
  },
  {
    "name": "Steps",
    "group": "Layout",
    "signature": "Steps(items: StepsItem[])",
    "description": "Step-by-step guide",
    "params": [
      {
        "name": "items",
        "required": true
      }
    ]
  },
  {
    "name": "StepsItem",
    "group": "Layout",
    "signature": "StepsItem(title: string, details: string)",
    "description": "title and details text for one step",
    "params": [
      {
        "name": "title",
        "required": true
      },
      {
        "name": "details",
        "required": true
      }
    ]
  },
  {
    "name": "Carousel",
    "group": "Layout",
    "signature": "Carousel(children: (CardHeader | Callout | TextCallout | Image | ImageBlock | ImageGallery | Separator | HorizontalBarChart | RadarChart | PieChart | RadialChart | SingleStackedBarChart | ScatterChart | AreaChart | BarChart | LineChart | Steps | SnippetCardBlock | OverviewCardBlock | ContextCardBlock)[][], variant?: \"card\" | \"sunk\")",
    "description": "Horizontal scrollable carousel",
    "params": [
      {
        "name": "children",
        "required": true
      },
      {
        "name": "variant",
        "required": false
      }
    ]
  },
  {
    "name": "Separator",
    "group": "Layout",
    "signature": "Separator(orientation?: \"horizontal\" | \"vertical\", decorative?: boolean)",
    "description": "Visual divider between content sections",
    "params": [
      {
        "name": "orientation",
        "required": false
      },
      {
        "name": "decorative",
        "required": false
      }
    ]
  },
  {
    "name": "Timeline",
    "group": "Layout",
    "signature": "Timeline(items: TimelineItem[])",
    "description": "Events in the order they happened, each carrying its own time label; use it for moments, concurrency and elapsed time, and Steps for a numbered procedure",
    "params": [
      {
        "name": "items",
        "required": true
      }
    ]
  },
  {
    "name": "TimelineItem",
    "group": "Layout",
    "signature": "TimelineItem(time: string, title: string, details?: string, variant?: \"neutral\" | \"info\" | \"warning\" | \"error\" | \"success\")",
    "description": "one moment on a timeline: a time label, what happened, optional markdown details and a variant colouring its dot",
    "params": [
      {
        "name": "time",
        "required": true
      },
      {
        "name": "title",
        "required": true
      },
      {
        "name": "details",
        "required": false
      },
      {
        "name": "variant",
        "required": false
      }
    ]
  },
  {
    "name": "Card",
    "group": "Content",
    "signature": "Card(children: (CardHeader | Callout | TextCallout | Image | ImageBlock | ImageGallery | Separator | HorizontalBarChart | RadarChart | PieChart | RadialChart | SingleStackedBarChart | ScatterChart | AreaChart | BarChart | LineChart | Steps | SnippetCardBlock | OverviewCardBlock | ContextCardBlock | Tabs | Carousel | Stack)[], variant?: \"card\" | \"sunk\" | \"clear\", direction?: \"row\" | \"column\", gap?: \"none\" | \"xs\" | \"s\" | \"m\" | \"l\" | \"xl\" | \"2xl\", align?: \"start\" | \"center\" | \"end\" | \"stretch\" | \"baseline\", justify?: \"start\" | \"center\" | \"end\" | \"between\" | \"around\" | \"evenly\", wrap?: boolean)",
    "description": "Styled container. variant: \"card\" (default, elevated) | \"sunk\" (recessed) | \"clear\" (transparent). Always full width. Accepts all Stack flex params (default: direction \"column\"). Cards flex to share space in row/wrap layouts.",
    "params": [
      {
        "name": "children",
        "required": true
      },
      {
        "name": "variant",
        "required": false
      },
      {
        "name": "direction",
        "required": false
      },
      {
        "name": "gap",
        "required": false
      },
      {
        "name": "align",
        "required": false
      },
      {
        "name": "justify",
        "required": false
      },
      {
        "name": "wrap",
        "required": false
      }
    ]
  },
  {
    "name": "CardHeader",
    "group": "Content",
    "signature": "CardHeader(title?: string, subtitle?: string)",
    "description": "Header with optional title and subtitle",
    "params": [
      {
        "name": "title",
        "required": false
      },
      {
        "name": "subtitle",
        "required": false
      }
    ]
  },
  {
    "name": "Callout",
    "group": "Content",
    "signature": "Callout(variant: \"info\" | \"warning\" | \"error\" | \"success\" | \"neutral\", title: string, description: string, visible?: $binding<boolean>)",
    "description": "Callout banner. Optional visible is a reactive $boolean — auto-dismisses after 3s by setting $visible to false.",
    "params": [
      {
        "name": "variant",
        "required": true
      },
      {
        "name": "title",
        "required": true
      },
      {
        "name": "description",
        "required": true
      },
      {
        "name": "visible",
        "required": false
      }
    ]
  },
  {
    "name": "TextCallout",
    "group": "Content",
    "signature": "TextCallout(variant?: \"neutral\" | \"info\" | \"warning\" | \"success\" | \"danger\", title?: string, description?: string)",
    "description": "Text callout with variant, title, and description",
    "params": [
      {
        "name": "variant",
        "required": false
      },
      {
        "name": "title",
        "required": false
      },
      {
        "name": "description",
        "required": false
      }
    ]
  },
  {
    "name": "Image",
    "group": "Content",
    "signature": "Image(alt: string, src?: string)",
    "description": "Image with alt text and an http(s) or data URL, or a local file path such as shots/build.png",
    "params": [
      {
        "name": "alt",
        "required": true
      },
      {
        "name": "src",
        "required": false
      }
    ]
  },
  {
    "name": "ImageBlock",
    "group": "Content",
    "signature": "ImageBlock(src: string, alt?: string)",
    "description": "Image block with loading state, from an http(s) or data URL, or a local file path such as shots/build.png",
    "params": [
      {
        "name": "src",
        "required": true
      },
      {
        "name": "alt",
        "required": false
      }
    ]
  },
  {
    "name": "ImageGallery",
    "group": "Content",
    "signature": "ImageGallery(images: {src: string, alt?: string, details?: string}[])",
    "description": "Gallery grid of images with modal preview; each src is an http(s) or data URL, or a local file path such as shots/build.png",
    "params": [
      {
        "name": "images",
        "required": true
      }
    ]
  },
  {
    "name": "BarChart",
    "group": "Charts (2D)",
    "signature": "BarChart(labels: string[], series: Series[], variant?: \"grouped\" | \"stacked\", xLabel?: string, yLabel?: string, height?: number)",
    "description": "Vertical bars; use for comparing values across categories with one or more series",
    "params": [
      {
        "name": "labels",
        "required": true
      },
      {
        "name": "series",
        "required": true
      },
      {
        "name": "variant",
        "required": false
      },
      {
        "name": "xLabel",
        "required": false
      },
      {
        "name": "yLabel",
        "required": false
      },
      {
        "name": "height",
        "required": false
      }
    ]
  },
  {
    "name": "LineChart",
    "group": "Charts (2D)",
    "signature": "LineChart(labels: string[], series: Series[], variant?: \"linear\" | \"natural\" | \"step\", xLabel?: string, yLabel?: string, height?: number)",
    "description": "Lines over categories; use for trends and continuous data over time",
    "params": [
      {
        "name": "labels",
        "required": true
      },
      {
        "name": "series",
        "required": true
      },
      {
        "name": "variant",
        "required": false
      },
      {
        "name": "xLabel",
        "required": false
      },
      {
        "name": "yLabel",
        "required": false
      },
      {
        "name": "height",
        "required": false
      }
    ]
  },
  {
    "name": "AreaChart",
    "group": "Charts (2D)",
    "signature": "AreaChart(labels: string[], series: Series[], variant?: \"linear\" | \"natural\" | \"step\", xLabel?: string, yLabel?: string, height?: number)",
    "description": "Filled area under lines; use for cumulative totals or volume trends over time",
    "params": [
      {
        "name": "labels",
        "required": true
      },
      {
        "name": "series",
        "required": true
      },
      {
        "name": "variant",
        "required": false
      },
      {
        "name": "xLabel",
        "required": false
      },
      {
        "name": "yLabel",
        "required": false
      },
      {
        "name": "height",
        "required": false
      }
    ]
  },
  {
    "name": "RadarChart",
    "group": "Charts (2D)",
    "signature": "RadarChart(labels: string[], series: Series[])",
    "description": "Spider/web chart; use for comparing multiple variables across one or more entities",
    "params": [
      {
        "name": "labels",
        "required": true
      },
      {
        "name": "series",
        "required": true
      }
    ]
  },
  {
    "name": "HorizontalBarChart",
    "group": "Charts (2D)",
    "signature": "HorizontalBarChart(labels: string[], series: Series[], variant?: \"grouped\" | \"stacked\", xLabel?: string, yLabel?: string)",
    "description": "Horizontal bars; prefer when category labels are long or for ranked lists",
    "params": [
      {
        "name": "labels",
        "required": true
      },
      {
        "name": "series",
        "required": true
      },
      {
        "name": "variant",
        "required": false
      },
      {
        "name": "xLabel",
        "required": false
      },
      {
        "name": "yLabel",
        "required": false
      }
    ]
  },
  {
    "name": "Series",
    "group": "Charts (2D)",
    "signature": "Series(category: string, values: number[])",
    "description": "One data series; use null for a missing value",
    "params": [
      {
        "name": "category",
        "required": true
      },
      {
        "name": "values",
        "required": true
      }
    ]
  },
  {
    "name": "PieChart",
    "group": "Charts (1D)",
    "signature": "PieChart(labels: string[], values: number[], variant?: \"pie\" | \"donut\", appearance?: \"circular\" | \"semiCircular\")",
    "description": "Circular slices; use plucked arrays: PieChart(data.categories, data.values)",
    "params": [
      {
        "name": "labels",
        "required": true
      },
      {
        "name": "values",
        "required": true
      },
      {
        "name": "variant",
        "required": false
      },
      {
        "name": "appearance",
        "required": false
      }
    ]
  },
  {
    "name": "RadialChart",
    "group": "Charts (1D)",
    "signature": "RadialChart(labels: string[], values: number[])",
    "description": "Radial bars; use plucked arrays: RadialChart(data.categories, data.values)",
    "params": [
      {
        "name": "labels",
        "required": true
      },
      {
        "name": "values",
        "required": true
      }
    ]
  },
  {
    "name": "SingleStackedBarChart",
    "group": "Charts (1D)",
    "signature": "SingleStackedBarChart(labels: string[], values: number[])",
    "description": "Single horizontal stacked bar; use plucked arrays: SingleStackedBarChart(data.categories, data.values)",
    "params": [
      {
        "name": "labels",
        "required": true
      },
      {
        "name": "values",
        "required": true
      }
    ]
  },
  {
    "name": "Slice",
    "group": "Charts (1D)",
    "signature": "Slice(category: string, value: number)",
    "description": "One slice with label and numeric value",
    "params": [
      {
        "name": "category",
        "required": true
      },
      {
        "name": "value",
        "required": true
      }
    ]
  },
  {
    "name": "ScatterChart",
    "group": "Charts (Scatter)",
    "signature": "ScatterChart(datasets: ScatterSeries[], xLabel?: string, yLabel?: string)",
    "description": "X/Y scatter plot; use for correlations, distributions, and clustering",
    "params": [
      {
        "name": "datasets",
        "required": true
      },
      {
        "name": "xLabel",
        "required": false
      },
      {
        "name": "yLabel",
        "required": false
      }
    ]
  },
  {
    "name": "ScatterSeries",
    "group": "Charts (Scatter)",
    "signature": "ScatterSeries(name: string, points: Point[])",
    "description": "Named dataset",
    "params": [
      {
        "name": "name",
        "required": true
      },
      {
        "name": "points",
        "required": true
      }
    ]
  },
  {
    "name": "Point",
    "group": "Charts (Scatter)",
    "signature": "Point(x: number, y: number, z?: number)",
    "description": "Data point with numeric coordinates",
    "params": [
      {
        "name": "x",
        "required": true
      },
      {
        "name": "y",
        "required": true
      },
      {
        "name": "z",
        "required": false
      }
    ]
  },
  {
    "name": "SnippetCardBlock",
    "group": "Cards",
    "signature": "SnippetCardBlock(items: SnippetCardItem[], layout?: \"grid\", responsive?: boolean, action?: ActionExpression, gap?: number | string)",
    "description": "A responsive grid of compact label/value cards (2 per row) for showing several short facts side by side; optionally clickable with a shared action.",
    "params": [
      {
        "name": "items",
        "required": true
      },
      {
        "name": "layout",
        "required": true
      },
      {
        "name": "responsive",
        "required": true
      },
      {
        "name": "action",
        "required": false
      },
      {
        "name": "gap",
        "required": false
      }
    ]
  },
  {
    "name": "SnippetCardItem",
    "group": "Cards",
    "signature": "SnippetCardItem(id?: string, lhs: ImageText, rhs?: Text | BoldText)",
    "description": "One row-style snippet card: a label on the left (IconText or ImageText) and an optional value on the right (Text or BoldText).",
    "params": [
      {
        "name": "id",
        "required": false
      },
      {
        "name": "lhs",
        "required": true
      },
      {
        "name": "rhs",
        "required": false
      }
    ]
  },
  {
    "name": "OverviewCardBlock",
    "group": "Cards",
    "signature": "OverviewCardBlock(items: OverviewCardItem[], layout?: \"grid\" | \"carousel\", responsive?: boolean, action?: ActionExpression, gap?: number | string)",
    "description": "A grid or horizontal carousel of compact overview cards, each with a heading (icon/image/text) on top and an inline metric below; optionally clickable with a shared action.",
    "params": [
      {
        "name": "items",
        "required": true
      },
      {
        "name": "layout",
        "required": true
      },
      {
        "name": "responsive",
        "required": true
      },
      {
        "name": "action",
        "required": false
      },
      {
        "name": "gap",
        "required": false
      }
    ]
  },
  {
    "name": "OverviewCardItem",
    "group": "Cards",
    "signature": "OverviewCardItem(id?: string, top: ImageText | Text, bottom?: MetricIndicatorInline)",
    "description": "One overview card: a heading slot at the top (IconText, ImageText or Text) and an optional MetricIndicatorInline at the bottom.",
    "params": [
      {
        "name": "id",
        "required": false
      },
      {
        "name": "top",
        "required": true
      },
      {
        "name": "bottom",
        "required": false
      }
    ]
  },
  {
    "name": "ContextCardBlock",
    "group": "Cards",
    "signature": "ContextCardBlock(items: ContextCardItem[], layout?: \"grid\" | \"carousel\", responsive?: boolean, action?: ActionExpression, gap?: number | string)",
    "description": "A grid or carousel of compact tinted context cards (title or tag plus a short bold body); an optional action makes every card clickable.",
    "params": [
      {
        "name": "items",
        "required": true
      },
      {
        "name": "layout",
        "required": true
      },
      {
        "name": "responsive",
        "required": true
      },
      {
        "name": "action",
        "required": false
      },
      {
        "name": "gap",
        "required": false
      }
    ]
  },
  {
    "name": "ContextCardItem",
    "group": "Cards",
    "signature": "ContextCardItem(id?: string, title: string, body?: string, bgColor?: \"gray\", bgImageSrc?: string, bgImageAlt?: string)",
    "description": "A single card inside a ContextCardBlock: a title (plain string or Tag), an optional markdown body, and an optional gray tint or background image.",
    "params": [
      {
        "name": "id",
        "required": false
      },
      {
        "name": "title",
        "required": true
      },
      {
        "name": "body",
        "required": false
      },
      {
        "name": "bgColor",
        "required": false
      },
      {
        "name": "bgImageSrc",
        "required": false
      },
      {
        "name": "bgImageAlt",
        "required": false
      }
    ]
  },
  {
    "name": "Text",
    "group": "Cards",
    "signature": "Text(variant?: \"text\" | \"number\", value: string, subtext?: string, subtextVariant?: \"text\" | \"number\" | \"metric\", size?: \"xs\" | \"sm\" | \"md\" | \"lg\")",
    "description": "Plain text line with optional subtext. variant 'number' uses tabular number styling; subtextVariant 'metric' colors a leading +/- subtext green/red.",
    "params": [
      {
        "name": "variant",
        "required": true
      },
      {
        "name": "value",
        "required": true
      },
      {
        "name": "subtext",
        "required": false
      },
      {
        "name": "subtextVariant",
        "required": true
      },
      {
        "name": "size",
        "required": true
      }
    ]
  },
  {
    "name": "BoldText",
    "group": "Cards",
    "signature": "BoldText(variant?: \"text\" | \"number\", value: string, subtext?: string, subtextVariant?: \"text\" | \"number\" | \"metric\", size?: \"xs\" | \"sm\" | \"md\" | \"lg\")",
    "description": "Emphasized (bold) text line with optional subtext. variant 'number' uses tabular number styling; subtextVariant 'metric' colors a leading +/- subtext green/red.",
    "params": [
      {
        "name": "variant",
        "required": true
      },
      {
        "name": "value",
        "required": true
      },
      {
        "name": "subtext",
        "required": false
      },
      {
        "name": "subtextVariant",
        "required": true
      },
      {
        "name": "size",
        "required": true
      }
    ]
  },
  {
    "name": "ImageText",
    "group": "Cards",
    "signature": "ImageText(src: string, alt?: string, title: string, subtitle?: string, bold?: boolean, layout?: \"horizontal\" | \"vertical\", imageSize?: number)",
    "description": "A small square image (thumbnail/avatar) with a title and optional subtitle. src must be a real image URL.",
    "params": [
      {
        "name": "src",
        "required": true
      },
      {
        "name": "alt",
        "required": false
      },
      {
        "name": "title",
        "required": true
      },
      {
        "name": "subtitle",
        "required": false
      },
      {
        "name": "bold",
        "required": true
      },
      {
        "name": "layout",
        "required": true
      },
      {
        "name": "imageSize",
        "required": false
      }
    ]
  },
  {
    "name": "ImageTextLarge",
    "group": "Cards",
    "signature": "ImageTextLarge(src: string, alt?: string, title: string, subtitle?: string, bold?: boolean)",
    "description": "A full-width banner image above a bold title and optional subtitle. src must be a real image URL.",
    "params": [
      {
        "name": "src",
        "required": true
      },
      {
        "name": "alt",
        "required": false
      },
      {
        "name": "title",
        "required": true
      },
      {
        "name": "subtitle",
        "required": false
      },
      {
        "name": "bold",
        "required": true
      }
    ]
  },
  {
    "name": "MetricIndicatorInline",
    "group": "Cards",
    "signature": "MetricIndicatorInline(value: string, subtext?: string, trend?: {direction: \"up\" | \"down\", value: number})",
    "description": "Headline metric value with an optional +/- percentage trend and subtext, all on one line.",
    "params": [
      {
        "name": "value",
        "required": true
      },
      {
        "name": "subtext",
        "required": false
      },
      {
        "name": "trend",
        "required": false
      }
    ]
  },
  {
    "name": "MetricIndicatorWithStrikethrough",
    "group": "Cards",
    "signature": "MetricIndicatorWithStrikethrough(value: string, subtext?: string, previousValue?: string, trend?: {direction: \"up\" | \"down\", value: number})",
    "description": "Headline metric value with an optional struck-through previousValue, a +/- percentage trend, and subtext below.",
    "params": [
      {
        "name": "value",
        "required": true
      },
      {
        "name": "subtext",
        "required": false
      },
      {
        "name": "previousValue",
        "required": false
      },
      {
        "name": "trend",
        "required": false
      }
    ]
  }
];
