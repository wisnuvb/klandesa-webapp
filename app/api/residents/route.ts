import { lifeStatusWhere, parseLifeStatus } from "@/lib/residents/life-status";
import { requireVillageApiContext } from "@/lib/api-village-context";
import { parsePageParams } from "@/lib/http/pagination";
import { auditWeb } from "@/lib/audit/web-audit";
import { pickSummary } from "@/lib/audit/diff";
import type { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { residentCapacityError } from "@/lib/village-verification/gate";
import { VERIFICATION_PATH, VILLAGE_UNVERIFIED_CODE } from "@/lib/village-verification/status";
import { runKependudukanSync, syncResidents } from "@/lib/kependudukan/sync";
import {
  getEducationLevel,
  getJob,
  getKKRelationshipStatus,
  getMaritalStatus,
} from "@/utils";
import {
  isVillageSubscriptionActive,
  subscriptionBlockedResponse,
} from "@/lib/subscription";
import { emitWebhookEvent } from "@/lib/webhooks/deliver";
import { parseExtraFields } from "@/lib/residents/extra-fields";
import { normalizeGender } from "@/lib/residents/gender";

function mapReligionId(id: string) {
  const map: Record<string, string> = {
    "1": "Islam",
    "2": "Kristen",
    "3": "Katolik",
    "4": "Hindu",
    "5": "Buddha",
    "6": "Konghucu",
  };
  return map[id] ?? id;
}

export async function POST(req: NextRequest) {
  try {
    const loaded = await requireVillageApiContext(req);
    if (!loaded.ok) return loaded.response;
    const { village } = loaded.ctx;
    const body = await req.json();
    if (!isVillageSubscriptionActive(village)) {
      return subscriptionBlockedResponse(village);
    }
    const extra = parseExtraFields(body);
    if (!extra.ok) return NextResponse.json({ error: extra.error }, { status: 400 });

    // Basic validation
    const required = [
      "name",
      "id_number",
      "birthplace",
      "date_of_birth",
      "gender",
      "address",
    ];
    const missing = required.filter((k) => !body[k]);
    if (missing.length) {
      return NextResponse.json(
        { error: `Field wajib: ${missing.join(", ")}` },
        { status: 400 },
      );
    }

    const gender = normalizeGender(body.gender);
    if (!gender) {
      return NextResponse.json({ error: "Jenis kelamin harus Laki-laki atau Perempuan" }, { status: 400 });
    }

    const nik: string = String(body.id_number);
    // Check resident conflict within village
    const existingResident = await prisma.resident.findFirst({
      where: { villageId: village.id, nik },
      select: { id: true },
    });
    if (existingResident) {
      return NextResponse.json(
        { error: "Resident dengan NIK ini sudah ada di desa" },
        { status: 409 },
      );
    }

    const residentData = {
      villageId: village.id,
      nik,
      kk: body.family_card_number || null,
      name: String(body.name),
      birthplace: String(body.birthplace),
      birthDate: new Date(body.date_of_birth),
      gender,
      bloodType: body.blood_type_id || null,
      religion: mapReligionId(String(body.religion_id ?? "")),
      maritalStatus: getMaritalStatus(String(body.marital_status ?? "")),
      familyRole: getKKRelationshipStatus(body.status_family_id ?? ""),
      address: String(body.address),
      rt: body.rt || null,
      rw: body.rw || null,
      hamlet: body.hamlet || null,
      occupation: getJob(Number(body.job_id ?? 0)),
      education: getEducationLevel(Number(body.education_id ?? 0)),
      phone: body.phone_number || null,
      email: body.email || null,
      isAlive: String(body.is_live ?? "Y") === "Y",
      ...extra.data,
    };

    const capacity = await residentCapacityError(prisma, village.id);
    if (capacity) {
      return NextResponse.json({ error: capacity, code: VILLAGE_UNVERIFIED_CODE, verificationUrl: VERIFICATION_PATH }, { status: 403 });
    }

    // Mendaftarkan warga TIDAK membuat akun login. Dulu `email`+`password` dari body membuat `User` (role "citizen", sandi
    // tanpa validasi) yang lolos sebagai staf dan tak tampak di daftar akun admin; akun login dibuat lewat Data Perangkat
    // (/akses-pengguna), warga mendaftar sendiri di aplikasi mobile. Kolom `email` tetap tersimpan sebagai data warga.
    const resident = await prisma.resident.create({ data: residentData });
    const result = { resident, user: null as { id: number } | null };

    emitWebhookEvent(village.id, "penduduk.dibuat", { residentId: result.resident.id });
    await auditWeb(req, loaded.ctx, "create", "residents", result.resident.id, {
      ...pickSummary(result.resident as unknown as Record<string, unknown>, ["rt", "rw", "familyRole", "isAlive"]),
    });

    await runKependudukanSync(loaded.ctx.village, "create", (db) => syncResidents(db, loaded.ctx.village.id, [result.resident.id]));

    return NextResponse.json(result, { status: 201 });
  } catch (err: unknown) {
    console.error("POST /api/residents error:", err);
    return NextResponse.json(
      { error: "Terjadi kesalahan server" },
      { status: 500 },
    );
  }
}

export async function GET(req: NextRequest) {
  try {
    const loaded = await requireVillageApiContext(req);
    if (!loaded.ok) return loaded.response;
    const { village } = loaded.ctx;

    const url = new URL(req.url);
    // pageSize dibatasi (maks 200: dipakai halaman PKK); sebelumnya tak terbatas -> pageSize=100000 menarik seluruh warga.
    const { page, pageSize } = parsePageParams(url.searchParams, { defaultPageSize: 10, maxPageSize: 200 });
    const sortKey = url.searchParams.get("sortKey") ?? undefined;
    const sortOrder =
      (url.searchParams.get("sortOrder") as "asc" | "desc") ?? undefined;
    const search = url.searchParams.get("search") ?? undefined;
    const gender = url.searchParams.get("gender") ?? undefined;
    const status = url.searchParams.get("status") ?? undefined;
    const religion = url.searchParams.get("religion") ?? undefined;
    const ethnicity = url.searchParams.get("ethnicity") ?? undefined;
    const education = url.searchParams.get("education") ?? undefined;
    const occupation = url.searchParams.get("occupation") ?? undefined;
    const familyRole = url.searchParams.get("familyRole") ?? undefined;
    const hamlet = url.searchParams.get("hamlet") ?? undefined;
    const rt = url.searchParams.get("rt") ?? undefined;
    const rw = url.searchParams.get("rw") ?? undefined;
    const ageMin = url.searchParams.get("ageMin") ?? undefined;
    const ageMax = url.searchParams.get("ageMax") ?? undefined;
    const isDisability = url.searchParams.get("isDisability") ?? undefined;
    const isBpjsKis = url.searchParams.get("isBpjsKis") ?? undefined;
    const isStunting = url.searchParams.get("isStunting") ?? undefined;
    const isPregnant = url.searchParams.get("isPregnant") ?? undefined;
    // Opsional: tanpa parameter ini daftar TIDAK difilter (pemilih warga di formulir lain bergantung pada itu).
    const lifeStatus = parseLifeStatus(url.searchParams.get("lifeStatus"));
    if (lifeStatus === null) {
      return NextResponse.json({ error: "lifeStatus tidak valid" }, { status: 400 });
    }

    if (!isVillageSubscriptionActive(village)) {
      return subscriptionBlockedResponse(village);
    }

    const where: Prisma.ResidentWhereInput = { villageId: village.id, ...(lifeStatus ? lifeStatusWhere(lifeStatus) : {}) };
    if (search) {
      where.OR = [
        { name: { contains: search } },
        { nik: { contains: search } },
        { kk: { contains: search } },
      ];
    }
    if (gender && (gender === "Laki-laki" || gender === "Perempuan")) {
      where.gender = gender;
    }
    if (
      status &&
      ["Belum Menikah", "Menikah", "Cerai Hidup", "Cerai Mati"].includes(status)
    ) {
      where.maritalStatus = status;
    }
    if (religion) where.religion = religion;
    if (ethnicity) where.ethnicity = ethnicity;
    if (education) where.education = education;
    if (occupation) where.occupation = occupation;
    if (familyRole) where.familyRole = familyRole;
    if (hamlet) where.hamlet = { contains: hamlet };
    if (rt) where.rt = rt;
    if (rw) where.rw = rw;
    if (ageMin || ageMax) {
      const today = new Date();
      const birthDateFilter: Prisma.DateTimeFilter = {};
      if (ageMax) {
        const minBirth = new Date(today);
        minBirth.setFullYear(today.getFullYear() - Number(ageMax) - 1);
        birthDateFilter.gte = minBirth;
      }
      if (ageMin) {
        const maxBirth = new Date(today);
        maxBirth.setFullYear(today.getFullYear() - Number(ageMin));
        birthDateFilter.lte = maxBirth;
      }
      where.birthDate = birthDateFilter;
    }
    if (isDisability === "true") where.isDisability = true;
    else if (isDisability === "false") where.isDisability = false;
    if (isBpjsKis === "true") where.isBpjsKis = true;
    else if (isBpjsKis === "false") where.isBpjsKis = false;
    if (isStunting === "true") where.isStunting = true;
    else if (isStunting === "false") where.isStunting = false;
    if (isPregnant === "true") where.isPregnant = true;
    else if (isPregnant === "false") where.isPregnant = false;

    let orderBy: Prisma.ResidentOrderByWithRelationInput | undefined = undefined;
    if (sortKey) {
      let key = sortKey;
      if (sortKey === "id_number") key = "nik";
      else if (sortKey === "family_card_number") key = "kk";
      else if (sortKey === "marital_status") key = "maritalStatus";
      else if (sortKey === "education_id") key = "education";
      else if (sortKey === "job_id") key = "occupation";
      else if (sortKey === "age" || sortKey === "birthDate") key = "birthDate";

      if (key === "birthDate") {
        orderBy = { birthDate: sortOrder === "asc" ? "desc" : "asc" };
      } else {
        orderBy = { [key]: sortOrder ?? "asc" };
      }
    }

    const [rows, total] = await Promise.all([
      prisma.resident.findMany({
        where,
        orderBy: orderBy ?? { createdAt: "desc" },
        skip: Math.max(0, (page - 1) * pageSize),
        take: Math.max(1, pageSize),
      }),
      prisma.resident.count({ where }),
    ]);

    // Return as-is; frontend maps fields
    return NextResponse.json({ rows, total });
  } catch (err) {
    console.error("GET /api/residents error:", err);
    return NextResponse.json(
      { error: "Terjadi kesalahan server" },
      { status: 500 },
    );
  }
}
