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

// Sandbox giving adapter: records the gift in Finance and emails a receipt.
// Replace this handler with a live South African provider (PayFast / Ozow) later —
// the app only depends on { ok, id, amountCents, fund } coming back.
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
    const service = context.getBase44().asServiceRole;
    const donatedAt = new Date().toISOString();
    const donorName = context.user.full_name || context.user.email;

    const txn = await service.entities.Transaction.create({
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
    });

    // A receipt failure must not lose the gift that is already recorded.
    try {
      await service.integrations.Core.SendEmail({
        to: context.user.email,
        subject: "Thank you for your gift — Rise-Up Bible Church",
        body: `Dear ${donorName},\n\nThank you for giving R${(data.amountCents / 100).toLocaleString("en-ZA")} to the ${data.fund} fund.\n\nReference: ${txn.id}\nMethod: ${data.method}\nDate: ${new Date(donatedAt).toUTCString()}\n\n“Every man according as he purposeth in his heart, so let him give.” — 2 Corinthians 9:7\n\nRise-Up Bible Church`,
      });
    } catch {
      // receipt is best effort
    }

    return { ok: true, id: txn.id, amountCents: data.amountCents, fund: data.fund };
  });

export const getMyGiving = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const service = context.getBase44().asServiceRole;
    const page = await service.entities.Transaction.filter(
      { donor_email: context.user.email, source: "app" },
      { sort: "-occurred_at", limit: 100 },
    );
    return (page.items || []).map((t) => ({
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
    const service = context.getBase44().asServiceRole;
    const email = String(context.user.email || "").toLowerCase();
    // The member's own name (and everything else they enter) lives on the directory
    // record — the app user's full_name can't be edited — so never overwrite it here.
    const payload = {
      user_id: context.user.id,
      email,
      avatar_url: context.user.avatar_url || "",
    };

    const byUser = await service.entities.Member.filter({ user_id: context.user.id }, { limit: 1 });
    const existing = (byUser.items || [])[0] ||
      (await service.entities.Member.filter({ email }, { limit: 1 })).items?.[0];

    if (existing) {
      const patch = existing.full_name ? payload : { ...payload, full_name: context.user.full_name || "" };
      await service.entities.Member.update(existing.id, patch);
      return { ok: true, id: existing.id };
    }

    const created = await service.entities.Member.create({
      ...payload,
      full_name: context.user.full_name || "",
      member_role: context.user.role === "admin" ? "admin" : "member",
      status: "active",
      joined_at: new Date().toISOString(),
    });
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
    const client = context.getBase44();
    const email = data.email.trim().toLowerCase();
    await client.users.inviteUser(email, "user");

    const service = client.asServiceRole;
    const page = await service.entities.Member.filter({ email }, { limit: 1 });
    const existing = (page.items || [])[0];
    if (existing) {
      await service.entities.Member.update(existing.id, {
        member_role: data.memberRole,
        status: "active",
      });
    } else {
      await service.entities.Member.create({
        email,
        full_name: "",
        member_role: data.memberRole,
        status: "active",
        joined_at: new Date().toISOString(),
      });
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
    const service = context.getBase44().asServiceRole;
    await service.entities.Member.update(data.memberId, patch);
    return { ok: true };
  });

// The signed-in member's own directory record (their profile).
export const getMyProfile = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const service = context.getBase44().asServiceRole;
    const email = String(context.user.email || "").toLowerCase();
    const byUser = await service.entities.Member.filter({ user_id: context.user.id }, { limit: 1 });
    const mine = (byUser.items || [])[0];
    if (mine) return mine;
    const byEmail = await service.entities.Member.filter({ email }, { limit: 1 });
    return (byEmail.items || [])[0] || null;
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
    const service = context.getBase44().asServiceRole;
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

    const byUser = await service.entities.Member.filter({ user_id: context.user.id }, { limit: 1 });
    const existing = (byUser.items || [])[0] ||
      (await service.entities.Member.filter({ email }, { limit: 1 })).items?.[0];

    if (existing) {
      return service.entities.Member.update(existing.id, { ...patch, user_id: context.user.id, email });
    }

    return service.entities.Member.create({
      ...patch,
      user_id: context.user.id,
      email,
      member_role: context.user.role === "admin" ? "admin" : "member",
      status: "active",
      joined_at: new Date().toISOString(),
    });
  });