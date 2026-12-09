import { validationError } from "./errors";
export function normalizeBangladeshiPhone(value: string): string {
  let phone = value.trim().replace(/[\s()-]/g, "");
  if (phone.startsWith("+880")) phone = `0${phone.slice(4)}`;
  else if (phone.startsWith("880")) phone = `0${phone.slice(3)}`;
  if (!/^01[3-9]\d{8}$/.test(phone)) throw validationError("Enter a valid Bangladesh mobile number.");
  return phone;
}
