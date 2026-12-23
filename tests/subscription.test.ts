import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  getSubscriptionDaysRemaining,
  getSubscriptionPhaseInfo,
  isVillagePaidSubscriptionActive,
  isVillageSubscriptionReadable,
  isVillageSubscriptionWritable,
  resolveSubscriptionPhase,
} from "../lib/subscription.ts";

const MS_DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 5, 18, 12, 0, 0);

describe("subscription phase machine", () => {
  it("trial aktif → readable & writable", () => {
    const village = {
      subscriptionStatus: "trial",
      subscriptionExpiry: new Date(now + 5 * MS_DAY),
    };
    assert.equal(resolveSubscriptionPhase(village, now), "trial");
    assert.equal(isVillageSubscriptionReadable(village, now), true);
    assert.equal(isVillageSubscriptionWritable(village, now), true);
  });

  it("trial habis → paket gratis (tetap bisa menulis)", () => {
    const village = {
      subscriptionStatus: "trial",
      subscriptionExpiry: new Date(now - 1),
    };
    assert.equal(resolveSubscriptionPhase(village, now), "active");
    assert.equal(isVillageSubscriptionReadable(village, now), true);
    assert.equal(isVillageSubscriptionWritable(village, now), true);
    assert.equal(isVillagePaidSubscriptionActive(village, now), false);
  });

  it("tenggang habis dan langganan berbayar habis → paket gratis", () => {
    const village = {
      subscriptionStatus: "grace",
      subscriptionExpiry: new Date(now - 1),
    };
    assert.equal(resolveSubscriptionPhase(village, now), "active");
    assert.equal(resolveSubscriptionPhase({ subscriptionStatus: "active", subscriptionExpiry: new Date(now - 1) }, now), "active");
  });

  it("dibatalkan atau dimatikan admin tetap terkunci", () => {
    for (const subscriptionStatus of ["cancelled", "inactive"]) {
      assert.equal(resolveSubscriptionPhase({ subscriptionStatus, subscriptionExpiry: null }, now), "inactive");
    }
  });

  it("paket gratis: aktif tanpa masa berlaku, tidak dihitung berbayar", () => {
    const village = { subscriptionPlan: "gratis", subscriptionStatus: "active", subscriptionExpiry: null };
    assert.equal(isVillageSubscriptionWritable(village, now), true);
    assert.equal(isVillagePaidSubscriptionActive(village, now), false);
  });

  it("active paid → readable & writable", () => {
    const village = {
      subscriptionStatus: "active",
      subscriptionExpiry: new Date(now + 30 * MS_DAY),
    };
    const info = getSubscriptionPhaseInfo(village, now);
    assert.equal(info.phase, "active");
    assert.equal(info.writable, true);
    assert.equal(getSubscriptionDaysRemaining(village, now), 30);
  });
});
