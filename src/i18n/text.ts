import type { Language } from "../services/preferences";
import strings from "./bn.json";

type Values = Record<string, string | number>;
export type Text = (source: string, values?: Values) => string;
const bangla: Readonly<Record<string, string>> = strings;

export function translate(language: Language, source: string, values?: Values): string {
  const text = language === "bn" && Object.hasOwn(bangla, source) ? bangla[source] : source;
  return values ? text.replace(/\{(\w+)\}/g, (token, key: string) => String(values[key] ?? token)) : text;
}

export const english: Text = translate.bind(null, "en");
