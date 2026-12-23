/**
 * Verifikasi desa terhadap MySQL sungguhan: batas mode coba, pengajuan, peninjauan, satu wilayah satu akun, dan
 * penutupan aplikasi warga untuk desa belum terverifikasi. Butuh KEP_TEST_DATABASE_URL ke DB ber-nama "scratch"/"test".
 */
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

const URL_ = process.env.KEP_TEST_DATABASE_URL;
const enabled = Boolean(URL_ && /scratch|test/i.test(URL_.split("/").pop() ?? ""));
if (enabled) process.env.DATABASE_URL = URL_;

describe("Verifikasi desa (MySQL nyata)", { skip: enabled ? false : "KEP_TEST_DATABASE_URL tidak diisi / bukan DB scratch" }, () => {
  const prisma = new PrismaClient();
  const t = Date.now().toString(36).slice(-6);
  let gate: typeof import("../lib/village-verification/gate");
  let service: typeof import("../lib/village-verification/service");
  let search: typeof import("../app/api/mobile/v1/villages/search/route");
  const ids: number[] = [];
  const wilayah = `99.${String(Date.now() % 100).padStart(2, "0")}.01.${String(Date.now() % 10000).padStart(4, "0")}`;

  async function village(suffix: string) {
    const v = await prisma.village.create({
      data: {
        code: `VR${suffix}${t}`, name: `Verif ${suffix} ${t}`, district: "k", regency: "r", province: "p", address: "a",
        subscriptionPlan: "gratis", subscriptionStatus: "active", verificationStatus: "UNVERIFIED",
      },
    });
    ids.push(v.id);
    const u = await prisma.user.create({
      data: { villageId: v.id, email: `vr${suffix}${t}@uji.test`, password: "x", name: "Admin", role: "admin", aiCredits: 0 },
    });
    return { v, u };
  }
  const docs = (villageId: number) =>
    ["sk_jabatan", "surat_penunjukan"].map((kind) => ({ kind, name: `${kind}.pdf`, key: `village-verification/${villageId}/123e4567-e89b-12d3-a456-426614174000.pdf` }));
  const body = (villageId: number) => ({ position: "Sekretaris Desa", contactPhone: "081234567890", wilayahCode: wilayah, documents: docs(villageId) });
  const found = async (name: string) => {
    const res = await search.GET(new (await import("next/server")).NextRequest(`http://x/api/mobile/v1/villages/search?q=${encodeURIComponent(name)}`));
    return ((await res.json()) as { items: unknown[] }).items.length;
  };

  before(async () => {
    gate = await import("../lib/village-verification/gate");
    service = await import("../lib/village-verification/service");
    search = await import("../app/api/mobile/v1/villages/search/route");
  });
  after(async () => {
    for (const id of ids) await prisma.village.delete({ where: { id } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("mode coba: paling banyak 20 warga, dan tidak muncul di aplikasi warga", async () => {
    const { v } = await village("A");
    assert.equal(await gate.residentCapacityError(prisma, v.id, 20), null);
    assert.match((await gate.residentCapacityError(prisma, v.id, 21))!, /20 data warga/);
    assert.equal(await found(v.name), 0);
    assert.equal(gate.gateVerifiedVillage(v, "Impor")?.status, 403);
  });

  it("pengajuan butuh email terkonfirmasi; setelah disetujui semua terbuka dan kredit AI diberikan sekali", async () => {
    const { v, u } = await village("B");
    const early = await service.submitVerification(prisma, { villageId: v.id, userId: u.id, body: body(v.id) });
    assert.ok(!early.ok && early.status === 409);
    await prisma.user.update({ where: { id: u.id }, data: { emailVerifiedAt: new Date() } });

    const sent = await service.submitVerification(prisma, { villageId: v.id, userId: u.id, body: body(v.id) });
    assert.ok(sent.ok);
    const again = await service.submitVerification(prisma, { villageId: v.id, userId: u.id, body: body(v.id) });
    assert.ok(!again.ok && again.status === 409, "tidak bisa mengajukan dua kali");

    const done = await service.reviewVerification(prisma, { verificationId: sent.ok ? sent.data.id : 0, reviewerId: 1, decision: "approve", note: "Ditelepon" });
    assert.ok(done.ok, JSON.stringify(done));
    const row = await prisma.village.findUniqueOrThrow({ where: { id: v.id } });
    assert.equal(row.verificationStatus, "VERIFIED");
    assert.equal(row.verifiedWilayahCode, wilayah);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).aiCredits, 1000);
    assert.equal(await gate.residentCapacityError(prisma, v.id, 5000), null);
    assert.equal(await found(v.name), 1);
    const twice = await service.reviewVerification(prisma, { verificationId: sent.ok ? sent.data.id : 0, reviewerId: 1, decision: "reject", note: "ubah" });
    assert.ok(!twice.ok && twice.status === 409);
  });

  it("satu wilayah satu akun resmi; ditolak bisa mengajukan ulang", async () => {
    const { v, u } = await village("C");
    await prisma.user.update({ where: { id: u.id }, data: { emailVerifiedAt: new Date() } });
    const sent = await service.submitVerification(prisma, { villageId: v.id, userId: u.id, body: body(v.id) });
    assert.ok(sent.ok);
    const id = sent.ok ? sent.data.id : 0;
    const clash = await service.reviewVerification(prisma, { verificationId: id, reviewerId: 1, decision: "approve", note: "ok" });
    assert.ok(!clash.ok && clash.status === 409, JSON.stringify(clash));
    const noReason = await service.reviewVerification(prisma, { verificationId: id, reviewerId: 1, decision: "reject" });
    assert.ok(!noReason.ok && noReason.status === 400);
    assert.ok((await service.reviewVerification(prisma, { verificationId: id, reviewerId: 1, decision: "reject", note: "Wilayah sudah terdaftar" })).ok);
    assert.equal((await prisma.village.findUniqueOrThrow({ where: { id: v.id } })).verificationStatus, "REJECTED");
    assert.ok((await service.submitVerification(prisma, { villageId: v.id, userId: u.id, body: body(v.id) })).ok);
  });
});
