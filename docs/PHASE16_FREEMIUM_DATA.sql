-- PHASE 16 (data, jalankan SETELAH deploy): desa yang sudah terkunci karena uji coba/langganan habis dibuka lagi di paket gratis.
-- Desa yang masih trial/aktif tidak perlu disentuh: kode memindahkannya otomatis saat masa berlakunya habis.
-- 'cancelled' dan desa nonaktif (isActive = 0) tidak disentuh. Bila ada desa 'inactive' yang SENGAJA Anda kunci lewat admin,
-- keluarkan dari daftar di bawah sebelum menjalankan.
--
-- 1) Lihat dulu siapa yang akan berubah.
SELECT id, code, name, subscriptionPlan, subscriptionStatus, subscriptionExpiry FROM villages
 WHERE isActive = 1 AND subscriptionStatus IN ('inactive', 'grace');

-- 2) Cadangan untuk membatalkan.
CREATE TABLE village_plan_backup_phase16 AS
SELECT id, subscriptionPlan, subscriptionStatus, subscriptionExpiry, storageLimit FROM villages
 WHERE isActive = 1 AND subscriptionStatus IN ('inactive', 'grace');

-- 3) Pindahkan. Kuota arsip hanya diturunkan ke 1 GB bila pemakaiannya masih di bawah 1 GB.
UPDATE villages v JOIN village_plan_backup_phase16 b ON b.id = v.id
   SET v.subscriptionPlan = 'gratis', v.subscriptionStatus = 'active', v.subscriptionExpiry = NULL,
       v.storageLimit = IF(v.storageUsed < 1, 1, v.storageLimit);

-- Membatalkan:
-- UPDATE villages v JOIN village_plan_backup_phase16 b ON b.id = v.id
--    SET v.subscriptionPlan = b.subscriptionPlan, v.subscriptionStatus = b.subscriptionStatus,
--        v.subscriptionExpiry = b.subscriptionExpiry, v.storageLimit = b.storageLimit;
