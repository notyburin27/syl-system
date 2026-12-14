// DB layer ของค่าเที่ยวทอยตู้ตามงานในวัน — server only (import prisma)
// แยกจาก towingDailyWage.ts เพื่อให้ client component import ค่าคงที่ได้โดยไม่ลาก prisma ไปด้วย
import { prisma } from '@/lib/prisma'
import { recalcAbsorbForDriverDay } from '@/lib/utils/towingAbsorb'
import { towingWageUpdates, type DayJob, type TowingWageUpdate } from '@/lib/utils/towingDailyWage'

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
