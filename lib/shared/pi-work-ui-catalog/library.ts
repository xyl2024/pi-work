import { openuiLibrary } from "@openuidev/react-ui/genui-lib";
import { PI_WORK_UI_IMAGE_OVERRIDES } from "./custom/image";
import { PI_WORK_UI_TIMELINE_COMPONENTS, PI_WORK_UI_TIMELINE_GROUPS } from "./custom/timeline";

export const piWorkUiRenderLibrary = openuiLibrary.extend({
  components: { add: PI_WORK_UI_TIMELINE_COMPONENTS, override: PI_WORK_UI_IMAGE_OVERRIDES },
});

export const PI_WORK_UI_CUSTOM_GROUP_NAMES = PI_WORK_UI_TIMELINE_GROUPS;
