# ค่าเพิ่มแหลมฉบังต่อลูกค้า Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** บวก `Customer.laemChabangSurcharge` เข้าค่าขนส่งอัตโนมัติเมื่องานรับ/คืนตู้ที่แหลมฉบัง

**Architecture:** helper pure ใน `lib/utils/laemChabang.ts` ใช้ร่วมกันทุกจุดที่เติมค่าขนส่ง (calculate API, prefill-rates batch, missing-rates fill, ฟอร์มงาน) + field ใหม่บน Customer แก้ได้จากหน้าลูกค้า

**Tech Stack:** Next.js 15, Prisma 6, antd 5, node:test (`npm run test:unit`)

**Spec:** `docs/superpowers/specs/2026-12-12-laem-chabang-surcharge-design.md`

## Global Constraints
- งานแหลมฉบัง = `isLaemChabangName(pickupName) || isLaemChabangName(returnName)` (ชื่อมี "แหลม")
- บวกครั้งเดียวต่อเที่ยว; ค่าขนส่ง = ราคาฐาน + ช่วงน้ำมัน + ค่าเพิ่มแหลมฉบัง
- ราคาน้ำมันหลุดช่วง / ไม่มี rate → ไม่เติม (ไม่บวกลอยๆ)
- ไม่แตะ driverWage; batch เติมเฉพาะ income null
- แก้ค่าเพิ่มแหลมฉบังได้เฉพาะ ADMIN/MANAGER
- error message ภาษาไทย, `<Table size="small">`

## Review Focus
- ฟอร์มงาน: เติมค่าขนส่งก่อนเลือกที่คืนตู้ แล้วเลือกคืนตู้แหลมฉบังทีหลัง → ต้องบวกเพิ่มให้ (ถ้ายอดยังเป็นยอดอัตโนมัติ)
- ฟอร์มงาน: ยอดที่ผู้ใช้แก้เองต้องไม่ถูกทับเมื่อเปลี่ยนสถานที่
- เปลี่ยนจากแหลมฉบังเป็นที่อื่น → ถอดยอดบวกออก (ถ้ายอดยังเป็นยอดอัตโนมัติ)
- ลูกค้า surcharge = 0 → พฤติกรรมเดิมทุกจุด
- ทั้งรับและคืนแหลมฉบัง → บวกครั้งเดียว

---

### Task 1: schema + helper
**Files:** `prisma/schema.prisma` (Customer), Create `lib/utils/laemChabang.ts`, Test `lib/utils/__tests__/laemChabang.test.ts`, `package.json` ไม่ต้องแก้ (glob ครอบแล้ว)

**Produces:**
- `Customer.laemChabangSurcharge Decimal @default(0) @db.Decimal(10, 2)`
- `isLaemChabangJob(pickupName?: string | null, returnName?: string | null): boolean`
- `laemChabangAddOn(pickupName, returnName, customerSurcharge: number): number` → surcharge หรือ 0
- `nextIncomeOnLocationChange(current: number | null, autoBase: number, customerSurcharge: number, isLcb: boolean): number | null` → ค่าที่ควรตั้ง หรือ null = ไม่แตะ

- [ ] tests: addOn ทั้ง 4 กรณีรับ/คืน + surcharge 0; next…: current null → autoBase(+s); current=autoBase & lcb → +s; current=autoBase+s & !lcb → autoBase; ค่าที่แก้เอง → null; s=0 → null เมื่อ current มีค่า
- [ ] implement, `npx prisma generate`, `npm run test:unit` ผ่าน, commit

### Task 2: server fill paths
**Files:** `app/api/jobs/calculate/income/route.ts`, `app/api/jobs/prefill-rates/route.ts`, `lib/utils/missingRatesQuery.ts` (`fillIncomeGroup`)
- calculate: body รับ `pickupLocationId`, `returnLocationId`; response เพิ่ม `incomeBeforeLaemChabang`, `laemChabangSurcharge` (ที่บวกจริง), `customerLaemChabangSurcharge`, `isLaemChabang`; `income` = รวมแล้ว
- prefill-rates / fillIncomeGroup: select ชื่อ pickup/return + customer.laemChabangSurcharge แล้วบวก `laemChabangAddOn`
- [ ] `npx tsc --noEmit` ผ่าน, commit

### Task 3: UI
**Files:** `components/jobs/JobFormModal.tsx` (`prefillIncome`), `components/jobs/CustomerManager.tsx`, `app/api/customers/route.ts`, `app/api/customers/[id]/route.ts`, `types/job.ts` (Customer type ถ้ามี)
- prefillIncome ส่ง location ids, ใช้ `nextIncomeOnLocationChange` ตัดสินใจตั้งค่า
- หน้าลูกค้า: คอลัมน์ + InputNumber "ค่าเพิ่มแหลมฉบัง"; PATCH รับ `laemChabangSurcharge` (≥0) เฉพาะ ADMIN/MANAGER มิฉะนั้น 403
- [ ] `npx tsc --noEmit`, `npm run build` ผ่าน, ลองใน dev, commit
