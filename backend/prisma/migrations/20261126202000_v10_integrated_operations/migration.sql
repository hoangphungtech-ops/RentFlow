ALTER TABLE `Property`
  ADD COLUMN `clusterName` VARCHAR(80) NULL,
  ADD COLUMN `bankBin` VARCHAR(6) NULL,
  ADD COLUMN `bankAccount` VARCHAR(19) NULL,
  ADD COLUMN `bankAccountName` VARCHAR(50) NULL;

ALTER TABLE `User`
  ADD COLUMN `phone` VARCHAR(30) NULL;

ALTER TABLE `Payment`
  ADD COLUMN `confirmedById` CHAR(36) NULL,
  ADD INDEX `Payment_confirmedById_idx` (`confirmedById`),
  ADD CONSTRAINT `Payment_confirmedById_fkey`
    FOREIGN KEY (`confirmedById`) REFERENCES `User`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE `MeterReadingImage` (
  `id` CHAR(36) NOT NULL,
  `readingId` CHAR(36) NOT NULL,
  `kind` ENUM('ELECTRIC_START', 'ELECTRIC_END', 'WATER_START', 'WATER_END') NOT NULL,
  `storageKey` VARCHAR(80) NOT NULL,
  `mimeType` VARCHAR(40) NOT NULL DEFAULT 'image/webp',
  `sizeBytes` INTEGER NOT NULL,
  `width` INTEGER NOT NULL,
  `height` INTEGER NOT NULL,
  `capturedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `MeterReadingImage_storageKey_key` (`storageKey`),
  UNIQUE INDEX `MeterReadingImage_readingId_kind_key` (`readingId`, `kind`),
  INDEX `MeterReadingImage_readingId_idx` (`readingId`),
  PRIMARY KEY (`id`),
  CONSTRAINT `MeterReadingImage_readingId_fkey`
    FOREIGN KEY (`readingId`) REFERENCES `MeterReading`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
