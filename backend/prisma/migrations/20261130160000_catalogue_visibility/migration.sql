ALTER TABLE Room MODIFY listingStatus ENUM('DRAFT','PENDING','PUBLISHED','REJECTED','HIDDEN') NOT NULL DEFAULT 'DRAFT';
UPDATE Room AS room
JOIN Property AS property ON property.id = room.propertyId
SET room.listingStatus = 'HIDDEN'
WHERE room.catalogueKey IS NULL
  AND ((room.roomCode = '102' AND property.name = 'Khu trọ Minh')
    OR room.roomCode IN ('AB204', 'AB203', 'AB201'));
