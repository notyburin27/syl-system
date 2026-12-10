-- ============================================================================
-- ล้างค่าขนส่ง (income) ที่ถูกเติมเป็น "ราคาฐาน" ทั้งที่ราคาน้ำมันไม่อยู่ในช่วงใด — งานเดือน พ.ย.–ธ.ค. 2569
--
-- สาเหตุ: ตอนเติมค่าขนส่งอัตโนมัติ (ฟอร์มงาน / ปุ่มดึงข้อมูล / หน้างานที่ยังไม่มีค่า)
-- ถ้าราคาน้ำมัน ณ วันที่งานไม่ตรงช่วงใดในตาราง ระบบใช้ราคาฐานแทนแบบเงียบๆ
-- ซึ่งราคาฐานคือราคาของช่วงอื่น (เช่น NSI&IU บิสโก้ 2x20DC มีแค่ช่วง 42.01–44.00 = 13,500
-- งาน 20–21/11 น้ำมัน 39.94 จึงได้ 13,500 แทน 12,500)
-- โค้ดแก้แล้ว (branch fix/fuel-range-no-fallback): ไม่อยู่ในช่วงใด → ไม่เติม และขึ้นในหน้า
-- "งานที่ยังไม่มีค่า" สถานะ "ไม่มีช่วงน้ำมัน"
--
-- เงื่อนไขที่ล้าง (ตรงกับ logic ของระบบ):
--   - งานวันที่ >= 2026-11-01, ไม่ยกเลิก, ไม่ใช่ใบรองของคู่ (ใบหลักของคู่ใช้ size 2x20DC/2x20RF)
--   - มีอัตราค่าขนส่งที่มีตารางช่วงราคาน้ำมัน และราคาน้ำมัน ณ วันที่งานไม่อยู่ในช่วงใด
--   - income = ราคาฐานของอัตรา (= ค่าที่ระบบเติมแบบผิด) — ค่าที่คนกรอกเองเป็นค่าอื่นจะไม่ถูกแตะ
--   - รวมงานที่ "เคลียร์แล้ว" (clearStatus ยังคงเดิม) — เติมใหม่ได้ด้วยปุ่มดึงข้อมูลหลังเพิ่มช่วง
--
-- ตรวจบน prod ณ 2026-12-10: 58 งาน (พ.ย. 43, ธ.ค. 15; เคลียร์แล้ว 27) ใน 19 เส้นทาง รวม income 556,184
-- ถ้ารันหลังจากนี้แล้วได้มากกว่า 58 แปลว่ามีงานใหม่ถูกเติมผิดก่อน deploy — ก็ผิดเหมือนกัน ล้างได้
--
-- ค่าเดิมถูกสำรองไว้ที่ตาราง "_backup_income_out_of_fuel_range_20261210" ก่อนล้าง
-- ย้อนคืน (ถ้าจำเป็น):
--   UPDATE "jobs" j SET "income" = b."income", "updatedAt" = NOW()
--   FROM "_backup_income_out_of_fuel_range_20261210" b
--   WHERE j."id" = b."id" AND j."income" IS NULL;
-- ลบตาราง backup เมื่อเติมค่าใหม่ครบแล้ว: DROP TABLE "_backup_income_out_of_fuel_range_20261210";
--
-- ควรรันหลัง deploy โค้ดใหม่ขึ้น prod เพื่อไม่ให้มีงานถูกเติมผิดเข้ามาอีก
--
-- วิธีรัน:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/sql/2026-12-10-clear-income-out-of-fuel-range.sql
--
-- หมายเหตุ:
--   - รันซ้ำได้ (idempotent) — งานที่ล้างแล้ว income เป็น NULL จะไม่เข้าเงื่อนไข
--   - ชื่อคอลัมน์เป็น camelCase จึงต้องใส่ double quote ทุกตัว
-- ============================================================================

BEGIN;

CREATE TEMP TABLE "_target" ON COMMIT DROP AS
WITH j AS (
  SELECT
    j."id", j."jobNumber", j."jobDate", j."jobType", j."size", j."income", j."clearStatus",
    j."factoryLocationId", j."customerId",
    CASE
      WHEN pl."id" IS NOT NULL AND j."size" = '20DC' THEN '2x20DC'
      WHEN pl."id" IS NOT NULL AND j."size" = '20RF' THEN '2x20RF'
      ELSE j."size"
    END AS "rateSize",
    (SELECT f."pricePerLiter" FROM "fuel_price_log" f
      WHERE f."effectiveDate" <= j."jobDate"
      ORDER BY f."effectiveDate" DESC LIMIT 1) AS "fuelPrice"
  FROM "jobs" j
  LEFT JOIN "job_pair_links" pl ON pl."primaryJobId" = j."id"
  LEFT JOIN "job_pair_links" ps ON ps."secondaryJobId" = j."id"
  WHERE j."isCancelled" = FALSE
    AND ps."id" IS NULL
    AND j."income" IS NOT NULL
    AND j."jobDate" >= DATE '2026-11-01'
)
SELECT j."id", j."jobNumber", j."jobDate", j."income", j."clearStatus", j."fuelPrice",
       c."name" AS "customer", l."name" AS "factory", j."jobType", j."rateSize"
FROM j
JOIN "rate_income" ri
  ON ri."jobType" = j."jobType" AND ri."size" = j."rateSize"
 AND ri."factoryLocationId" = j."factoryLocationId" AND ri."customerId" = j."customerId"
JOIN "customers" c ON c."id" = j."customerId"
JOIN "locations" l ON l."id" = j."factoryLocationId"
WHERE j."fuelPrice" IS NOT NULL
  AND j."income" = ri."income"
  AND EXISTS (SELECT 1 FROM "rate_income_fuel_surcharge" s WHERE s."rateIncomeId" = ri."id")
  AND NOT EXISTS (
    SELECT 1 FROM "rate_income_fuel_surcharge" s
    WHERE s."rateIncomeId" = ri."id"
      AND j."fuelPrice" >= s."fuelPriceMin" AND j."fuelPrice" < s."fuelPriceMax"
  );

-- ตรวจก่อนแก้: ณ 2026-12-10 ต้องได้ 58 แถว
SELECT count(*) AS "jobs_to_clear",
       count(*) FILTER (WHERE "clearStatus") AS "cleared_jobs"
FROM "_target";

SELECT "jobNumber", "jobDate", "customer", "factory", "jobType", "rateSize", "fuelPrice", "income", "clearStatus"
FROM "_target"
ORDER BY "jobDate", "jobNumber";

-- สำรองค่าเดิม
CREATE TABLE IF NOT EXISTS "_backup_income_out_of_fuel_range_20261210" (
  "id"          TEXT PRIMARY KEY,
  "jobNumber"   TEXT NOT NULL,
  "jobDate"     DATE NOT NULL,
  "income"      DECIMAL(10, 2) NOT NULL,
  "clearStatus" BOOLEAN NOT NULL,
  "fuelPrice"   DECIMAL(10, 2),
  "backedUpAt"  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO "_backup_income_out_of_fuel_range_20261210" ("id", "jobNumber", "jobDate", "income", "clearStatus", "fuelPrice")
SELECT "id", "jobNumber", "jobDate", "income", "clearStatus", "fuelPrice" FROM "_target"
ON CONFLICT ("id") DO NOTHING;

UPDATE "jobs" j
SET "income" = NULL, "updatedAt" = NOW()
FROM "_target" t
WHERE j."id" = t."id";

-- ตรวจหลังแก้: ต้องได้ 0
SELECT count(*) AS "remaining"
FROM "jobs" j JOIN "_target" t ON t."id" = j."id"
WHERE j."income" IS NOT NULL;

COMMIT;
