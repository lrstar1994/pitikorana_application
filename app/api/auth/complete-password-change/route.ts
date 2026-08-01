import { createClient } from "@supabase/supabase-js";
import { passwordRuleErrors } from "../../../../src/lib/access-control";

function json(body: Record<string, unknown>, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return json({ error: "service_unavailable" }, 503);

  const authorization = request.headers.get("authorization") ?? "";
  const accessToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  let body: { password?: string; refreshToken?: string };
  try { body = await request.json(); }
  catch { return json({ error: "invalid_request" }, 400); }
  if (!accessToken || !body.refreshToken || !body.password || passwordRuleErrors(body.password).length) {
    return json({ error: "invalid_request" }, 400);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: sessionData, error: sessionError } = await userClient.auth.setSession({
    access_token: accessToken,
    refresh_token: body.refreshToken,
  });
  if (sessionError || !sessionData.user) return json({ error: "invalid_session" }, 401);

  const userId = sessionData.user.id;
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: profile, error: profileError } = await adminClient
    .schema("pitikorana")
    .from("profiles")
    .select("id,active,access_status,must_change_password")
    .eq("id", userId)
    .maybeSingle();
  if (profileError || !profile || !profile.active || profile.access_status !== "active") {
    return json({ error: "access_unavailable" }, 403);
  }

  const { error: passwordError } = await userClient.auth.updateUser({ password: body.password });
  if (passwordError) return json({ error: "password_update_failed" }, 400);

  const { error: flagError } = await adminClient
    .schema("pitikorana")
    .from("profiles")
    .update({ must_change_password: false, updated_at: new Date().toISOString() })
    .eq("id", userId)
    .eq("active", true)
    .eq("access_status", "active");
  if (flagError) return json({ error: "access_flag_update_failed" }, 500);
  return json({ ok: true }, 200);
}
