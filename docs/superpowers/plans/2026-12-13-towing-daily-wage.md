# ค่าเที่ยวทอยตู้ตามงานในวัน — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ค่าเที่ยวคนขับของทอยตู้ (`jobType = "towing"`) คำนวณจากงานของคนขับในวันเดียวกัน (100 / 150) แทนตารางอัตรา และคำนวณใหม่ทั้งวันทุกครั้งที่งานวันนั้นเปลี่ยน

**Architecture:** pure function คำนวณค่าเที่ยวของงานทั้งวันของคนขับหนึ่งคน + DB layer ที่โหลดงานคนขับ+วัน แล้ว update เฉพาะใบที่ค่าเปลี่ยน (pattern เดียวกับ `recalcAbsorbForDriverDay`) เรียกหลัง recalc ดูดซับในทุก route ที่แก้งาน; prefill-rates คำนวณทั้งเดือน; UI ล็อกช่องค่าเที่ยวทอยตู้และรับค่าที่ server คำนวณกลับมา

**Tech Stack:** Next.js 15 App Router, Prisma 6, antd 5, `node:test` + `tsx --test` (unit)

**Spec:** `docs/superpowers/specs/2026-12-13-towing-daily-wage-design.md`

## Global Constraints

- `TOWING_WAGE_SINGLE = 100`, `TOWING_WAGE_MULTI = 150` — ค่าคงที่ในไฟล์เดียว (`lib/utils/towingDailyWage.ts`)
- ใช้กับ `jobType === "towing"` เท่านั้น — `towingHeavy` ใช้ตารางอัตราเดิม, ไม่นับเป็นงานวิ่ง, ไม่นับเป็นเที่ยวทอย
- งานวิ่ง = `inbound` / `outbound` / `flatbed` / `mill` ที่ `isCancelled = false`
- นับเที่ยวทอย = towing ที่ `isCancelled = false`, `isTowingAbsorbed = false`, ไม่ใช่ `pairLinkAsSecondary` (ใบที่เคลียร์แล้วยังนับเป็นเที่ยว แต่ห้ามแก้ค่า)
- ไม่แก้ใบที่ `clearStatus = true`; ไม่คำนวณเมื่อ `driverId` เป็น null
- ไม่มี schema change; ไม่ลบแถว `towing` ใน `rate_driver_wage`
- ต้องรัน recalc ค่าเที่ยวทอย **หลัง** recalc ดูดซับเสมอ
- ข้อความ UI/error เป็นภาษาไทย; ก่อนแก้ฟังก์ชันใดต้องรัน GitNexus impact (CLAUDE.md)

## Review Focus

1. **ย้ายคนขับ/วันที่ของทอยตู้** — ทั้งวันเดิม (เหลือทอย 1 ใบ → ต้องกลับเป็น 100) และวันใหม่ต้องถูกคำนวณ → Task 3 PATCH ใช้ scope เดิม+ใหม่ (test ใน Task 1 ครอบ "เหลือ 1 ใบ")
2. **ยกเลิกงานวิ่งใบเดียวของวัน** — ทอย 1 ใบต้องเปลี่ยน 100 → 150 → trigger `isCancelled` ใน PATCH ต้องรันกับงานทุกประเภท ไม่ใช่เฉพาะทอย (test: `งานวิ่งที่ยกเลิกไม่นับเป็นงาน`)
3. **ทอยตู้ถูกดูดซับในวันที่มีทอย 2 ใบ** — ใบที่เหลือต้องเป็น 100 (ไม่ใช่ 150) → ลำดับ absorb ก่อน wage + test `ใบที่ถูกดูดซับไม่นับเป็นเที่ยว`
4. **ใบที่เคลียร์แล้วในวันเดียวกัน** — นับเป็นเที่ยวแต่ค่าไม่ถูกแก้ → test `ใบเคลียร์แล้วนับแต่ไม่อยู่ใน updates`
5. **ลบงาน** — ลบงานวิ่ง/ทอยแล้ววันนั้นต้องคำนวณใหม่ → Task 3 DELETE (ต้องอ่าน driverId/jobDate ก่อนลบ)

---

### Task 1: Pure function คำนวณค่าเที่ยวทอยของวัน

**Files:**
- Create: `lib/utils/towingDailyWage.ts`
- Test: `lib/utils/__tests__/towingDailyWage.test.ts` (ถูกรวมใน `npm run test:unit` อยู่แล้วผ่าน glob)

**Interfaces:**
- Produces:
  ```ts
  export const TOWING_WAGE_SINGLE = 100
  export const TOWING_WAGE_MULTI = 150
  export const RUN_JOB_TYPES: readonly string[] // ['inbound','outbound','flatbed','mill']
  export interface DayJob {
    id: string; jobType: string; isCancelled: boolean; clearStatus: boolean
    isTowingAbsorbed: boolean; isPairSecondary: boolean; driverWage: number | null
  }
  export interface TowingWageUpdate { id: string; driverWage: number }
  /** ค่าเที่ยวของทอยทุกใบที่นับเป็นเที่ยว (รวมใบเคลียร์แล้ว) */
  export function computeTowingWages(jobs: DayJob[]): Map<string, number>
  /** เฉพาะใบที่ต้อง update: ไม่เคลียร์ และค่าต่างจากเดิม */
  export function towingWageUpdates(jobs: DayJob[]): TowingWageUpdate[]
  ```

- [ ] **Step 1: เขียน test (ใช้ factory `job(over)` แบบเดียวกับ `towingAbsorb.test.ts`)**
  - `มีงานวิ่ง + ทอย 1 เที่ยว → 100`
  - `มีงานวิ่ง + ทอย 2 เที่ยว → ทั้งสองใบ 150`
  - `ไม่มีงานวิ่ง + ทอย 1 เที่ยว → 150`
  - `flatbed และ mill นับเป็นงานวิ่ง` (แต่ละตัวกับทอย 1 ใบ → 100)
  - `towingHeavy ไม่นับเป็นงานและไม่ได้ค่าจากกฎ` (towingHeavy + towing 1 → towing 150, map ไม่มี id ของ towingHeavy)
  - `advance/noJob ไม่นับเป็นงาน` (→ 150)
  - `งานวิ่งที่ยกเลิกไม่นับเป็นงาน` (→ 150)
  - `ทอยที่ยกเลิกไม่นับเป็นเที่ยวและไม่อยู่ใน map` (วิ่ง + ทอย 2 ใบ ยกเลิก 1 → ใบที่เหลือ 100)
  - `ใบที่ถูกดูดซับไม่นับเป็นเที่ยว` (วิ่ง + ทอย 2 ใบ ดูดซับ 1 → ใบที่เหลือ 100, ใบดูดซับไม่อยู่ใน map)
  - `ใบรองของคู่ไม่นับ — คู่ 2x20 นับ 1 เที่ยว` (วิ่ง + ทอย primary + ทอย secondary → primary 100)
  - `ใบเคลียร์แล้วนับแต่ไม่อยู่ใน updates` (วิ่ง + ทอยเคลียร์ (100) + ทอยใหม่ → updates = [ทอยใหม่ 150] เท่านั้น)
  - `updates ข้ามใบที่ค่าเท่าเดิม` (driverWage 100 อยู่แล้ว → updates ว่าง)
  - `updates ทับค่าที่แก้มือ` (วิ่ง + ทอย 1 ใบ driverWage 150 → updates `[{id, driverWage: 100}]`)
  - `วันไม่มีทอย → map ว่าง`

- [ ] **Step 2: รัน `npx tsx --test lib/utils/__tests__/towingDailyWage.test.ts` → FAIL (module not found)**

- [ ] **Step 3: implement ตาม Interfaces** — `hasRun = jobs.some(j => !j.isCancelled && RUN_JOB_TYPES.includes(j.jobType))`; `trips = jobs.filter(j => j.jobType === 'towing' && !j.isCancelled && !j.isTowingAbsorbed && !j.isPairSecondary)`; wage = `hasRun && trips.length === 1 ? SINGLE : MULTI`

- [ ] **Step 4: รัน test เดิม → PASS ทั้งหมด**

- [ ] **Step 5: Commit** `feat(towing-wage): pure function คำนวณค่าเที่ยวทอยตู้ตามงานในวัน`

---

### Task 2: DB layer — recalc ต่อคนขับ+วัน และทั้งเดือน

**Files:**
- Modify: `lib/utils/towingDailyWage.ts` (เพิ่มส่วน server-only ใต้ pure function แบบเดียวกับ `towingAbsorb.ts`)

**Interfaces:**
- Consumes: `towingWageUpdates`, `DayJob`, `TowingWageUpdate` (Task 1)
- Produces:
  ```ts
  export async function recalcTowingWageForDriverDay(
    driverId: string | null | undefined, jobDate: Date | null | undefined
  ): Promise<TowingWageUpdate[]>
  /** คนขับ+วันที่ทุกคู่ในช่วง [start, end) ที่มีทอยตู้ */
  export async function recalcTowingWagesForRange(start: Date, end: Date): Promise<TowingWageUpdate[]>
  /** รวม absorb → wage สำหรับ scope หลายอัน (ข้าม scope ซ้ำ); error ของแต่ละ scope log แล้วไปต่อ */
  export async function recalcDriverDays(
    scopes: { driverId: string | null; jobDate: Date }[]
  ): Promise<TowingWageUpdate[]>
  ```

- [ ] **Step 1: implement `recalcTowingWageForDriverDay`** — `driverId`/`jobDate` ว่าง → `[]`; `findMany({ where: { driverId, jobDate } })` select `id, jobType, isCancelled, clearStatus, isTowingAbsorbed, driverWage, pairLinkAsSecondary: { select: { id: true } }` → map เป็น `DayJob` (`driverWage` เป็น `Number|null`); update ด้วย `$transaction` ของ `updateMany` แยกตามค่า (ได้ ≤ 2 query); คืน updates

- [ ] **Step 2: implement `recalcTowingWagesForRange`** — โหลดงานทั้งช่วงที่ `driverId != null` select เหมือน Step 1 + `driverId, jobDate`; group key `${driverId}|${jobDate.toISOString().slice(0,10)}` (jobDate เป็น `@db.Date` UTC); เรียก `towingWageUpdates` ต่อกลุ่ม; update ด้วย updateMany แยกตามค่า

- [ ] **Step 3: implement `recalcDriverDays`** — dedupe scope ด้วย key เดียวกัน; แต่ละ scope: `await recalcAbsorbForDriverDay(...)` แล้ว `await recalcTowingWageForDriverDay(...)` ใน try/catch (`console.error("recalcDriverDays error:", e)`); รวม updates คืน

- [ ] **Step 4: `npx tsc --noEmit` → ไม่มี error; `npm run test:unit` → PASS**

- [ ] **Step 5: Commit** `feat(towing-wage): recalc ค่าเที่ยวทอยตู้ต่อคนขับ+วัน และทั้งช่วงวันที่`

---

### Task 3: ต่อเข้า route ที่แก้งาน + prefill-rates

**Files:**
- Modify: `app/api/jobs/route.ts` (POST ~บรรทัด 126-166)
- Modify: `app/api/jobs/[id]/route.ts` (PATCH ~242-272, DELETE ~296-345)
- Modify: `app/api/jobs/[id]/pair-link/route.ts` (POST หลัง transaction ~118, DELETE ~175)
- Modify: `app/api/jobs/[id]/clear/route.ts` (ทาง unlock ~33-38)
- Modify: `app/api/jobs/prefill-rates/route.ts`

**Interfaces:**
- Consumes: `recalcDriverDays`, `recalcTowingWagesForRange` (Task 2)
- Produces: response ของ POST `/api/jobs` และ PATCH `/api/jobs/[id]` มี field เพิ่ม `towingWageUpdates: TowingWageUpdate[]` และ `driverWage` ของใบตัวเองสะท้อนค่าหลังคำนวณ; prefill-rates response มี `towingWageUpdated: number`

- [ ] **Step 1: GitNexus impact** ของ `POST`/`PATCH`/`DELETE` ในไฟล์ข้างบน และ `recalcAbsorbForDriverDay` — รายงาน risk ก่อนแก้

- [ ] **Step 2: POST `/api/jobs`** — หลัง create: `const towingWageUpdates = await recalcDriverDays([{ driverId: job.driverId, jobDate: job.jobDate }])`; ถ้ามี update ของ `job.id` ให้แทน `job.driverWage` ก่อนตอบ; ตอบ `{ ...job, towingWageUpdates }`

- [ ] **Step 3: PATCH** — แทน loop `recalcAbsorbForDriverDay` เดิมด้วย `recalcDriverDays(scopes)` (scope เดิม+ใหม่เหมือนเดิม); trigger = `ABSORB_TRIGGER_FIELDS` เดิม หรือ (`"driverWage" in data && job.jobType === "towing"`) — กันการ PATCH ค่าเที่ยวทอยมือแล้วค่าค้าง; ใส่ค่าใบตัวเองกลับ + `towingWageUpdates` ใน response (ไม่ trigger → `[]`)

- [ ] **Step 4: DELETE** — เพิ่ม `driverId, jobDate` ใน select ของ `existing`; หลัง delete เรียก `recalcDriverDays([{ driverId: existing.driverId, jobDate: existing.jobDate }])`

- [ ] **Step 5: pair-link POST/DELETE** — หลังสร้าง/ลบ link เรียก `recalcDriverDays` ของ scope ของทั้งสองใบ (`PAIR_SELECT` ต้องมี `driverId, jobDate`; DELETE ต้อง select ทั้งสองใบของ link)

- [ ] **Step 6: clear unlock** — หลัง `clearStatus: false` เรียก `recalcDriverDays` ของใบนั้น

- [ ] **Step 7: prefill-rates** — ใน loop เติม driverWage ให้ข้าม `job.jobType === "towing"` (towingHeavy ยังเติมจากตารางเหมือนเดิม); หลังขั้นดูดซับ: `const wageUpdates = await recalcTowingWagesForRange(start, end)`; เพิ่ม `towingWageUpdated: wageUpdates.length` ใน response และแสดงในข้อความผลลัพธ์ของปุ่ม (หาจุดที่อ่าน `absorbed` จาก response ฝั่ง client แล้วเพิ่ม "ปรับค่าเที่ยวทอยตู้ N ใบ")

- [ ] **Step 8: `npx tsc --noEmit` + `npm run build` → ผ่าน**

- [ ] **Step 9: ทดสอบกับ DB จริงบน e2e container (:5443 ตาม memory `e2e-separate-db`) ด้วย curl หรือสคริปต์ tsx ชั่วคราวใน scratchpad** — สร้างคนขับ+วัน: งานวิ่ง 1 + ทอย 1 → 100; เพิ่มทอย → ทั้งคู่ 150; ลบทอยใบที่สอง → 100; ยกเลิกงานวิ่ง → 150; ย้ายทอยไปวันอื่น → วันเดิม/ใหม่ถูกต้อง

- [ ] **Step 10: Commit** `feat(towing-wage): คำนวณค่าเที่ยวทอยตู้ใหม่ทั้งวันเมื่อสร้าง/แก้/ลบ/จับคู่/ปลดเคลียร์ และตอนดึงข้อมูล`

---

### Task 4: UI — ล็อกช่อง, รับค่าที่ server คำนวณ, หน้าตั้งค่า, งานที่ยังไม่มีค่า

**Files:**
- Modify: `components/jobs/JobFormModal.tsx` (`prefillDriverWage` ~583, create handler ~920-940, `handleFieldBlur` ~414, ช่อง driverWage ~1729)
- Modify: `components/jobs/EditableJobTable.tsx` (`flushSave` ~311-343, คอลัมน์ driverWage ~749-755)
- Modify: `components/jobs/RateDriverWageManager.tsx` (ข้อความแจ้ง)
- Modify: `lib/utils/missingRates.ts:281` + test ใน `lib/utils/__tests__/missingRates.test.ts`
- Modify: `scripts/check-job-rates.ts:192-197`

**Interfaces:**
- Consumes: `towingWageUpdates` ใน response ของ POST/PATCH (Task 3)

- [ ] **Step 1: test missingRates** — เพิ่ม `ทอยตู้ไม่มีค่าเที่ยวไม่ขึ้นในกลุ่มค่าเที่ยว (ระบบคำนวณเอง)`: job `jobType: 'towing', driverWage: null` → `driverWage` groups ว่าง; ส่วน `towingHeavy` ที่ไม่มีค่าเที่ยวยังขึ้น → รัน FAIL → แก้บรรทัด 281 ให้ `continue` เมื่อ `j.jobType === 'towing'` → PASS

- [ ] **Step 2: check-job-rates** — `expectedWage` คืน `null` สำหรับ `towing` และไม่นับเป็น `missingRate` (สคริปต์นี้ห้าม "แก้" ค่าทอยกลับเป็นตาราง); towingHeavy คงเดิม

- [ ] **Step 3: JobFormModal**
  - `prefillDriverWage`: `return` ทันทีเมื่อ `jobType === "towing"`
  - ช่อง driverWage: disabled เพิ่มเงื่อนไข `jobTypeWatch === "towing"` + ข้อความใต้ช่อง `คำนวณอัตโนมัติจากงานในวัน` (สไตล์เดียวกับข้อความ "ค่าเที่ยวรวมอยู่กับงานหลัก"; ไม่แสดงซ้อนเมื่อ absorbed/pair secondary)
  - หลังสร้างงาน: `form.setFieldValue("driverWage", toMoneyInput(newJob.driverWage))`
  - `handleFieldBlur`: เมื่อ save สำเร็จ, ฟอร์มเป็น towing และ field อยู่ใน `jobDate | driverId | jobType | isCancelled` → `GET /api/jobs/${id}` แล้ว set `driverWage` จากผล (ตาราง debounce PATCH ไว้ จึงต้องอ่านค่าใหม่หลัง save resolve)

- [ ] **Step 4: EditableJobTable**
  - `flushSave`: อ่าน `towingWageUpdates` จาก response → apply `driverWage` เข้า `jobs` ใน state (หลัง `Object.assign` ของ changes เพื่อให้ค่าที่ server คำนวณชนะ) และ `setJobs` ด้วย array ใหม่เมื่อมี update เพื่อให้ cell re-render; มี update ของใบอื่น → `message.info(\`ปรับค่าเที่ยวทอยตู้ ${n} ใบ\`)`
  - คอลัมน์ driverWage: `disabled` เพิ่ม `row.jobType === 'towing'`

- [ ] **Step 5: RateDriverWageManager** — แสดง `Alert` type info เหนือตาราง: `ค่าเที่ยวทอยตู้คำนวณอัตโนมัติจากงานในวัน: มีงานวิ่ง + ทอย 1 เที่ยว = 100 บาท, ทอยเกิน 1 เที่ยวหรือไม่มีงานวิ่ง = เที่ยวละ 150 บาท — แถวทอยตู้ในตารางนี้ไม่ถูกใช้ (ทอยตู้หนักยังใช้ตาราง)` (อ้างค่าจาก `TOWING_WAGE_SINGLE/MULTI`)

- [ ] **Step 6: `npm run test:unit` + `npx tsc --noEmit` + `npm run lint` → ผ่าน**

- [ ] **Step 7: ทดสอบใน browser (`make dev` บน worktree ต่อ DB e2e :5443)** — หน้าคนขับ: เพิ่มงานวิ่ง + ทอย 1 → 100, เพิ่มทอยใบที่สอง → ทั้งสองแถวเป็น 150 โดยไม่ต้อง refresh + ข้อความ "ปรับค่าเที่ยวทอยตู้ 1 ใบ"; ช่องค่าเที่ยวทอยแก้ไม่ได้ทั้งในตารางและ modal

- [ ] **Step 8: Commit** `feat(towing-wage): ล็อกช่องค่าเที่ยวทอยตู้ + แสดงค่าที่ระบบคำนวณ + ไม่นับทอยตู้ในงานที่ยังไม่มีค่า`

---

### Task 5: ตรวจรวม

- [ ] **Step 1:** `npx playwright test --workers=1` บน DB แยก (:5443) — spec ที่แตะค่าเที่ยวทอยตู้ (ถ้ามี assertion 100 ของทอยที่ไม่มีงานวิ่ง ให้แก้ expectation ตามกฎใหม่และระบุในรายงาน)
- [ ] **Step 2:** GitNexus `detect_changes({scope: "compare", base_ref: "main"})` — ตรวจว่าไม่มี symbol นอกแผนถูกกระทบ
- [ ] **Step 3:** Commit ถ้ามีแก้ e2e
