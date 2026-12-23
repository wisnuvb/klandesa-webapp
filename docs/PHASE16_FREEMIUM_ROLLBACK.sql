-- Rollback PHASE 16. Kembalikan kode lama DULU, baru jalankan ini. Menghapus data pengajuan verifikasi.
DROP TABLE IF EXISTS `village_verifications`;
ALTER TABLE `users` DROP COLUMN `emailVerifiedAt`;
ALTER TABLE `villages` DROP INDEX `villages_verifiedWilayahCode_key`,
    DROP COLUMN `verificationStatus`, DROP COLUMN `verifiedAt`, DROP COLUMN `verifiedWilayahCode`;
