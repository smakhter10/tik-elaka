import { useAppStore } from "../store/useAppStore";
import { english, translate } from "./text";

const bangla = translate.bind(null, "bn");

export function useLanguage() {
  return useAppStore((state) => state.prefs.language ?? "en");
}

export function useText() {
  return useLanguage() === "bn" ? bangla : english;
}
