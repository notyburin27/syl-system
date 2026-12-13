import { prisma } from '@/lib/prisma'
import { recalcAbsorbForDriverDay } from '@/lib/utils/towingAbsorb'

/**
 * ค่าเที่ยวคนขับของทอยตู้ (jobType = "towing") คิดจากงานของคนขับในวันเดียวกัน
 * ไม่ใช้ตารางอัตรา — ทอยตู้หนักไม่เกี่ยวกับกฎนี้ (ใช้ตารางอัตราเดิม)
 *
 * | วันนั้นของคนขับ                    | ทอยตู้ได้      |
 * | มีงานวิ่ง + ทอยตู้ 1 เที่ยว          | 100           |
 * | มีงานวิ่ง + ทอยตู้เกิน 1 เที่ยว       | เที่ยวละ 150   |
 * | ไม่มีงานวิ่งเลย                     | เที่ยวละ 150   |
 */
export const TOWING_WAGE_SINGLE = 100
export const TOWING_WAGE_MULTI = 150

/** งานวิ่ง — มีอย่างน้อยหนึ่งใบที่ไม่ยกเลิก = วันนั้น "มีงาน" */
export const RUN_JOB_TYPES: readonly string[] = ['inbound', 'outbound', 'flatbed', 'mill']

/** งานหนึ่งใบของคนขับในวันนั้น — ข้อมูลขั้นต่ำที่ใช้คำนวณ */
export interface DayJob {
  id: string
  jobType: string
  isCancelled: boolean
  clearStatus: boolean
  isTowingAbsorbed: boolean
  /** ใบรองของการจับคู่งาน — ยอดอยู่ที่ใบหลัก จึงไม่นับเป็นเที่ยว */
  isPairSecondary: boolean
  driverWage: number | null
}

export interface TowingWageUpdate {
  id: string
  driverWage: number
}

/** ทอยตู้ที่นับเป็นเที่ยว: ไม่ยกเลิก, ไม่ถูกดูดซับ, ไม่ใช่ใบรองของคู่ (ใบเคลียร์แล้วยังนับ) */
function isCountedTrip(j: DayJob): boolean {
  return j.jobType === 'towing' && !j.isCancelled && !j.isTowingAbsorbed && !j.isPairSecondary
}

/** ค่าเที่ยวของทอยทุกใบที่นับเป็นเที่ยว (รวมใบเคลียร์แล้ว) */
export function computeTowingWages(jobs: DayJob[]): Map<string, number> {
  const hasRun = jobs.some((j) => !j.isCancelled && RUN_JOB_TYPES.includes(j.jobType))
  const trips = jobs.filter(isCountedTrip)
  const wage = hasRun && trips.length === 1 ? TOWING_WAGE_SINGLE : TOWING_WAGE_MULTI
  return new Map(trips.map((t) => [t.id, wage]))
}

/** เฉพาะใบที่ต้อง update: ไม่เคลียร์ และค่าต่างจากเดิม */
export function towingWageUpdates(jobs: DayJob[]): TowingWageUpdate[] {
  const wages = computeTowingWages(jobs)
  return jobs.flatMap((j) => {
    const wage = wages.get(j.id)
    if (wage === undefined || j.clearStatus || j.driverWage === wage) return []
    return [{ id: j.id, driverWage: wage }]
  })
}

// ---------------------------------------------------------------------------
// ส่วนที่แตะ DB (server-only) — ส่วนบนของไฟล์เป็น pure function ที่ test ได้
// ---------------------------------------------------------------------------

const DAY_JOB_SELECT = {
  id: true,
  driverId: true,
  jobDate: true,
  jobType: true,
  isCancelled: true,
  clearStatus: true,
  isTowingAbsorbed: true,
  driverWage: true,
  pairLinkAsSecondary: { select: { id: true } },
} as const

type DayJobRow = {
  id: string
  driverId: string | null
  jobDate: Date
  jobType: string
  isCancelled: boolean
  clearStatus: boolean
  isTowingAbsorbed: boolean
  driverWage: { toString(): string } | null
  pairLinkAsSecondary: { id: string } | null
}

const toDayJob = (r: DayJobRow): DayJob => ({
  id: r.id,
  jobType: r.jobType,
  isCancelled: r.isCancelled,
  clearStatus: r.clearStatus,
  isTowingAbsorbed: r.isTowingAbsorbed,
  isPairSecondary: !!r.pairLinkAsSecondary,
  driverWage: r.driverWage === null ? null : Number(r.driverWage),
})

/** jobDate เป็น @db.Date (เที่ยงคืน UTC) — ใช้ส่วนวันที่ของ ISO เป็น key */
const dayKey = (driverId: string, jobDate: Date) =>
  `${driverId}|${jobDate.toISOString().slice(0, 10)}`

/** update แยกตามค่า — ค่าเที่ยวมีแค่ 100/150 จึงได้ไม่เกิน 2 query */
async function applyUpdates(updates: TowingWageUpdate[]): Promise<void> {
  if (updates.length === 0) return
  const byWage = new Map<number, string[]>()
  for (const u of updates) byWage.set(u.driverWage, [...(byWage.get(u.driverWage) ?? []), u.id])
  await prisma.$transaction(
    [...byWage].map(([driverWage, ids]) =>
      prisma.job.updateMany({ where: { id: { in: ids } }, data: { driverWage } })
    )
  )
}

/** คำนวณค่าเที่ยวทอยตู้ของคนขับ+วันใหม่ แล้วบันทึกเฉพาะใบที่ค่าเปลี่ยน */
export async function recalcTowingWageForDriverDay(
  driverId: string | null | undefined,
  jobDate: Date | null | undefined
): Promise<TowingWageUpdate[]> {
  if (!driverId || !jobDate) return []
  const rows = await prisma.job.findMany({ where: { driverId, jobDate }, select: DAY_JOB_SELECT })
  const updates = towingWageUpdates(rows.map(toDayJob))
  await applyUpdates(updates)
  return updates
}

/** คนขับ+วันที่ทุกคู่ในช่วง [start, end) ที่มีทอยตู้ */
export async function recalcTowingWagesForRange(start: Date, end: Date): Promise<TowingWageUpdate[]> {
  const rows = await prisma.job.findMany({
    where: { jobDate: { gte: start, lt: end }, driverId: { not: null } },
    select: DAY_JOB_SELECT,
  })
  const groups = new Map<string, DayJob[]>()
  for (const r of rows) {
    const key = dayKey(r.driverId!, r.jobDate)
    groups.set(key, [...(groups.get(key) ?? []), toDayJob(r)])
  }
  const updates = [...groups.values()].flatMap(towingWageUpdates)
  await applyUpdates(updates)
  return updates
}

/**
 * คำนวณใหม่ทั้งวันของแต่ละ scope: ดูดซับก่อน แล้วค่อยค่าเที่ยวทอยตู้
 * (ใบที่ถูกดูดซับไม่นับเป็นเที่ยว) — error ของ scope ใดไม่ล้มทั้งคำขอ ผู้ใช้กด "ดึงข้อมูล" ซ่อมได้
 */
export async function recalcDriverDays(
  scopes: { driverId: string | null; jobDate: Date }[]
): Promise<TowingWageUpdate[]> {
  const seen = new Set<string>()
  const all: TowingWageUpdate[] = []
  for (const { driverId, jobDate } of scopes) {
    if (!driverId) continue
    const key = dayKey(driverId, jobDate)
    if (seen.has(key)) continue
    seen.add(key)
    try {
      await recalcAbsorbForDriverDay(driverId, jobDate)
      all.push(...(await recalcTowingWageForDriverDay(driverId, jobDate)))
    } catch (e) {
      console.error('recalcDriverDays error:', e)
    }
  }
  return all
}
