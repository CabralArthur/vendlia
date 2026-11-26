import { env } from "./env";

/** The platform operator is recognized by e-mail (OWNER_EMAILS). Gates /admin and owner-only tools. */
export function isOwnerEmail(email: string | null | undefined) {
  const list = env()
    .OWNER_EMAILS.split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  return !!email && list.includes(email.toLowerCase());
}
