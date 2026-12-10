import type { Locale } from "@/lib/shared/i18n-dict";
import type { TaskNotification } from "@/lib/shared/notifications";

const EMPTY: Record<Locale, string> = { zh: "未配置", en: "none" };
const NO_CHANNELS: Record<Locale, string> = { zh: "无微信连接", en: "no WeChat connections" };

function wrap(locale: Locale, text: string): string {
  return locale === "zh" ? `（${text}）` : ` (${text})`;
}

function flags(notification: TaskNotification, locale: Locale): string {
  if (locale === "en") {
    return `success=${notification.onSuccess} error=${notification.onError} timeout=${notification.onTimeout}`;
  }
  const yesNo = (value: boolean) => (value ? "是" : "否");
  return `成功 ${yesNo(notification.onSuccess)} / 失败 ${yesNo(notification.onError)} / 超时 ${yesNo(notification.onTimeout)}`;
}

export function describeNotification(notification: TaskNotification | null, locale: Locale): string {
  if (!notification) return EMPTY[locale];
  const channels = notification.channels.map((channel) => `${channel.type}:${channel.recipientId}`).join(", ");
  return `${channels || NO_CHANNELS[locale]}${wrap(locale, flags(notification, locale))}`;
}
