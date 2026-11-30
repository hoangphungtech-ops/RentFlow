ALTER TABLE Payment
  MODIFY status ENUM('PENDING','CONFIRMED','REVERSED','INVALID') NOT NULL DEFAULT 'PENDING',
  ADD COLUMN confirmedById CHAR(36) NULL,
  ADD COLUMN reviewReason VARCHAR(255) NULL;
CREATE TABLE TransferProof (
  paymentId CHAR(36) NOT NULL PRIMARY KEY,
  bankBin VARCHAR(16) NOT NULL,
  accountNo VARCHAR(32) NOT NULL,
  accountName VARCHAR(120) NULL,
  reference VARCHAR(80) NOT NULL,
  transferNote VARCHAR(50) NOT NULL,
  transferredAt DATETIME(3) NOT NULL,
  image MEDIUMBLOB NOT NULL,
  UNIQUE INDEX TransferProof_bankBin_accountNo_reference_key (bankBin, accountNo, reference),
  CONSTRAINT TransferProof_paymentId_fkey FOREIGN KEY (paymentId) REFERENCES Payment(id) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE PaymentReceipt (
  paymentId CHAR(36) NOT NULL PRIMARY KEY,
  issuedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  amount DECIMAL(12,2) NOT NULL,
  paidTotal DECIMAL(12,2) NOT NULL,
  remainingTotal DECIMAL(12,2) NOT NULL,
  confirmedByName VARCHAR(120) NOT NULL,
  CONSTRAINT PaymentReceipt_paymentId_fkey FOREIGN KEY (paymentId) REFERENCES Payment(id) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
