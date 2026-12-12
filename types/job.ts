export interface Customer {
  id: string;
  name: string;
  /** ค่าเพิ่มต่อเที่ยวงานแหลมฉบัง — Decimal จาก API มาเป็น string */
  laemChabangSurcharge: number | string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DriverBankAccount {
  id: string;
  driverId: string;
  bankName: string;
  accountNo: string;
  accountName: string;
  createdAt: string;
}

export interface Driver {
  id: string;
  name: string;
  vehicleNumber: string | null;
  vehicleRegistration: string | null;
  groupName: string | null;
  /** ฐานเงินเดือน — API ตัด field นี้ออกสำหรับ role ที่ไม่ใช่ ADMIN */
  baseSalary?: number | null;
  /** วันเริ่มงาน (ISO date string) */
  startDate: string | null;
  /** รถก๊าซ — หน้าสรุปเว้นว่างบล็อกน้ำมันและยอดคงเหลือของบริษัท */
  isGasVehicle: boolean;
  isActive: boolean;
  resignedAt: string | null;
  bankAccounts: DriverBankAccount[];
  createdAt: string;
  updatedAt: string;
}

export interface Location {
  id: string;
  name: string;
  type: "factory" | "general";
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface JobTransfer {
  id: string;
  jobId: string;
  amount: number;
  isCompleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TowingJobSummary {
  id: string;
  jobNumber: string;
  jobDate: string;
  size: string | null;
  pickupLocation?: Location | null;
  returnLocation?: Location | null;
}

export interface MainJobSummary {
  id: string;
  jobNumber: string;
  jobDate: string;
  jobType: string;
}

export interface JobTowingLink {
  id: string;
  mainJobId: string;
  mainJob?: MainJobSummary;
  towingJobId: string;
  towingJob: TowingJobSummary;
  sequence: number; // 1 = รับตู้, 2 = คืนตู้
  createdAt: string;
}

export interface JobTowingLinkAsMain {
  id: string;
  mainJobId: string;
  mainJob: MainJobSummary;
  towingJobId: string;
  sequence: number;
  createdAt: string;
}

export interface PairedJobSummary {
  id: string;
  jobNumber: string;
  jobDate: string;
  size: string | null;
}

export interface JobPairLink {
  id: string;
  primaryJobId: string;
  secondaryJobId: string;
  /** อีกฝั่งของคู่ — client หาเองจาก primaryJobId/secondaryJobId */
  otherJob: PairedJobSummary;
  createdAt: string;
}

/** รูปแบบที่ Prisma คืนจาก include — ฝั่งตรงข้ามมาในชื่อ field ของตัวเอง */
export interface JobPairRelation {
  id: string;
  primaryJobId: string;
  secondaryJobId: string;
  primaryJob?: PairedJobSummary;
  secondaryJob?: PairedJobSummary;
  createdAt: string;
}

export interface Job {
  id: string;
  jobDate: string;
  jobType: string;
  customerId: string;
  customer?: Customer;
  jobNumber: string;
  driverId: string | null;
  driver?: Driver | null;
  size: string | null;
  pickupLocationId: string | null;
  pickupLocation?: Location | null;
  factoryLocationId: string | null;
  factoryLocation?: Location | null;
  returnLocationId: string | null;
  returnLocation?: Location | null;
  estimatedTransfer?: number | null; // computed, not stored
  income: number | null;
  driverWage: number | null;
  estimatedPickupFee: number | null;
  estimatedReturnFee: number | null;
  actualTransferPrev: number | null;
  advance: number | null;
  toll: number | null;
  pickupFee: number | null;
  returnFee: number | null;
  liftFee: number | null;
  storageFee: number | null;
  tire: number | null;
  other: number | null;
  mileage: number | null;
  fuelOfficeLiters: number | null;
  fuelCashLiters: number | null;
  fuelCashAmount: number | null;
  fuelCreditLiters: number | null;
  fuelCreditAmount: number | null;
  clearStatus: boolean;
  statementVerified: boolean;
  isCancelled: boolean;
  isCarry: boolean;
  /** ทอยตู้ที่ถูกงานหลักดูดซับ — ค่าเที่ยวถูกล้าง ไม่นับเป็นเที่ยว */
  isTowingAbsorbed: boolean;
  remarks: string | null;
  noJobReason: string | null;
  carryOverToJobId: string | null;
  carryOverToJob?: { jobNumber: string } | null;
  transfers?: JobTransfer[];
  towingLinksAsMain?: JobTowingLink[];
  towingLinkAsTowing?: JobTowingLinkAsMain | null;
  pairLinkAsPrimary?: JobPairRelation | null;
  pairLinkAsSecondary?: JobPairRelation | null;
  createdById: string;
  createdAt: string;
  updatedAt: string;
}

export interface DriverJobSummary {
  driverId: string;
  driverName: string;
  vehicleNumber: string | null;
  groupName: string | null;
  mainJobCount: number;
  mainTransfer: number;
  towingJobCount: number;
  towingTransfer: number;
  advanceJobCount: number;
  advanceAmount: number;
  driverWageAmount: number;
  totalTransfer: number;
}

export const JOB_TYPES = [
  { value: "inbound",  label: "ขาเข้า" },
  { value: "outbound", label: "ขาออก" },
  { value: "towing",   label: "ทอยตู้" },
  { value: "towingHeavy", label: "ทอยตู้หนัก" },
  { value: "flatbed",  label: "พื้นเรียบ" },
  { value: "mill",     label: "โรงสี" },
  { value: "advance",  label: "เบิกล่วงหน้า" },
  { value: "noJob",    label: "ไม่มีงาน" },
] as const;

/** ลักษณะงานที่ตั้งอัตราค่าบริการได้ — "เบิกล่วงหน้า" กับ "ไม่มีงาน" ไม่มีอัตรา */
export const RATE_JOB_TYPES = JOB_TYPES.filter(
  (t) => t.value !== "advance" && t.value !== "noJob",
);

/** เหตุผลของงานประเภท "ไม่มีงาน" */
export const NO_JOB_REASONS = [
  { value: "repair",    label: "ซ่อมรถ" },
  { value: "overnight", label: "ค้างคืน" },
  { value: "lowVolume", label: "งานน้อย" },
  { value: "cancelled", label: "งานยกเลิก" },
  { value: "noShow",    label: "มีงานไม่ไปงาน" },
  { value: "other",     label: "อื่นๆ" },
] as const;

export type NoJobReason = (typeof NO_JOB_REASONS)[number]["value"];

export function getNoJobReasonLabel(value: string): string {
  return NO_JOB_REASONS.find((r) => r.value === value)?.label ?? value;
}

export const SIZE_OPTIONS = [
  "20DC",
  "40DC",
  "20RF",
  "40RF",
  "2x20DC",
  "2x20RF",
  "45HC",
  "20OT",
  "40OT",
  "20FL",
  "40FL",
  "truck",
] as const;

/**
 * ลักษณะงานตระกูลทอยตู้ — "ทอยตู้หนัก" มีพฤติกรรมเหมือน "ทอยตู้" ทุกอย่าง
 * (ไม่ผูกโรงงาน, ไม่มีสถานที่คืนตู้, ลิ้งเป็น towing job ได้) ต่างแค่ตั้งอัตราแยกกัน
 */
export const TOWING_JOB_TYPES = ["towing", "towingHeavy"] as const;

export function isTowingJobType(jobType: string): boolean {
  return (TOWING_JOB_TYPES as readonly string[]).includes(jobType);
}

/**
 * จับคู่งาน — รถคันเดียววิ่งครั้งเดียวแต่ลากตู้ 20 ฟุตสองตู้
 * size ใน DB ไม่ถูกแก้ ระบบแปลงเป็นอัตราคู่เฉพาะตอนดึงอัตรา
 */
const PAIRABLE_SIZE_MAP: Record<string, string> = {
  "20DC": "2x20DC",
  "20RF": "2x20RF",
};

/** size ของอัตราหลังจับคู่ — null = size นี้จับคู่ไม่ได้ */
export function getPairedSize(size: string | null): string | null {
  return size ? PAIRABLE_SIZE_MAP[size] ?? null : null;
}

export function isPairableSize(size: string | null): boolean {
  return getPairedSize(size) !== null;
}

/** ลักษณะงานที่จับคู่ได้ — อัตรา key ด้วย jobType จึงต้องเป็นประเภทเดียวกันเท่านั้น */
export const PAIRABLE_JOB_TYPES = ["inbound", "outbound", "towing", "towingHeavy"] as const;

export function isPairableJobType(jobType: string): boolean {
  return (PAIRABLE_JOB_TYPES as readonly string[]).includes(jobType);
}

export type JobType = (typeof JOB_TYPES)[number]["value"];
export type SizeOption = (typeof SIZE_OPTIONS)[number];

export function getJobTypeLabel(value: string): string {
  return JOB_TYPES.find((t) => t.value === value)?.label ?? value;
}

/** ผลลัพธ์หนึ่งรายการจาก GET /api/jobs/search */
export interface JobSearchResult {
  id: string;
  jobNumber: string;
  jobDate: string;
  jobType: string;
  size: string | null;
  clearStatus: boolean;
  isCancelled: boolean;
  driverId: string | null;
  driver: { name: string; vehicleNumber: string | null; groupName: string | null } | null;
  customer: { name: string } | null;
}

export interface JobSearchResponse {
  total: number;
  limit: number;
  jobs: JobSearchResult[];
}

/** key ที่ยังไม่มีน้ำมันมาตรฐาน — ชื่อสถานที่ resolve ฝั่ง server ไว้แสดงและทำ quick-add */
export interface FuelMissingRouteView {
  /** run = งานวิ่ง (สถานที่ = โรงงาน), towing = งานทอย (สถานที่ = สถานที่รับตู้) */
  kind: "run" | "towing";
  size: string | null;
  locationId: string | null;
  locationName: string | null;
  pickupLaemChabang: boolean;
  returnLaemChabang: boolean;
  jobNumbers: string[];
}

/** job หนึ่งใบในช่วงน้ำมัน — สำหรับหน้าช่วงน้ำมัน */
export interface FuelSegmentJobView {
  id: string;
  jobNumber: string;
  jobDate: string;            // 'YYYY-MM-DD'
  jobType: string;
  size: string | null;
  pickupLocationName: string | null;
  factoryLocationName: string | null;
  returnLocationName: string | null;
  fuelLiters: number;         // OFF + สด + เครดิต
  /** null = หาค่ามาตรฐานไม่เจอ */
  standardLiters: number | null;
  /** เหตุที่มาตรฐานเป็น 0 */
  note: "pair_secondary" | "towing_absorbed" | null;
}

/** หนึ่งช่วงเติมน้ำมัน (จากจุดเติมก่อนหน้าถึงจุดเติมนี้) */
export interface FuelSegmentView {
  startDate: string;          // 'YYYY-MM-DD'
  endDate: string;            // วันของจุดเติมที่ปิดช่วง
  closingJobNumber: string;
  jobCount: number;
  actualLiters: number;
  standardLiters: number | null;
  diffLiters: number | null;  // ใช้จริง − มาตรฐาน
  status: "ok" | "missing_standard" | "no_previous_fill";
  missingRoutes: FuelMissingRouteView[];
  /** มีเฉพาะเมื่อขอ includeJobs (หน้าช่วงน้ำมัน) */
  jobs?: FuelSegmentJobView[];
}

/** น้ำมันเกินมาตรฐานของเดือน — ลิตรเท่านั้น ไม่คิดเงิน */
export interface FuelStandardSummary {
  excessLiters: number;       // Σ ส่วนต่างที่ > 0
  netDiffLiters: number;      // Σ ส่วนต่างทุกช่วง
  segments: FuelSegmentView[];
  pendingJobCount: number;    // job หลังเติมครั้งล่าสุด ยังรอปิดช่วง
}

/** สรุปงานคนขับ 1 คน 1 เดือน — ช่องที่ระบบไม่มีข้อมูลจะเป็น null (เว้นว่างใน Excel ให้กรอกเอง) */
export interface DriverMonthlySummary {
  month: string;              // 'YYYY-MM'
  driverId: string;
  driverName: string;
  vehicleNumber: string | null;
  groupName: string | null;
  startDate: string | null;

  /** ลาป่วย (วัน) — DriverLeave.leaveType = "sick" */
  sickLeaveDays: number;
  /** ลากิจ (วัน) — DriverLeave.leaveType อื่นที่ไม่ใช่ "sick" */
  personalLeaveDays: number;
  repairDays: number;         // ซ่อมรถ
  overnightDays: number;      // ค้างคืน
  /** มีงานไม่ไปงาน (วัน) — งาน "ไม่มีงาน" เหตุผล noShow */
  noShowDays: number;
  jobTrips: number;           // งาน (เที่ยว)
  towingTrips: number;        // ทอย (เที่ยว)

  /** แบก (เที่ยว) — prefill จากงานที่ติ๊กแบก แก้ทับได้ (null = ใช้ค่า prefill) */
  carryTrips: number | null;
  /** จำนวนงานที่ติ๊กแบกในเดือนนั้น — ใช้เป็นค่า prefill ของ carryTrips */
  carryTripsPrefill: number;
  /** ค่าใช้จ่ายต่างๆ ที่คำนวณจากงาน (ทางด่วน+ยกตู้+ฝากตู้+ยาง+อื่นๆ) — prefill ของ otherExpenses */
  otherExpensesPrefill: number;
  /** หัก น้ำมัน/หยุด (บาท) — กรอกมือ */
  fuelDeduction: number | null;
  /** ค่าใช้จ่ายต่างๆ (บาท) — กรอกมือ */
  otherExpenses: number | null;
  /** สรุปให้เงินเดือนคนรถ (บาท) — กรอกมือ */
  driverPayout: number | null;

  /** รถก๊าซ — UI/Excel เว้นว่างบล็อกน้ำมันและยอดคงเหลือของบริษัท */
  isGasVehicle: boolean;
  income: number;             // รายได้
  fuelPricePerLiter: number | null;
  fuelLiters: number;         // จำนวนน้ำมัน
  driverWage: number;         // ค่าเที่ยว
  baseSalary: number | null;  // เงินเดือน

  /**
   * น้ำมันเกินมาตรฐาน — มีเฉพาะเมื่อเรียก buildMonthSummaries ด้วย includeFuelStandard
   * null = รถก๊าซ (ไม่คำนวณ)
   */
  fuelStandard?: FuelStandardSummary | null;
}

/**
 * Sentinel token แทน "กลุ่มอื่นๆ" (คนขับที่ไม่มี groupName) ใน query param `groups`
 * ของ /api/summary/export — ใช้แทนสตริงว่างเพราะ "" ถูก .filter(Boolean) ทิ้งไปเสมอ
 * ไฟล์นี้ไม่มี import ใดๆ จึง import ได้ทั้งจาก client component และ server route
 */
export const UNGROUPED = "__ungrouped__";
