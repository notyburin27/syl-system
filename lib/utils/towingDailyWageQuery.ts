// DB layer ของค่าเที่ยวทอยตู้ตามงานในวัน — server only (import prisma)
// แยกจาก towingDailyWage.ts เพื่อให้ client component import ค่าคงที่ได้โดยไม่ลาก prisma ไปด้วย
import { prisma } from '@/lib/prisma'
import { recalcAbsorbForDriverDay } from '@/lib/utils/towingAbsorb'
import { towingWageUpdates, type DayJob, type TowingWageUpdate } from '@/lib/utils/towingDailyWage'
import { getPairedSize } from '@/types/job'

const DAY_JOB_SELECT = {
  id: true,
  driverId: true,
  jobDate: true,
  jobType: true,
  size: true,
  isCancelled: true,
  clearStatus: true,
  isTowingAbsorbed: true,
  driverWage: true,
  pairLinkAsSecondary: { select: { id: true } },
  pairLinkAsPrimary: { select: { id: true } },
} as const

type DayJobRow = {
  id: string
  driverId: string | null
  jobDate: Date
  jobType: string
  size: string | null
  isCancelled: boolean
  clearStatus: boolean
  isTowingAbsorbed: boolean
  driverWage: { toString(): string } | null
  pairLinkAsSecondary: { id: string } | null
  pairLinkAsPrimary: { id: string } | null
}

/** อัตราค่าเที่ยวทอยตู้ต่อ size (ทอยตู้ไม่ผูกโรงงาน → factoryLocationId null) */
type TowingRates = Map<string, number>

async function loadTowingRates(): Promise<TowingRates> {
  const rates = await prisma.rateDriverWage.findMany({
    where: { jobType: 'towing', factoryLocationId: null },
    select: { size: true, driverWage: true },
  })
  return new Map(rates.map((r) => [r.size, Number(r.driverWage)]))
}

/** ใบที่ถือยอดของคู่ใช้อัตราคู่ (2x20DC) แม้ size ใน DB ยังเป็น 20DC — เหมือน prefill-rates */
function tableWageOf(r: DayJobRow, rates: TowingRates): number | null {
  if (r.jobType !== 'towing' || !r.size) return null
  const size = r.pairLinkAsPrimary ? getPairedSize(r.size) ?? r.size : r.size
  return rates.get(size) ?? null
}

const toDayJob = (r: DayJobRow, rates: TowingRates): DayJob => ({
  id: r.id,
  jobType: r.jobType,
  isCancelled: r.isCancelled,
  clearStatus: r.clearStatus,
  isTowingAbsorbed: r.isTowingAbsorbed,
  isPairSecondary: !!r.pairLinkAsSecondary,
  driverWage: r.driverWage === null ? null : Number(r.driverWage),
  tableWage: tableWageOf(r, rates),
})

/** jobDate เป็น @db.Date (เที่ยงคืน UTC) — ใช้ส่วนวันที่ของ ISO เป็น key */
const dayKey = (driverId: string, jobDate: Date) =>
  `${driverId}|${jobDate.toISOString().slice(0, 10)}`

/** update แยกตามค่า — ค่าเที่ยวมีไม่กี่ค่า (100 + อัตราตามตาราง) จึงได้ไม่กี่ query */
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
  const [rows, rates] = await Promise.all([
    prisma.job.findMany({ where: { driverId, jobDate }, select: DAY_JOB_SELECT }),
    loadTowingRates(),
  ])
  const updates = towingWageUpdates(rows.map((r) => toDayJob(r, rates)))
  await applyUpdates(updates)
  return updates
}

/** คนขับ+วันที่ทุกคู่ในช่วง [start, end) ที่มีทอยตู้ */
export async function recalcTowingWagesForRange(start: Date, end: Date): Promise<TowingWageUpdate[]> {
  const [rows, rates] = await Promise.all([
    prisma.job.findMany({
      where: { jobDate: { gte: start, lt: end }, driverId: { not: null } },
      select: DAY_JOB_SELECT,
    }),
    loadTowingRates(),
  ])
  const groups = new Map<string, DayJob[]>()
  for (const r of rows) {
    const key = dayKey(r.driverId!, r.jobDate)
    groups.set(key, [...(groups.get(key) ?? []), toDayJob(r, rates)])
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
