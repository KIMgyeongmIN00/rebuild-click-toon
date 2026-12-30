"use client";
// sonner's toast in the visitor's language. Screens import this one, never "sonner".
import { toast as sonner, type ExternalToast } from "sonner";
import { currentT } from "@/lib/i18n/client";

type Content = Parameters<typeof sonner.success>[0];
function translated(options?: ExternalToast): ExternalToast | undefined {
  if (!options) return options;
  const t = currentT(), { description, action } = options;
  return {
    ...options,
    ...(typeof description === "string" ? { description: t(description) } : {}),
    ...(action && typeof action === "object" && "label" in action && typeof action.label === "string" ? { action: { ...action, label: t(action.label) } } : {}),
  };
}
const say = (show: (message: Content, options?: ExternalToast) => string | number) =>
  (message: Content, options?: ExternalToast) => show(typeof message === "string" ? currentT()(message) : message, translated(options));

export const toast = Object.assign(say(sonner), {
  success: say(sonner.success), error: say(sonner.error), info: say(sonner.info), warning: say(sonner.warning), message: say(sonner.message),
  loading: say(sonner.loading), dismiss: sonner.dismiss,
});
