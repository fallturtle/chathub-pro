import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import bcrypt from "bcryptjs";

export const setChannelPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) =>
    z.object({ channelId: z.string().uuid(), password: z.string().min(1).max(200) }).parse(i),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: ch } = await supabase
      .from("channels")
      .select("id, space_id")
      .eq("id", data.channelId)
      .maybeSingle();
    if (!ch) throw new Error("Channel not found");
    const { data: ok } = await supabase.rpc("has_space_role", {
      _space: ch.space_id,
      _user: userId,
      _min: "manager",
    });
    if (!ok) throw new Error("Not allowed");
    await supabaseAdmin
      .from("channel_passwords")
      .upsert(
        { channel_id: data.channelId, password_hash: await bcrypt.hash(data.password, 12), updated_at: new Date().toISOString() },
        { onConflict: "channel_id" },
      );
    return { ok: true };
  });

export const unlockChannel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) =>
    z.object({ channelId: z.string().uuid(), password: z.string().min(1).max(200) }).parse(i),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { data: ch } = await supabaseAdmin
      .from("channels")
      .select("id, space_id, type")
      .eq("id", data.channelId)
      .maybeSingle();
    if (!ch || ch.type !== "locked") throw new Error("Not a locked channel");
    const { data: isMember } = await supabaseAdmin.rpc("is_space_member", {
      _space: ch.space_id,
      _user: userId,
    });
    if (!isMember) throw new Error("Not a space member");
    const { data: pw } = await supabaseAdmin
      .from("channel_passwords")
      .select("password_hash")
      .eq("channel_id", data.channelId)
      .maybeSingle();
    if (!pw?.password_hash || !(await bcrypt.compare(data.password, pw.password_hash))) {
      throw new Error("Wrong password");
    }
    await supabaseAdmin
      .from("channel_access")
      .upsert({ channel_id: data.channelId, user_id: userId }, { onConflict: "channel_id,user_id" });
    return { ok: true };
  });

export const joinSpaceByCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ code: z.string().min(1).max(64) }).parse(i))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const code = data.code.trim();
    let spaceId: string | null = null;
    const { data: byJoin } = await supabaseAdmin
      .from("space_join_codes")
      .select("space_id")
      .eq("join_code", code)
      .maybeSingle();
    if (byJoin) spaceId = byJoin.space_id;
    if (!spaceId) {
      const { data: inv } = await supabaseAdmin
        .from("invites")
        .select("space_id, max_uses, uses, expires_at")
        .eq("code", code)
        .maybeSingle();
      if (inv) {
        if (inv.expires_at && new Date(inv.expires_at) < new Date())
          throw new Error("Invite expired");
        if (inv.max_uses && (inv.uses ?? 0) >= inv.max_uses) throw new Error("Invite exhausted");
        spaceId = inv.space_id;
        await supabaseAdmin
          .from("invites")
          .update({ uses: (inv.uses ?? 0) + 1 })
          .eq("code", code);
      }
    }
    if (!spaceId) throw new Error("Invalid code");
    const { data: membership } = await supabaseAdmin.from("space_members").select("banned").match({ space_id: spaceId, user_id: userId }).maybeSingle();
    if (membership?.banned) throw new Error("You are banned from this space");
    const { error } = await supabaseAdmin.from("space_members").upsert(
      { space_id: spaceId, user_id: userId, role: "member" },
      { onConflict: "space_id,user_id", ignoreDuplicates: true },
    );
    if (error) throw new Error("Could not join this space");
    return { spaceId };
  });

export const joinPublicSpace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ spaceId: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { data: sp } = await supabaseAdmin
      .from("spaces")
      .select("id, visibility")
      .eq("id", data.spaceId)
      .maybeSingle();
    if (!sp) throw new Error("Space not found");
    if (sp.visibility !== "public") throw new Error("Space is not public");
    const { data: membership } = await supabaseAdmin.from("space_members").select("banned").match({ space_id: sp.id, user_id: userId }).maybeSingle();
    if (membership?.banned) throw new Error("You are banned from this space");
    const { error } = await supabaseAdmin.from("space_members").upsert(
      { space_id: sp.id, user_id: userId, role: "member" },
      { onConflict: "space_id,user_id", ignoreDuplicates: true },
    );
    if (error) throw new Error("Could not join this space");
    return { spaceId: sp.id };
  });

export const startDm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ otherUserId: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    if (data.otherUserId === userId) throw new Error("Cannot DM yourself");
    // Find existing thread with exactly these two participants
    const { data: mine } = await supabaseAdmin
      .from("dm_participants")
      .select("thread_id")
      .eq("user_id", userId);
    const myIds = (mine ?? []).map((r) => r.thread_id);
    if (myIds.length) {
      const { data: shared } = await supabaseAdmin
        .from("dm_participants")
        .select("thread_id")
        .eq("user_id", data.otherUserId)
        .in("thread_id", myIds);
      if (shared && shared.length) return { threadId: shared[0].thread_id };
    }
    const { data: t, error } = await supabaseAdmin
      .from("dm_threads")
      .insert({})
      .select("id")
      .single();
    if (error || !t) throw new Error(error?.message ?? "Failed");
    await supabaseAdmin.from("dm_participants").insert([
      { thread_id: t.id, user_id: userId, accepted: true },
      { thread_id: t.id, user_id: data.otherUserId, accepted: false },
    ]);
    return { threadId: t.id };
  });

export const checkUsernameAvailable = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ username: z.string().min(2).max(32) }).parse(i))
  .handler(async ({ data }) => {
    const u = data.username.toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (u.length < 2) return { available: false };
    const { data: exists } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .ilike("username", u)
      .maybeSingle();
    return { available: !exists };
  });

export const loginWithIdentifier = createServerFn({ method: "POST" })
  .inputValidator((i) =>
    z
      .object({
        identifier: z.string().min(2).max(255),
        password: z.string().min(1).max(200),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    // Constant ~500ms delay regardless of outcome to mitigate brute-force / enumeration
    const startedAt = Date.now();
    const finish = async <T,>(fn: () => Promise<T>): Promise<T> => {
      try { return await fn(); } finally {
        const elapsed = Date.now() - startedAt;
        if (elapsed < 500) await new Promise((r) => setTimeout(r, 500 - elapsed));
      }
    };
    const GENERIC = "Invalid email/username or password";
    return finish(async () => {
    let email = data.identifier.trim();
    if (!email.includes("@")) {
      const u = email.toLowerCase().replace(/[^a-z0-9_]/g, "");
      if (u.length < 2) throw new Error(GENERIC);
      const { data: prof } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .ilike("username", u)
        .maybeSingle();
      if (!prof) throw new Error(GENERIC);
      const { data: userRes, error: uerr } = await supabaseAdmin.auth.admin.getUserById(prof.id);
      if (uerr || !userRes?.user?.email) throw new Error(GENERIC);
      email = userRes.user.email;
    }
    const SUPABASE_URL = process.env.SUPABASE_URL!;
    const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY!;
    const { createClient } = await import("@supabase/supabase-js");
    const tmp = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    });
    const { data: signIn, error } = await tmp.auth.signInWithPassword({ email, password: data.password });
    if (error || !signIn.session) throw new Error(GENERIC);
    return {
      access_token: signIn.session.access_token,
      refresh_token: signIn.session.refresh_token,
    };
    });
  });