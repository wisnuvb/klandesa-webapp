import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { activityBand, DAY_MS, laterDate } from "../lib/platform/activity";
import { parseAccountSearch } from "../lib/platform/accounts/validate";

const NOW = Date.UTC(2026, 10, 30, 12);
const ago = (days: number) => new Date(NOW - days * DAY_MS);

describe("Aktivitas desa/akun (panel platform)", () => {
  it("pita aktivitas: ≤7 aktif, ≤30 kurang aktif, lebih = tidak aktif, kosong = belum pernah", () => {
    assert.equal(activityBand(ago(0), NOW), "active");
    assert.equal(activityBand(ago(7), NOW), "active");
    assert.equal(activityBand(ago(8), NOW), "low");
    assert.equal(activityBand(ago(30), NOW), "low");
    assert.equal(activityBand(ago(31), NOW), "inactive");
    assert.equal(activityBand(null, NOW), "never");
  });
  it("laterDate memilih yang terbaru dan mentoleransi null", () => {
    assert.equal(laterDate(null, null), null);
    assert.equal(laterDate(ago(5), null)?.getTime(), ago(5).getTime());
    assert.equal(laterDate(null, ago(5))?.getTime(), ago(5).getTime());
    assert.equal(laterDate(ago(5), ago(2))?.getTime(), ago(2).getTime());
    assert.equal(laterDate(ago(2), ago(5))?.getTime(), ago(2).getTime());
  });
  it("urutan akun: bawaan null, nilai sah diterima, nilai asing ditolak", () => {
    const d = parseAccountSearch(new URLSearchParams(""));
    assert.ok(d.ok && d.value.sort === null && d.value.dir === "desc");
    const ok = parseAccountSearch(new URLSearchParams("sort=lastActiveAt&dir=asc"));
    assert.ok(ok.ok && ok.value.sort === "lastActiveAt" && ok.value.dir === "asc");
    assert.equal(parseAccountSearch(new URLSearchParams("sort=password")).ok, false);
    const weirdDir = parseAccountSearch(new URLSearchParams("sort=name&dir=sideways"));
    assert.ok(weirdDir.ok && weirdDir.value.dir === "desc");
  });
});
