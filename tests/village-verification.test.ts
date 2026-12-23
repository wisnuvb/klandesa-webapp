import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createEmailConfirmToken, parseEmailConfirmToken, verifyEmailConfirmToken } from "../lib/village-verification/email-token";
import { documentKey, parseDocuments, sniffDocument } from "../lib/village-verification/documents";
import { isVillageVerified } from "../lib/village-verification/status";
import { resolveModuleAccess } from "../lib/modules/entitlements";
import { LENGKAP_INCLUDED_MODULE_IDS } from "../lib/billing/lengkap";
import { attendanceCapacityEnforced, staffLimitForPlan } from "../lib/attendance/capacity";
import { arsipBaseGbForPlan, validateArsipPurchase } from "../lib/digitalArchive/storage-limit";
import { capacityAddonPrice } from "../lib/attendance/addons";

const uuid = "123e4567-e89b-12d3-a456-426614174000";

describe("status verifikasi", () => {
  it("gagal tertutup: hanya VERIFIED yang lolos", () => {
    assert.equal(isVillageVerified({ verificationStatus: "VERIFIED" }), true);
    for (const v of [{ verificationStatus: "UNVERIFIED" }, { verificationStatus: "PENDING" }, {}, null]) {
      assert.equal(isVillageVerified(v), false);
    }
  });
});

describe("tautan konfirmasi email", () => {
  it("sah hanya untuk akun, email, dan masa berlaku yang sama", () => {
    const now = Date.now();
    const token = createEmailConfirmToken(7, "Budi@Desa.id", now);
    assert.equal(parseEmailConfirmToken(token)?.userId, 7);
    assert.equal(verifyEmailConfirmToken(token, "budi@desa.id", now), true);
    assert.equal(verifyEmailConfirmToken(token, "lain@desa.id", now), false);
    assert.equal(verifyEmailConfirmToken(token.replace(/^7\./, "8."), "budi@desa.id", now), false);
    assert.equal(verifyEmailConfirmToken(token, "budi@desa.id", now + 8 * 86_400_000), false);
    assert.equal(verifyEmailConfirmToken("x.y.z", "budi@desa.id", now), false);
  });
});

describe("dokumen verifikasi", () => {
  it("jenis berkas dibaca dari isinya", () => {
    assert.equal(sniffDocument(new TextEncoder().encode("%PDF-1.7"))?.ext, "pdf");
    assert.equal(sniffDocument(new Uint8Array([0xff, 0xd8, 0xff, 0]))?.ext, "jpg");
    assert.equal(sniffDocument(new TextEncoder().encode("<svg onload=alert(1)>")), null);
  });
  it("kedua dokumen wajib dan kuncinya harus milik desa sendiri", () => {
    const docs = (villageId: number) => [
      { kind: "sk_jabatan", key: documentKey(villageId, uuid, "pdf"), name: "sk.pdf" },
      { kind: "surat_penunjukan", key: documentKey(villageId, uuid, "jpg"), name: "../<x>.jpg" },
    ];
    const ok = parseDocuments(docs(5), 5);
    assert.ok(ok.ok && ok.value[0].mime === "application/pdf" && !ok.value[1].name.includes("<"));
    assert.equal(parseDocuments(docs(6), 5).ok, false, "berkas desa lain ditolak");
    assert.equal(parseDocuments(docs(5).slice(0, 1), 5).ok, false);
    assert.equal(parseDocuments("x", 5).ok, false);
  });
});

describe("paket gratis", () => {
  const access = (moduleId: string) =>
    resolveModuleAccess(moduleId, { subscriptionPlan: "gratis", subscriptionStatus: "active", subscriptionReadable: true, activeAddons: [] });

  it("semua modul kerja terbuka tanpa batas dan tanpa tawaran add-on", () => {
    for (const id of LENGKAP_INCLUDED_MODULE_IDS) {
      const a = access(id);
      assert.equal(a.entitled, true, id);
      assert.ok(!a.hasResourceLimit, id);
      assert.equal(a.addonMonthlyFee, null, id);
    }
  });
  it("yang berbayar tetap berbayar: absensi 5 perangkat, arsip 1 GB", () => {
    assert.equal(staffLimitForPlan("gratis"), 5);
    assert.equal(attendanceCapacityEnforced("gratis"), true);
    assert.ok(capacityAddonPrice("gratis", "starter") > 0);
    assert.equal(arsipBaseGbForPlan("gratis"), 1);
    assert.equal(validateArsipPurchase({ plan: "gratis", tierCode: "starter", active: null }).ok, true);
  });
});
