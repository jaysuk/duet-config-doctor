/** The plugin's strings. */
import i18n from "@/i18n";

export function t(key: string, named?: Record<string, unknown>): string {
	return i18n.global.t(`plugins.configDoctor.${key}`, named ?? {}) as string;
}
