ALTER TABLE `BookingRequest`
  MODIFY `status` ENUM('PENDING','APPROVED','REJECTED','CONFIRMED','EXPIRED') NOT NULL DEFAULT 'PENDING',
  ADD COLUMN `holdUntil` DATETIME(3) NULL;
UPDATE `BookingRequest` SET `holdUntil` = DATE_ADD(`updatedAt`, INTERVAL 48 HOUR) WHERE `holdFlag` = 1;
ALTER TABLE `Lease`
  ADD COLUMN `bookingId` CHAR(36) NULL,
  ADD UNIQUE INDEX `Lease_bookingId_key` (`bookingId`),
  ADD CONSTRAINT `Lease_bookingId_fkey` FOREIGN KEY (`bookingId`) REFERENCES `BookingRequest` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `Settlement`
  ADD COLUMN `additionalDue` DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN `evidence` VARCHAR(255) NULL;

CREATE TABLE `OrderDeposit` (
  `bookingId` CHAR(36) NOT NULL,
  `reference` VARCHAR(28) NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  `status` ENUM('WAITING','REPORTED','CONFIRMED','APPLIED','EXPIRED','REFUND_DUE','REFUNDED') NOT NULL DEFAULT 'WAITING',
  `method` ENUM('CASH','TRANSFER','DEPOSIT') NULL,
  `paymentEvidence` VARCHAR(255) NULL,
  `refundEvidence` VARCHAR(255) NULL,
  `confirmedAt` DATETIME(3) NULL,
  `confirmedBy` CHAR(36) NULL,
  `appliedLeaseId` CHAR(36) NULL,
  PRIMARY KEY (`bookingId`),
  UNIQUE INDEX `OrderDeposit_reference_key` (`reference`),
  UNIQUE INDEX `OrderDeposit_appliedLeaseId_key` (`appliedLeaseId`),
  CONSTRAINT `OrderDeposit_bookingId_fkey` FOREIGN KEY (`bookingId`) REFERENCES `BookingRequest` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `OrderDeposit_appliedLeaseId_fkey` FOREIGN KEY (`appliedLeaseId`) REFERENCES `Lease` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `OperatingExpense` (
  `id` CHAR(36) NOT NULL,
  `propertyId` CHAR(36) NOT NULL,
  `actorId` CHAR(36) NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  `occurredOn` DATETIME(3) NOT NULL,
  `category` VARCHAR(30) NOT NULL,
  `description` VARCHAR(255) NOT NULL,
  `evidence` VARCHAR(255) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `OperatingExpense_propertyId_occurredOn_idx` (`propertyId`, `occurredOn`),
  CONSTRAINT `OperatingExpense_propertyId_fkey` FOREIGN KEY (`propertyId`) REFERENCES `Property` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
