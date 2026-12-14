/**
 * ค่าเที่ยวคนขับของทอยตู้ (jobType = "towing") — ใช้ตารางอัตราเป็นหลัก
 * ลดเหลือ 100 เมื่อวันนั้นคนขับมีงานวิ่งและทอยตู้แค่ 1 เที่ยว
 * ทอยตู้หนักไม่เกี่ยวกับกฎนี้ (ใช้ตารางอัตราเดิม)
 *
 * | วันนั้นของคนขับ                    | ทอยตู้ได้                 |
 * | มีงานวิ่ง + ทอยตู้ 1 เที่ยว          | 100                      |
 * | มีงานวิ่ง + ทอยตู้เกิน 1 เที่ยว       | อัตราตามตาราง (ต่อ size)  |
 * | ไม่มีงานวิ่งเลย                     | อัตราตามตาราง (ต่อ size)  |
 */
export const TOWING_WAGE_SINGLE = 100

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
  /** อัตราทอยตู้จากตารางของ size ใบนี้ (คู่ใช้ size คู่) — null = ไม่มีในตาราง */
  tableWage: number | null
}

export interface TowingWageUpdate {
  id: string
  driverWage: number
}

/** ทอยตู้ที่นับเป็นเที่ยว: ไม่ยกเลิก, ไม่ถูกดูดซับ, ไม่ใช่ใบรองของคู่ (ใบเคลียร์แล้วยังนับ) */
function isCountedTrip(j: DayJob): boolean {
  return j.jobType === 'towing' && !j.isCancelled && !j.isTowingAbsorbed && !j.isPairSecondary
}

/**
 * ค่าเที่ยวของทอยทุกใบที่นับเป็นเที่ยว (รวมใบเคลียร์แล้ว)
 * ใบที่ต้องใช้ตารางแต่ไม่มีอัตรา จะไม่อยู่ใน map → คงค่าเดิมไว้ (หน้างานที่ยังไม่มีค่าจับได้ถ้าว่าง)
 */
export function computeTowingWages(jobs: DayJob[]): Map<string, number> {
  const hasRun = jobs.some((j) => !j.isCancelled && RUN_JOB_TYPES.includes(j.jobType))
  const trips = jobs.filter(isCountedTrip)
  if (hasRun && trips.length === 1) return new Map([[trips[0].id, TOWING_WAGE_SINGLE]])
  return new Map(
    trips.flatMap((t) => (t.tableWage === null ? [] : [[t.id, t.tableWage] as [string, number]]))
  )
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
