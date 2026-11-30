CREATE TABLE Region (
  code ENUM('BINH_THANH','PHU_NHUAN') NOT NULL PRIMARY KEY,
  name VARCHAR(50) NOT NULL,
  coordinator VARCHAR(120) NOT NULL,
  bankBin VARCHAR(16) NULL,
  bankAccountNo VARCHAR(32) NULL,
  bankAccountName VARCHAR(120) NULL,
  bankNameVerified BOOLEAN NULL
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
INSERT INTO Region (code, name, coordinator) VALUES ('BINH_THANH', 'Bình Thạnh', 'Phùng'), ('PHU_NHUAN', 'Phú Nhuận', 'Hiếu');
ALTER TABLE Property
  ADD COLUMN bankNameVerified BOOLEAN NULL,
  ADD COLUMN regionCode ENUM('BINH_THANH','PHU_NHUAN') NULL,
  ADD CONSTRAINT Property_regionCode_fkey FOREIGN KEY (regionCode) REFERENCES Region(code) ON DELETE SET NULL ON UPDATE CASCADE;
UPDATE Property SET regionCode = 'BINH_THANH' WHERE address LIKE '%Bình Thạnh%';
UPDATE Property SET regionCode = 'PHU_NHUAN' WHERE address LIKE '%Phú Nhuận%';
ALTER TABLE Invoice
  ADD COLUMN payeeBankBin VARCHAR(16) NULL,
  ADD COLUMN payeeAccountNo VARCHAR(32) NULL,
  ADD COLUMN payeeAccountName VARCHAR(120) NULL,
  ADD COLUMN payeeNameVerified BOOLEAN NULL,
  ADD COLUMN payeeCapturedAt DATETIME(3) NULL;
