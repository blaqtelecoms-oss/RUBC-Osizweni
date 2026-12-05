import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";

export const getServerInfo = createServerFn({ method: "GET" }).handler(async () => ({
  renderedAt: new Date().toISOString(),
}));

const MEMBER_ROLES = ["member", "volunteer", "leader", "pastor", "admin"];
const SERVING_ROLES = [
  "member",
  "usher",
  "worship_minister",
  "media_team",
  "children_ministry",
  "youth_ministry",
  "hospitality",
  "prayer_team",
  "other",
];
const FUNDS = ["Tithe", "Offering", "Building Fund", "Missions"];
const METHODS = ["Card", "Instant EFT", "Mobile wallet"];

function assertAdmin(context) {
  if (context.user?.role !== "admin") {
    throw Object.assign(new Error("Only church admins can do that."), { status: 403 });
  }
}

function serviceClient(context) {
  const service = context.getSupabase().service;
  if (!service) throw new Error("Set SUPABASE_SERVICE_ROLE_KEY for this server operation.");
  return service;
}

async function findMemberByUserOrEmail(service, user) {
  const byUser = await service.from("members").select("*").eq("user_id", user.id).limit(1).maybeSingle();
  if (byUser.error) throw byUser.error;
  if (byUser.data) return byUser.data;

  const email = String(user.email || "").toLowerCase();
  if (!email) return null;
  const byEmail = await service.from("members").select("*").eq("email", email).limit(1).maybeSingle();
  if (byEmail.error) throw byEmail.error;
  return byEmail.data;
}

// Records a gift in Supabase Finance. Payment processing and receipts are not
// configured here, so this endpoint does not claim that a charge was collected.
export const recordDonation = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      amountCents: z.number().int().min(100).max(5000000),
      fund: z.enum(FUNDS),
      method: z.enum(METHODS),
      note: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const service = serviceClient(context);
    const donatedAt = new Date().toISOString();
    const donorName = context.user.full_name || context.user.email;

    const { data: txn, error } = await service.from("transactions").insert({
      type: "income",
      amount_cents: data.amountCents,
      currency: "ZAR",
      fund: data.fund,
      description: data.note?.trim() ? data.note.trim() : `${data.fund} gift`,
      method: data.method,
      status: "completed",
      source: "app",
      occurred_at: donatedAt,
      donor_name: donorName,
      donor_email: context.user.email,
    }).select("id").single();
    if (error) throw error;

    return { ok: true, id: txn.id, amountCents: data.amountCents, fund: data.fund };
  });

export const getMyGiving = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const service = serviceClient(context);
    const { data, error } = await service
      .from("transactions")
      .select("id,amount_cents,fund,method,occurred_at,status")
      .eq("donor_email", context.user.email)
      .eq("source", "app")
      .order("occurred_at", { ascending: false })
      .limit(100);
    if (error) throw error;
    return (data || []).map((t) => ({
      id: t.id,
      amount_cents: t.amount_cents,
      fund: t.fund,
      method: t.method,
      occurred_at: t.occurred_at,
      status: t.status,
    }));
  });

// Keeps the church directory in step with the signed-in member.
export const syncMyProfile = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const service = serviceClient(context);
    const email = String(context.user.email || "").toLowerCase();
    // The member's own name (and everything else they enter) lives on the directory
    // record — the app user's full_name can't be edited — so never overwrite it here.
    const payload = {
      user_id: context.user.id,
      email,
      avatar_url: context.user.avatar_url || "",
    };

    const existing = await findMemberByUserOrEmail(service, context.user);

    if (existing) {
      const patch = existing.full_name ? payload : { ...payload, full_name: context.user.full_name || "" };
      const { error } = await service.from("members").update(patch).eq("id", existing.id);
      if (error) throw error;
      return { ok: true, id: existing.id };
    }

    const { data: created, error } = await service.from("members").insert({
      ...payload,
      full_name: context.user.full_name || "",
      member_role: context.user.role === "admin" ? "admin" : "member",
      status: "active",
      joined_at: new Date().toISOString(),
    }).select("id").single();
    if (error) throw error;
    return { ok: true, id: created.id };
  });

export const inviteMember = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      email: z.string().email(),
      memberRole: z.enum(MEMBER_ROLES),
    }),
  )
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const { service } = context.getSupabase();
    if (!service) throw new Error("Set SUPABASE_SERVICE_ROLE_KEY to send member invitations.");
    const email = data.email.trim().toLowerCase();
    const { data: invitation, error: inviteError } = await service.auth.admin.inviteUserByEmail(email);
    if (inviteError) throw inviteError;

    const { data: existing, error: lookupError } = await service
      .from("members")
      .select("id")
      .eq("email", email)
      .limit(1)
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (existing) {
      const { error } = await service.from("members").update({
        member_role: data.memberRole,
        status: "active",
      }).eq("id", existing.id);
      if (error) throw error;
    } else {
      const { error } = await service.from("members").insert({
        ...(invitation?.user?.id ? { user_id: invitation.user.id } : {}),
        email,
        full_name: "",
        member_role: data.memberRole,
        status: "active",
        joined_at: new Date().toISOString(),
      });
      if (error) throw error;
    }
    return { ok: true };
  });

export const updateMember = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      memberId: z.string().min(1),
      memberRole: z.enum(MEMBER_ROLES).optional(),
      status: z.enum(["active", "inactive"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const patch = {};
    if (data.memberRole) patch.member_role = data.memberRole;
    if (data.status) patch.status = data.status;
    if (!Object.keys(patch).length) return { ok: true };
    const service = serviceClient(context);
    const { data: updated, error } = await service
      .from("members")
      .update(patch)
      .eq("id", data.memberId)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!updated) throw Object.assign(new Error("Member not found."), { status: 404 });
    return { ok: true };
  });

// The signed-in member's own directory record (their profile).
export const getMyProfile = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    return findMemberByUserOrEmail(serviceClient(context), context.user);
  });

export const saveMyProfile = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      first_name: z.string().trim().min(1).max(80),
      last_name: z.string().trim().min(1).max(80),
      phone: z.string().trim().max(40).optional().default(""),
      address_line1: z.string().trim().max(160).optional().default(""),
      address_line2: z.string().trim().max(160).optional().default(""),
      city: z.string().trim().max(80).optional().default(""),
      province: z.string().trim().max(80).optional().default(""),
      postal_code: z.string().trim().max(20).optional().default(""),
      serving_role: z.enum(SERVING_ROLES).optional().default("member"),
    }),
  )
  .handler(async ({ data, context }) => {
    const service = serviceClient(context);
    const email = String(context.user.email || "").toLowerCase();
    const patch = {
      first_name: data.first_name,
      last_name: data.last_name,
      full_name: `${data.first_name} ${data.last_name}`.trim(),
      phone: data.phone,
      address_line1: data.address_line1,
      address_line2: data.address_line2,
      city: data.city,
      province: data.province,
      postal_code: data.postal_code,
      serving_role: data.serving_role,
      onboarding_complete: true,
    };

    const existing = await findMemberByUserOrEmail(service, context.user);

    if (existing) {
      const { data, error } = await service
        .from("members")
        .update({ ...patch, user_id: context.user.id, email })
        .eq("id", existing.id)
        .select("*")
        .single();
      if (error) throw error;
      return data;
    }

    const { data: savedMember, error } = await service.from("members").insert({
      ...patch,
      user_id: context.user.id,
      email,
      member_role: context.user.role === "admin" ? "admin" : "member",
      status: "active",
      joined_at: new Date().toISOString(),
    }).select("*").single();
    if (error) throw error;
    return savedMember;
  });