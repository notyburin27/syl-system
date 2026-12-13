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
