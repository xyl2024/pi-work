import { z } from "zod";
import { defineComponent } from "@openuidev/react-lang";
import { MarkDownRenderer } from "@openuidev/react-ui";

const VARIANTS = ["neutral", "info", "warning", "error", "success"] as const;

type Variant = (typeof VARIANTS)[number];

export const TimelineItem = defineComponent({
  name: "TimelineItem",
  props: z.object({
    time: z.string(),
    title: z.string(),
    details: z.string().optional(),
    variant: z.enum(VARIANTS).optional(),
  }),
  description:
    "one moment on a timeline: a time label, what happened, optional markdown details and a variant colouring its dot",
  component: () => null,
});

function TimelineRow({
  time,
  title,
  details,
  variant,
}: {
  time: string;
  title: string;
  details?: string;
  variant?: Variant;
}) {
  return (
    <div className="pi-work-timeline__row" data-variant={variant ?? "neutral"}>
      <div className="pi-work-timeline__rail">
        <span className="pi-work-timeline__dot" />
        <span className="pi-work-timeline__line" />
      </div>
      <div className="pi-work-timeline__body">
        <div className="pi-work-timeline__head">
          <time className="pi-work-timeline__time">{time}</time>
          <span className="pi-work-timeline__title">{title}</span>
        </div>
        {details ? (
          <div className="pi-work-timeline__details">
            <MarkDownRenderer textMarkdown={details} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

export const Timeline = defineComponent({
  name: "Timeline",
  props: z.object({ items: z.array(TimelineItem.ref) }),
  description:
    "Events in the order they happened, each carrying its own time label; use it for moments, concurrency and elapsed time, and Steps for a numbered procedure",
  component: ({ props }) => (
    <div className="pi-work-timeline">
      {(props.items ?? []).map((item, index) => (
        <TimelineRow key={index} {...item.props} />
      ))}
    </div>
  ),
});

export const PI_WORK_UI_TIMELINE_COMPONENTS = [TimelineItem, Timeline];

export const PI_WORK_UI_TIMELINE_GROUPS: Record<string, string> = {
  Timeline: "Layout",
  TimelineItem: "Layout",
};
