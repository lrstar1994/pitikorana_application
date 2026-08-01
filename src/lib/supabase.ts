import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export const PITIKORANA_DB_SCHEMA = "pitikorana" as const;

function usable(value: string | undefined): value is string {
  return Boolean(
    value
    && value.trim()
    && !value.includes("your-project")
    && !value.includes("your-anon-key"),
  );
}

export const isSupabaseConfigured = usable(url) && usable(anonKey);

export const supabase = isSupabaseConfigured
  ? createClient(url!, anonKey!, {
      db: {
        schema: PITIKORANA_DB_SCHEMA,
      },
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export class SupabaseConfigurationError extends Error {
  constructor() {
    super("supabase_not_configured");
    this.name = "SupabaseConfigurationError";
  }
}

export function getSupabaseClient() {
  if (!supabase) throw new SupabaseConfigurationError();
  return supabase;
}
