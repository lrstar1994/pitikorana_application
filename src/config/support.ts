export type SupportContactConfig = {
  phone: string | null;
  whatsapp: string | null;
  facebook: string | null;
  email: string | null;
};

export type SupportContactLink = {
  type: keyof SupportContactConfig;
  value: string;
  href: string;
};

function optionalContact(value: string | undefined): string | null {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

export const supportContactConfig: SupportContactConfig = {
  phone: optionalContact(process.env.NEXT_PUBLIC_SUPPORT_PHONE),
  whatsapp: optionalContact(process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP),
  facebook: optionalContact(process.env.NEXT_PUBLIC_SUPPORT_FACEBOOK),
  email: optionalContact(process.env.NEXT_PUBLIC_SUPPORT_EMAIL),
};

function phoneHref(value: string): string | null {
  const normalized = value.replace(/[^\d+]/g, "");
  return normalized ? `tel:${normalized}` : null;
}

function whatsappHref(value: string): string | null {
  const normalized = value.replace(/\D/g, "");
  return normalized ? `https://wa.me/${normalized}` : null;
}

function facebookHref(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function emailHref(value: string): string | null {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
    ? `mailto:${value}`
    : null;
}

export function buildSupportContactLinks(
  config: SupportContactConfig = supportContactConfig,
): SupportContactLink[] {
  const candidates: Array<SupportContactLink | null> = [
    config.phone && phoneHref(config.phone)
      ? { type: "phone", value: config.phone, href: phoneHref(config.phone)! }
      : null,
    config.whatsapp && whatsappHref(config.whatsapp)
      ? { type: "whatsapp", value: config.whatsapp, href: whatsappHref(config.whatsapp)! }
      : null,
    config.facebook && facebookHref(config.facebook)
      ? { type: "facebook", value: config.facebook, href: facebookHref(config.facebook)! }
      : null,
    config.email && emailHref(config.email)
      ? { type: "email", value: config.email, href: emailHref(config.email)! }
      : null,
  ];
  return candidates.filter((item): item is SupportContactLink => item !== null);
}
