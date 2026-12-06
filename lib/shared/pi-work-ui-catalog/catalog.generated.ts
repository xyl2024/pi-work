import type { PiWorkUiCatalogComponent, PiWorkUiCatalogGroup } from "./types";

export const PI_WORK_UI_CATALOG_SOURCE = "@openuidev/react-ui openuiLibrary.toSpec()";
export const PI_WORK_UI_CATALOG_REGENERATE_COMMAND = "node scripts/generate-pi-work-ui-catalog.mjs";
export const PI_WORK_UI_CATALOG_ROOT = "Stack";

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
      "Modal"
    ]
  },
  {
    "name": "Content",
    "components": [
      "Card",
      "CardHeader",
      "TextContent",
      "MarkDownRenderer",
      "Callout",
      "TextCallout",
      "Image",
      "ImageBlock",
      "ImageGallery",
      "CodeBlock",
      "InlineHeader"
    ]
  },
  {
    "name": "Tables",
    "components": [
      "Table",
      "Col",
      "EditableTable"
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
    "name": "Forms",
    "components": [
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
      "OptionCard"
    ]
  },
  {
    "name": "Buttons",
    "components": [
      "Button",
      "Buttons",
      "IconButton"
    ]
  },
  {
    "name": "Data Display",
    "components": [
      "TagBlock",
      "Tag",
      "Icon",
      "EntityList",
      "ListBlock",
      "ListItem"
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
      "CompositeCardBlock",
      "CompositeCardItem",
      "VisualCardBlock",
      "VisualCardItem",
      "Text",
      "BoldText",
      "IconText",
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
    "signature": "TabItem(value: string, trigger: string, content: (TextContent | MarkDownRenderer | CardHeader | Callout | TextCallout | CodeBlock | Image | ImageBlock | ImageGallery | Separator | HorizontalBarChart | RadarChart | PieChart | RadialChart | SingleStackedBarChart | ScatterChart | AreaChart | BarChart | LineChart | Table | TagBlock | Form | Buttons | IconButton | Steps | InlineHeader | EntityList | EditableTable | SnippetCardBlock | OverviewCardBlock | ContextCardBlock | CompositeCardBlock | VisualCardBlock)[])",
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
    "signature": "AccordionItem(value: string, trigger: string, content: (TextContent | MarkDownRenderer | CardHeader | Callout | TextCallout | CodeBlock | Image | ImageBlock | ImageGallery | Separator | HorizontalBarChart | RadarChart | PieChart | RadialChart | SingleStackedBarChart | ScatterChart | AreaChart | BarChart | LineChart | Table | TagBlock | Form | Buttons | IconButton | Steps | InlineHeader | EntityList | EditableTable | SnippetCardBlock | OverviewCardBlock | ContextCardBlock | CompositeCardBlock | VisualCardBlock)[])",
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
    "signature": "Carousel(children: (TextContent | MarkDownRenderer | CardHeader | Callout | TextCallout | CodeBlock | Image | ImageBlock | ImageGallery | Separator | HorizontalBarChart | RadarChart | PieChart | RadialChart | SingleStackedBarChart | ScatterChart | AreaChart | BarChart | LineChart | Table | TagBlock | Form | Buttons | IconButton | Steps | InlineHeader | EntityList | EditableTable | SnippetCardBlock | OverviewCardBlock | ContextCardBlock | CompositeCardBlock | VisualCardBlock)[][], variant?: \"card\" | \"sunk\")",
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
    "name": "Modal",
    "group": "Layout",
    "signature": "Modal(title: string, open?: $binding<boolean>, children: (TextContent | MarkDownRenderer | CardHeader | Callout | TextCallout | CodeBlock | Image | ImageBlock | ImageGallery | Separator | HorizontalBarChart | RadarChart | PieChart | RadialChart | SingleStackedBarChart | ScatterChart | AreaChart | BarChart | LineChart | Table | TagBlock | Form | Buttons | IconButton | Steps | InlineHeader | EntityList | EditableTable | SnippetCardBlock | OverviewCardBlock | ContextCardBlock | CompositeCardBlock | VisualCardBlock)[], size?: \"sm\" | \"md\" | \"lg\")",
    "description": "Modal dialog. open is a reactive $boolean binding — set to true to open, X/Escape/backdrop auto-closes. Put Form with buttons inside children.",
    "params": [
      {
        "name": "title",
        "required": true
      },
      {
        "name": "open",
        "required": false
      },
      {
        "name": "children",
        "required": true
      },
      {
        "name": "size",
        "required": false
      }
    ]
  },
  {
    "name": "Card",
    "group": "Content",
    "signature": "Card(children: (TextContent | MarkDownRenderer | CardHeader | Callout | TextCallout | CodeBlock | Image | ImageBlock | ImageGallery | Separator | HorizontalBarChart | RadarChart | PieChart | RadialChart | SingleStackedBarChart | ScatterChart | AreaChart | BarChart | LineChart | Table | TagBlock | Form | Buttons | IconButton | Steps | InlineHeader | EntityList | EditableTable | SnippetCardBlock | OverviewCardBlock | ContextCardBlock | CompositeCardBlock | VisualCardBlock | Tabs | Carousel | Stack)[], variant?: \"card\" | \"sunk\" | \"clear\", direction?: \"row\" | \"column\", gap?: \"none\" | \"xs\" | \"s\" | \"m\" | \"l\" | \"xl\" | \"2xl\", align?: \"start\" | \"center\" | \"end\" | \"stretch\" | \"baseline\", justify?: \"start\" | \"center\" | \"end\" | \"between\" | \"around\" | \"evenly\", wrap?: boolean)",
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
    "name": "TextContent",
    "group": "Content",
    "signature": "TextContent(text: string, size?: \"small\" | \"default\" | \"large\" | \"small-heavy\" | \"large-heavy\")",
    "description": "Text block. Supports markdown. Optional size: \"small\" | \"default\" | \"large\" | \"small-heavy\" | \"large-heavy\".",
    "params": [
      {
        "name": "text",
        "required": true
      },
      {
        "name": "size",
        "required": false
      }
    ]
  },
  {
    "name": "MarkDownRenderer",
    "group": "Content",
    "signature": "MarkDownRenderer(textMarkdown: string, variant?: \"clear\" | \"card\" | \"sunk\")",
    "description": "Renders markdown text with optional container variant",
    "params": [
      {
        "name": "textMarkdown",
        "required": true
      },
      {
        "name": "variant",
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
    "description": "Image with alt text and optional URL",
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
    "description": "Image block with loading state",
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
    "description": "Gallery grid of images with modal preview",
    "params": [
      {
        "name": "images",
        "required": true
      }
    ]
  },
  {
    "name": "CodeBlock",
    "group": "Content",
    "signature": "CodeBlock(language: string, codeString: string)",
    "description": "Syntax-highlighted code block",
    "params": [
      {
        "name": "language",
        "required": true
      },
      {
        "name": "codeString",
        "required": true
      }
    ]
  },
  {
    "name": "InlineHeader",
    "group": "Content",
    "signature": "InlineHeader(heading: string, description?: string)",
    "description": "Compact section heading with an optional one-line description, for use inside cards.",
    "params": [
      {
        "name": "heading",
        "required": true
      },
      {
        "name": "description",
        "required": false
      }
    ]
  },
  {
    "name": "Table",
    "group": "Tables",
    "signature": "Table(columns: Col[])",
    "description": "Data table — column-oriented. Each Col holds its own data array.",
    "params": [
      {
        "name": "columns",
        "required": true
      }
    ]
  },
  {
    "name": "Col",
    "group": "Tables",
    "signature": "Col(label: string, data: any, type?: \"string\" | \"number\" | \"action\")",
    "description": "Column definition — holds label + data array",
    "params": [
      {
        "name": "label",
        "required": true
      },
      {
        "name": "data",
        "required": true
      },
      {
        "name": "type",
        "required": false
      }
    ]
  },
  {
    "name": "EditableTable",
    "group": "Tables",
    "signature": "EditableTable(name?: string, columns?: {type: \"text\" | \"number\" | \"date-single\" | \"select\" | \"url\", key?: string, header?: string, width?: number, options?: {value: string, label: string}[]}[], data?: {id: string, values: (string | number)[]}[])",
    "description": "Spreadsheet-like table whose cells the user can edit inline (text, number, url, date, select columns); edits are saved back as a form field",
    "params": [
      {
        "name": "name",
        "required": true
      },
      {
        "name": "columns",
        "required": true
      },
      {
        "name": "data",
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
    "name": "Form",
    "group": "Forms",
    "signature": "Form(name: string, buttons: Buttons, fields?: FormControl[])",
    "description": "Form container with fields and explicit action buttons",
    "params": [
      {
        "name": "name",
        "required": true
      },
      {
        "name": "buttons",
        "required": true
      },
      {
        "name": "fields",
        "required": true
      }
    ]
  },
  {
    "name": "FormControl",
    "group": "Forms",
    "signature": "FormControl(label: string, input: Input | TextArea | Select | DatePicker | Slider | CheckBoxGroup | RadioGroup | Chips | OptionCards, hint?: string)",
    "description": "Field with label, input component, and optional hint text",
    "params": [
      {
        "name": "label",
        "required": true
      },
      {
        "name": "input",
        "required": true
      },
      {
        "name": "hint",
        "required": false
      }
    ]
  },
  {
    "name": "Label",
    "group": "Forms",
    "signature": "Label(text: string)",
    "description": "Text label",
    "params": [
      {
        "name": "text",
        "required": true
      }
    ]
  },
  {
    "name": "Input",
    "group": "Forms",
    "signature": "Input(name: string, placeholder?: string, type?: \"text\" | \"email\" | \"password\" | \"number\" | \"url\", rules?: {required?: boolean, email?: boolean, url?: boolean, numeric?: boolean, min?: number, max?: number, minLength?: number, maxLength?: number, pattern?: string}, value?: $binding<string>)",
    "description": "",
    "params": [
      {
        "name": "name",
        "required": true
      },
      {
        "name": "placeholder",
        "required": false
      },
      {
        "name": "type",
        "required": false
      },
      {
        "name": "rules",
        "required": false
      },
      {
        "name": "value",
        "required": false
      }
    ]
  },
  {
    "name": "TextArea",
    "group": "Forms",
    "signature": "TextArea(name: string, placeholder?: string, rows?: number, rules?: {required?: boolean, email?: boolean, url?: boolean, numeric?: boolean, min?: number, max?: number, minLength?: number, maxLength?: number, pattern?: string}, value?: $binding<string>)",
    "description": "",
    "params": [
      {
        "name": "name",
        "required": true
      },
      {
        "name": "placeholder",
        "required": false
      },
      {
        "name": "rows",
        "required": false
      },
      {
        "name": "rules",
        "required": false
      },
      {
        "name": "value",
        "required": false
      }
    ]
  },
  {
    "name": "Select",
    "group": "Forms",
    "signature": "Select(name: string, items: SelectItem[], placeholder?: string, rules?: {required?: boolean, email?: boolean, url?: boolean, numeric?: boolean, min?: number, max?: number, minLength?: number, maxLength?: number, pattern?: string}, value?: $binding<string>, size?: \"small\" | \"medium\" | \"large\")",
    "description": "",
    "params": [
      {
        "name": "name",
        "required": true
      },
      {
        "name": "items",
        "required": true
      },
      {
        "name": "placeholder",
        "required": false
      },
      {
        "name": "rules",
        "required": false
      },
      {
        "name": "value",
        "required": false
      },
      {
        "name": "size",
        "required": false
      }
    ]
  },
  {
    "name": "SelectItem",
    "group": "Forms",
    "signature": "SelectItem(value: string, label: string)",
    "description": "Option for Select",
    "params": [
      {
        "name": "value",
        "required": true
      },
      {
        "name": "label",
        "required": true
      }
    ]
  },
  {
    "name": "DatePicker",
    "group": "Forms",
    "signature": "DatePicker(name: string, mode?: \"single\" | \"range\", rules?: {required?: boolean, email?: boolean, url?: boolean, numeric?: boolean, min?: number, max?: number, minLength?: number, maxLength?: number, pattern?: string}, value?: $binding<any>)",
    "description": "",
    "params": [
      {
        "name": "name",
        "required": true
      },
      {
        "name": "mode",
        "required": false
      },
      {
        "name": "rules",
        "required": false
      },
      {
        "name": "value",
        "required": false
      }
    ]
  },
  {
    "name": "Slider",
    "group": "Forms",
    "signature": "Slider(name: string, variant: \"continuous\" | \"discrete\", min: number, max: number, step?: number, defaultValue?: number[], label?: string, rules?: {required?: boolean, email?: boolean, url?: boolean, numeric?: boolean, min?: number, max?: number, minLength?: number, maxLength?: number, pattern?: string}, value?: $binding<number[]>)",
    "description": "Numeric slider input; supports continuous and discrete (stepped) variants",
    "params": [
      {
        "name": "name",
        "required": true
      },
      {
        "name": "variant",
        "required": true
      },
      {
        "name": "min",
        "required": true
      },
      {
        "name": "max",
        "required": true
      },
      {
        "name": "step",
        "required": false
      },
      {
        "name": "defaultValue",
        "required": false
      },
      {
        "name": "label",
        "required": false
      },
      {
        "name": "rules",
        "required": false
      },
      {
        "name": "value",
        "required": false
      }
    ]
  },
  {
    "name": "CheckBoxGroup",
    "group": "Forms",
    "signature": "CheckBoxGroup(name: string, items: CheckBoxItem[], rules?: {required?: boolean, email?: boolean, url?: boolean, numeric?: boolean, min?: number, max?: number, minLength?: number, maxLength?: number, pattern?: string}, value?: $binding<Record<string, boolean>>)",
    "description": "",
    "params": [
      {
        "name": "name",
        "required": true
      },
      {
        "name": "items",
        "required": true
      },
      {
        "name": "rules",
        "required": false
      },
      {
        "name": "value",
        "required": false
      }
    ]
  },
  {
    "name": "CheckBoxItem",
    "group": "Forms",
    "signature": "CheckBoxItem(label: string, description: string, name: string, defaultChecked?: boolean)",
    "description": "",
    "params": [
      {
        "name": "label",
        "required": true
      },
      {
        "name": "description",
        "required": true
      },
      {
        "name": "name",
        "required": true
      },
      {
        "name": "defaultChecked",
        "required": false
      }
    ]
  },
  {
    "name": "RadioGroup",
    "group": "Forms",
    "signature": "RadioGroup(name: string, items: RadioItem[], defaultValue?: string, rules?: {required?: boolean, email?: boolean, url?: boolean, numeric?: boolean, min?: number, max?: number, minLength?: number, maxLength?: number, pattern?: string}, value?: $binding<string>)",
    "description": "",
    "params": [
      {
        "name": "name",
        "required": true
      },
      {
        "name": "items",
        "required": true
      },
      {
        "name": "defaultValue",
        "required": false
      },
      {
        "name": "rules",
        "required": false
      },
      {
        "name": "value",
        "required": false
      }
    ]
  },
  {
    "name": "RadioItem",
    "group": "Forms",
    "signature": "RadioItem(label: string, description: string, value: string)",
    "description": "",
    "params": [
      {
        "name": "label",
        "required": true
      },
      {
        "name": "description",
        "required": true
      },
      {
        "name": "value",
        "required": true
      }
    ]
  },
  {
    "name": "SwitchGroup",
    "group": "Forms",
    "signature": "SwitchGroup(name: string, items: SwitchItem[], variant?: \"clear\" | \"card\" | \"sunk\", value?: $binding<Record<string, boolean>>)",
    "description": "Group of switch toggles",
    "params": [
      {
        "name": "name",
        "required": true
      },
      {
        "name": "items",
        "required": true
      },
      {
        "name": "variant",
        "required": false
      },
      {
        "name": "value",
        "required": false
      }
    ]
  },
  {
    "name": "SwitchItem",
    "group": "Forms",
    "signature": "SwitchItem(label?: string, description?: string, name: string, defaultChecked?: boolean)",
    "description": "Individual switch toggle",
    "params": [
      {
        "name": "label",
        "required": false
      },
      {
        "name": "description",
        "required": false
      },
      {
        "name": "name",
        "required": true
      },
      {
        "name": "defaultChecked",
        "required": false
      }
    ]
  },
  {
    "name": "Chips",
    "group": "Forms",
    "signature": "Chips(name: string, type?: \"single\" | \"multiple\", items?: ChipItem[], rules?: {required?: boolean, email?: boolean, url?: boolean, numeric?: boolean, min?: number, max?: number, minLength?: number, maxLength?: number, pattern?: string}, defaultValue?: string | string[])",
    "description": "A form field of compact selectable chips for choosing one or many short options; the selection is stored under `name`.",
    "params": [
      {
        "name": "name",
        "required": true
      },
      {
        "name": "type",
        "required": true
      },
      {
        "name": "items",
        "required": true
      },
      {
        "name": "rules",
        "required": false
      },
      {
        "name": "defaultValue",
        "required": false
      }
    ]
  },
  {
    "name": "ChipItem",
    "group": "Forms",
    "signature": "ChipItem(value: string, label: string, icon?: Icon, disabled?: boolean)",
    "description": "A single selectable chip inside a Chips group, with a value, label and optional icon.",
    "params": [
      {
        "name": "value",
        "required": true
      },
      {
        "name": "label",
        "required": true
      },
      {
        "name": "icon",
        "required": false
      },
      {
        "name": "disabled",
        "required": false
      }
    ]
  },
  {
    "name": "OptionCards",
    "group": "Forms",
    "signature": "OptionCards(name: string, type?: \"single\" | \"multiple\", items?: OptionCard[], rules?: {required?: boolean, email?: boolean, url?: boolean, numeric?: boolean, min?: number, max?: number, minLength?: number, maxLength?: number, pattern?: string}, defaultValue?: string | string[])",
    "description": "A form field of selectable cards (title, optional subtitle, optional icon or image) laid out in a responsive grid for choosing one or many options; the selection is stored under `name`.",
    "params": [
      {
        "name": "name",
        "required": true
      },
      {
        "name": "type",
        "required": true
      },
      {
        "name": "items",
        "required": true
      },
      {
        "name": "rules",
        "required": false
      },
      {
        "name": "defaultValue",
        "required": false
      }
    ]
  },
  {
    "name": "OptionCard",
    "group": "Forms",
    "signature": "OptionCard(value: string, title: string, subtitle?: string, topContent?: Icon | Image, disabled?: boolean)",
    "description": "A single selectable card inside an OptionCards group, with a value, title, optional subtitle and an optional Icon or Image on top.",
    "params": [
      {
        "name": "value",
        "required": true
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
        "name": "topContent",
        "required": false
      },
      {
        "name": "disabled",
        "required": false
      }
    ]
  },
  {
    "name": "Button",
    "group": "Buttons",
    "signature": "Button(label: string, action?: ActionExpression, variant?: \"primary\" | \"secondary\" | \"tertiary\", type?: \"normal\" | \"destructive\", size?: \"extra-small\" | \"small\" | \"medium\" | \"large\")",
    "description": "Clickable button",
    "params": [
      {
        "name": "label",
        "required": true
      },
      {
        "name": "action",
        "required": false
      },
      {
        "name": "variant",
        "required": false
      },
      {
        "name": "type",
        "required": false
      },
      {
        "name": "size",
        "required": false
      }
    ]
  },
  {
    "name": "Buttons",
    "group": "Buttons",
    "signature": "Buttons(buttons: Button[], direction?: \"row\" | \"column\")",
    "description": "Group of Button components. direction: \"row\" (default) | \"column\".",
    "params": [
      {
        "name": "buttons",
        "required": true
      },
      {
        "name": "direction",
        "required": false
      }
    ]
  },
  {
    "name": "IconButton",
    "group": "Buttons",
    "signature": "IconButton(name: string, icon: Icon, action?: ActionExpression, variant?: \"primary\" | \"secondary\" | \"tertiary\", size?: \"extra-small\" | \"small\" | \"medium\" | \"large\", shape?: \"square\" | \"circle\")",
    "description": "Icon-only button. name is the accessible label and the action label; icon is an Icon; action fires on click.",
    "params": [
      {
        "name": "name",
        "required": true
      },
      {
        "name": "icon",
        "required": true
      },
      {
        "name": "action",
        "required": false
      },
      {
        "name": "variant",
        "required": false
      },
      {
        "name": "size",
        "required": false
      },
      {
        "name": "shape",
        "required": false
      }
    ]
  },
  {
    "name": "TagBlock",
    "group": "Data Display",
    "signature": "TagBlock(tags: string[], size?: \"sm\" | \"md\" | \"lg\")",
    "description": "tags is an array of strings; optional size sm | md | lg",
    "params": [
      {
        "name": "tags",
        "required": true
      },
      {
        "name": "size",
        "required": false
      }
    ]
  },
  {
    "name": "Tag",
    "group": "Data Display",
    "signature": "Tag(text: string, icon?: Icon, size?: \"sm\" | \"md\" | \"lg\", variant?: \"neutral\" | \"info\" | \"success\" | \"warning\" | \"danger\")",
    "description": "Styled tag/badge with optional Icon and variant",
    "params": [
      {
        "name": "text",
        "required": true
      },
      {
        "name": "icon",
        "required": false
      },
      {
        "name": "size",
        "required": false
      },
      {
        "name": "variant",
        "required": false
      }
    ]
  },
  {
    "name": "Icon",
    "group": "Data Display",
    "signature": "Icon(name: string, category?: string)",
    "description": "A lucide icon by kebab-case name (e.g. 'circle-check'). Optional category picks a topical fallback when the name doesn't resolve.",
    "params": [
      {
        "name": "name",
        "required": true
      },
      {
        "name": "category",
        "required": false
      }
    ]
  },
  {
    "name": "EntityList",
    "group": "Data Display",
    "signature": "EntityList(rows?: {left: string, right: string, rightVariant?: \"text\" | \"number\"}[], size?: \"small\" | \"default\", header?: {left: string, right: string, rightVariant?: \"text\" | \"number\"}, footer?: {left: string, right: string, rightVariant?: \"text\" | \"number\"})",
    "description": "Two-column key/value rows (left label, right value). size 'default' supports optional header and footer rows; rightVariant 'number' uses tabular numbers.",
    "params": [
      {
        "name": "rows",
        "required": true
      },
      {
        "name": "size",
        "required": true
      },
      {
        "name": "header",
        "required": false
      },
      {
        "name": "footer",
        "required": false
      }
    ]
  },
  {
    "name": "ListBlock",
    "group": "Data Display",
    "signature": "ListBlock(items: ListItem[], variant?: \"number\" | \"image\", size?: \"default\" | \"small\")",
    "description": "A list of items with number or image indicators. Each item can optionally have an action. size small renders a compact list.",
    "params": [
      {
        "name": "items",
        "required": true
      },
      {
        "name": "variant",
        "required": false
      },
      {
        "name": "size",
        "required": false
      }
    ]
  },
  {
    "name": "ListItem",
    "group": "Data Display",
    "signature": "ListItem(title: string, subtitle?: string, image?: {src: string, alt: string}, actionLabel?: string, action?: ActionExpression)",
    "description": "Item in a ListBlock — displays a title with an optional subtitle and image. When action is provided, the item becomes clickable.",
    "params": [
      {
        "name": "title",
        "required": true
      },
      {
        "name": "subtitle",
        "required": false
      },
      {
        "name": "image",
        "required": false
      },
      {
        "name": "actionLabel",
        "required": false
      },
      {
        "name": "action",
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
    "signature": "SnippetCardItem(id?: string, lhs: IconText | ImageText, rhs?: Text | BoldText)",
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
    "signature": "OverviewCardItem(id?: string, top: IconText | ImageText | Text, bottom?: MetricIndicatorInline)",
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
    "signature": "ContextCardItem(id?: string, title: string | Tag, body?: string, bgColor?: \"gray\", bgImageSrc?: string, bgImageAlt?: string)",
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
    "name": "CompositeCardBlock",
    "group": "Cards",
    "signature": "CompositeCardBlock(items: CompositeCardItem[], layout?: \"grid\" | \"carousel\", responsive?: boolean, action?: ActionExpression, gap?: number | string)",
    "description": "A two-per-row grid or carousel of rich cards, each with an optional header, stacked body content (text, metrics, charts, lists, tags) and a price/button footer; an optional action makes every card clickable.",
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
    "name": "CompositeCardItem",
    "group": "Cards",
    "signature": "CompositeCardItem(id?: string, header?: IconText | ImageText | ImageTextLarge | Text | Image, body?: (Text | BoldText | MetricIndicatorInline | IconText | Image | AreaChart | BarChart | LineChart | ListBlock | TagBlock | EntityList)[], footer?: {price?: BoldText | MetricIndicatorWithStrikethrough, button?: Button})",
    "description": "A single card inside a CompositeCardBlock: an optional header (icon/image/text), a stack of body elements (text, metrics, charts, lists, tags), and an optional price/button footer.",
    "params": [
      {
        "name": "id",
        "required": false
      },
      {
        "name": "header",
        "required": false
      },
      {
        "name": "body",
        "required": true
      },
      {
        "name": "footer",
        "required": false
      }
    ]
  },
  {
    "name": "VisualCardBlock",
    "group": "Cards",
    "signature": "VisualCardBlock(items: VisualCardItem[], layout?: \"grid\" | \"carousel\", responsive?: boolean, action?: ActionExpression, gap?: number | string)",
    "description": "A grid or carousel of photo-first cards: a full-bleed background image with a tag on top and a bold text panel at the bottom; an optional action makes every card clickable.",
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
    "name": "VisualCardItem",
    "group": "Cards",
    "signature": "VisualCardItem(body: BoldText, id?: string, bgImageSrc?: string, tag?: Tag, bgImageAlt?: string)",
    "description": "A single photo-first card inside a VisualCardBlock: a BoldText body panel, an optional Tag, and a background image (bgImageSrc must be a real URL; bgImageAlt is its alt text).",
    "params": [
      {
        "name": "body",
        "required": true
      },
      {
        "name": "id",
        "required": false
      },
      {
        "name": "bgImageSrc",
        "required": false
      },
      {
        "name": "tag",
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
    "name": "IconText",
    "group": "Cards",
    "signature": "IconText(icon: Icon, iconVariant?: \"neutral\" | \"info\" | \"success\" | \"warning\" | \"danger\" | \"inverted\" | \"filled\" | \"soft\", iconSize?: \"xs\" | \"s\" | \"m\" | \"l\" | \"xl\" | \"sm\" | \"md\" | \"lg\", title: string, subtitle?: string, bold?: boolean, layout?: \"horizontal\" | \"vertical\")",
    "description": "An icon badge with a title and optional subtitle, laid out horizontally or vertically. iconVariant sets the badge color.",
    "params": [
      {
        "name": "icon",
        "required": true
      },
      {
        "name": "iconVariant",
        "required": true
      },
      {
        "name": "iconSize",
        "required": true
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
