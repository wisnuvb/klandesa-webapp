-- PHASE 16: model freemium - verifikasi desa. Hanya MENAMBAH kolom/tabel. Jalankan SEBELUM deploy kode.
-- Semua desa yang sudah ada otomatis berstatus VERIFIED (nilai bawaan kolom).

-- AlterTable
ALTER TABLE `villages` ADD COLUMN `verificationStatus` VARCHAR(12) NOT NULL DEFAULT 'VERIFIED',
    ADD COLUMN `verifiedAt` DATETIME(3) NULL,
    ADD COLUMN `verifiedWilayahCode` VARCHAR(20) NULL;

-- AlterTable
ALTER TABLE `users` ADD COLUMN `emailVerifiedAt` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `village_verifications` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `villageId` INTEGER NOT NULL,
    `submittedById` INTEGER NOT NULL,
    `position` VARCHAR(120) NOT NULL,
    `contactPhone` VARCHAR(30) NOT NULL,
    `officialContact` VARCHAR(255) NULL,
    `wilayahCode` VARCHAR(20) NULL,
    `documents` JSON NOT NULL,
    `status` VARCHAR(10) NOT NULL DEFAULT 'PENDING',
    `reviewNote` VARCHAR(500) NULL,
    `reviewedById` INTEGER NULL,
    `reviewedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `village_verifications_status_createdAt_idx`(`status`, `createdAt`),
    INDEX `village_verifications_villageId_createdAt_idx`(`villageId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `villages_verifiedWilayahCode_key` ON `villages`(`verifiedWilayahCode`);

-- AddForeignKey
ALTER TABLE `village_verifications` ADD CONSTRAINT `village_verifications_villageId_fkey` FOREIGN KEY (`villageId`) REFERENCES `villages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
