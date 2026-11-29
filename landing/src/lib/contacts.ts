import type { PublicConfig } from "@/api/http";

/**
 * Public contacts, edited by admins in the panel ("Sozlamalar" → Kontaktlar) and served by
 * GET /config. Nothing is hard-coded here: an empty value (or no answer from the API) means
 * the link is not shown (AGENTS.md: no invented contact data).
 */
export interface Contacts {
  phone: string;
  phoneLabel: string;
  channel: string;
  bot: string;
}

function phoneLabel(phone: string): string {
  const m = /^\+998(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(phone);
  return m ? `+998 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : phone;
}

export function contactsFrom(config: PublicConfig | null): Contacts {
  const phone = config?.contact_phone ?? "";
  return {
    phone,
    phoneLabel: phone ? phoneLabel(phone) : "",
    channel: config?.contact_telegram ?? "",
    bot: config?.telegram_bot_url ?? "",
  };
}
