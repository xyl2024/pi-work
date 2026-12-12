import { openuiLibrary } from "@openuidev/react-ui/genui-lib";
import { PI_WORK_UI_CUSTOM_COMPONENTS, PI_WORK_UI_CUSTOM_GROUPS } from "./custom/timeline";

export const piWorkUiRenderLibrary = openuiLibrary.extend({
  components: { add: PI_WORK_UI_CUSTOM_COMPONENTS },
});

export const PI_WORK_UI_CUSTOM_GROUP_NAMES = PI_WORK_UI_CUSTOM_GROUPS;
