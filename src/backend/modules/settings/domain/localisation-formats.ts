export const DATE_FORMAT_OPTIONS = [
  "DD MMM YYYY, hh:mm A",
  "DD MMM YYYY",
  "DD/MM/YYYY",
  "MM/DD/YYYY",
  "YYYY-MM-DD",
] as const;

/** Intl locale choices control grouping and decimal separators without changing BDT. */
export const NUMBER_FORMAT_OPTIONS = ["en-BD", "en-IN", "de-DE"] as const;

export type SupportedDateFormat = typeof DATE_FORMAT_OPTIONS[number];
export type SupportedNumberFormat = typeof NUMBER_FORMAT_OPTIONS[number];
export const DEFAULT_NUMBER_FORMAT: SupportedNumberFormat = "en-BD";
