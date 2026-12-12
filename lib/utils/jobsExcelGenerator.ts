import ExcelJS from 'exceljs'
import { PassThrough } from 'node:stream'
import type { Job } from '@/types/job'
import { JOB_TYPES, getNoJobReasonLabel } from '@/types/job'
import dayjs from 'dayjs'
import 'dayjs/locale/th'
import { MONEY_FMT } from './money'

dayjs.locale('th')

type JobWithRelations = Job & {
  customer?: { name: string } | null
  pickupLocation?: { name: string } | null
  factoryLocation?: { name: string } | null
  returnLocation?: { name: string } | null
  transfers?: { isCompleted: boolean; amount: number | string }[] | null
  carryOverToJob?: { jobNumber: string } | null
}

// แถว banner (วันลา/วันหยุด/อาทิตย์/ไม่มีงาน) ที่ caller ประกอบมาแล้ว
export type ExportBanner = {
  day: number // วันที่ของเดือน (1-31)
  label: string // ข้อความ เช่น "🌴 ลาป่วย" / "🔴 วันหยุด"
}

const FONT_NAME = 'Angsana New'
const FONT_SIZE = 16
const TITLE_FONT_SIZE = 22
const NUM_FMT = '#,##0'
// ลิตรน้ำมันเก็บทศนิยม 2 ตำแหน่ง (Decimal(10,2)) — ใช้ #,##0 จะปัดเศษทิ้งตอนแสดง
const LITER_FMT = '#,##0.00'
const DATE_FMT = '[$-1070000]d/m/yy;@' // วันที่แบบไทย (d/m/yy)
// เส้นบางสีเทาอ่อนในแถวข้อมูล (ตรงกับ "White, Background 1, Darker 15%" ของ Excel)
const LIGHT_GRID_COLOR = { argb: 'FFD9D9D9' }
// คอลัมน์ตั้งแต่ตัวนี้ไปทางขวา (ยกยอด, โอน, รวมยอดโอน, ... ยกเลิก) ใช้เส้นบางสีดำตามเดิม
const LIGHT_GRID_END_HEADER = 'ยกยอด'

// สัดส่วนแบ่งรายได้ที่แสดงเป็นสูตรใต้ตาราง (คนขับ/บริษัท)
const SHARE_RATIOS = [0.55, 0.45]

const TITLE_ROW = 1
const HEADER_ROW = 2
const FIRST_DATA_ROW = 3

// Amounts of completed transfers, in the order they were stored (caller orders by createdAt asc)
function completedTransferAmounts(job: JobWithRelations): number[] {
  return (job.transfers ?? []).filter((t) => t.isCompleted).map((t) => Number(t.amount))
}

function computeDriverOverall(job: Job): number | null {
  const hasAny = job.advance || job.toll || job.pickupFee || job.returnFee || job.liftFee || job.storageFee || job.tire || job.other || job.fuelCashAmount
  if (!hasAny) return null
  return (
    Number(job.advance || 0) +
    Number(job.toll || 0) +
    Number(job.pickupFee || 0) +
    Number(job.returnFee || 0) +
    Number(job.liftFee || 0) +
    Number(job.storageFee || 0) +
    Number(job.tire || 0) +
    Number(job.other || 0) +
    Number(job.fuelCashAmount || 0)
  )
}

// Matches the table UI: overall − actualTransferPrev − completed transfers (missing prev counts as 0)
function computeDifference(job: JobWithRelations): number | null {
  const overall = computeDriverOverall(job)
  // Cancelled jobs void the driver's closing fees: difference = −(prev + completed transfers).
  if (overall === null && !job.isCancelled) return null
  const prev = Number(job.actualTransferPrev || 0)
  const completed = (job.transfers ?? []).filter((t) => t.isCompleted).reduce((s, t) => s + Number(t.amount), 0)
  return (job.isCancelled ? 0 : (overall ?? 0)) - prev - completed
}

function computeTotal(job: JobWithRelations): number | null {
  if (!job.transfers?.length) return null
  const completed = job.transfers.filter((t) => t.isCompleted).reduce((s, t) => s + Number(t.amount), 0)
  if (!completed) return null
  return completed
}

// exceljs เก็บ Date เป็น UTC — ถ้าใช้ new Date(local) วันที่จะเลื่อนตาม timezone ของเครื่อง
// (ไทย UTC+7 → ย้อนไป 1 วัน) จึงประกอบเป็น UTC midnight ให้ตรงวันเสมอ
function utcDate(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day));
}

function getJobTypeLabel(value: string): string {
  return JOB_TYPES.find((t) => t.value === value)?.label ?? value
}

// Advance jobs ("เบิกล่วงหน้า") have no driver settlement, so all summary columns
// (รวมคนรถปิดงาน, ส่วนต่าง, transfers, รวมยอดโอน) are left blank — matches the UI.
function isAdvanceType(job: Job): boolean {
  return job.jobType === 'advance'
}

// record ไม่มีงาน: แสดงเหตุผล/หมายเหตุแทนเลข JOB และ merge คอลัมน์เหมือน banner (ตรงกับตาราง UI)
function isNoJobType(job: Job): boolean {
  return job.jobType === 'noJob'
}

// "ไม่มีงาน (ซ่อมรถ: เปลี่ยนยาง)" / "ไม่มีงาน (ซ่อมรถ)" / "ไม่มีงาน"
function noJobLabel(job: Job): string {
  const reason = job.noJobReason ? getNoJobReasonLabel(job.noJobReason) : ''
  const remarks = job.remarks?.trim() || ''
  const detail = reason && remarks ? `${reason}: ${remarks}` : reason || remarks
  return detail ? `ไม่มีงาน (${detail})` : 'ไม่มีงาน'
}

type ColumnSpec = {
  header: string
  width: number
  /** ใส่ number format #,##0 — ถ้าเป็นเงินใส่ money / ลิตรใส่ liters ด้วย */
  numeric?: boolean
  /** คอลัมน์ราคา/ยอดเงิน → ทศนิยม 2 ตำแหน่ง (#,##0.00) */
  money?: boolean
  /** คอลัมน์ลิตรน้ำมัน → ทศนิยม 2 ตำแหน่ง (#,##0.00) */
  liters?: boolean
  /** รวมยอดท้ายตาราง (=SUM ของช่วงข้อมูล) */
  sum?: boolean
  /** ขอบเข้ม (medium) เพื่อแยกคอลัมน์/กลุ่มคอลัมน์ออกจากกันในทุกแถว */
  strongBorder?: 'left' | 'right' | 'both'
}

function numFmtOf(col: ColumnSpec): string {
  if (col.money) return MONEY_FMT
  if (col.liters) return LITER_FMT
  return NUM_FMT
}

function buildColumns(isAdmin: boolean, maxTransfers: number): ColumnSpec[] {
  return [
    { header: 'วันที่', width: 11.5 },
    { header: 'JOB/เลขที่', width: 15.7 },
    { header: 'ลักษณะงาน', width: 12.8 },
    { header: 'ลูกค้า', width: 13.2 },
    { header: 'SIZE', width: 8 },
    { header: 'สถานที่รับตู้', width: 15.8 },
    { header: 'โรงงาน', width: 27.3 },
    { header: 'สถานที่คืนตู้', width: 16.2 },
    ...(isAdmin
      ? [
          { header: 'ค่าขนส่ง', width: 11.7, numeric: true, money: true, sum: true, strongBorder: 'both' as const },
          { header: 'ค่าเที่ยวคนขับ', width: 12, numeric: true, money: true, sum: true, strongBorder: 'both' as const },
        ]
      : []),
    { header: 'เบิกล่วงหน้า', width: 11.5, numeric: true, money: true, sum: true },
    { header: 'ค่าทางด่วน', width: 11.5, numeric: true, money: true, sum: true },
    { header: 'ค่ารับตู้', width: 9.5, numeric: true, money: true, sum: true },
    { header: 'ค่าคืนตู้', width: 9.5, numeric: true, money: true, sum: true },
    { header: 'ค่ายกตู้', width: 9.5, numeric: true, money: true, sum: true },
    { header: 'ค่าฝากตู้', width: 9.5, numeric: true, money: true, sum: true },
    { header: 'ค่ายาง', width: 9.5, numeric: true, money: true, sum: true },
    { header: 'อื่นๆ', width: 9.5, numeric: true, money: true, sum: true },
    { header: 'รวมคนรถปิดงาน', width: 17, numeric: true, money: true, sum: true, strongBorder: 'both' },
    { header: 'หมายเหตุ', width: 20 },
    // ไมล์รถ → น้ำมันเครดิต (฿) เป็นกลุ่มเดียวกัน ตีกรอบเข้มรอบกลุ่ม
    { header: 'ไมล์รถ', width: 10.2, strongBorder: 'left' },
    { header: 'น้ำมัน OFF (ลิตร)', width: 12.2, numeric: true, liters: true, sum: true },
    { header: 'น้ำมันสด (ลิตร)', width: 12.2, numeric: true, liters: true, sum: true },
    { header: 'น้ำมันสด (฿)', width: 13, numeric: true, money: true, sum: true },
    { header: 'น้ำมันเครดิต (ลิตร)', width: 18, numeric: true, liters: true, sum: true },
    { header: 'น้ำมันเครดิต (฿)', width: 16, numeric: true, money: true, sum: true, strongBorder: 'right' },
    { header: 'ยกยอด', width: 11.5, numeric: true, money: true, sum: true, strongBorder: 'both' },
    ...Array.from({ length: maxTransfers }, (_, i) => ({
      header: `โอนครั้งที่ ${i + 1}`,
      width: 11.7,
      numeric: true,
      money: true,
    })),
    { header: 'รวมยอดโอน', width: 12, numeric: true, money: true, sum: true },
    { header: 'ส่วนต่าง', width: 10, numeric: true, money: true },
    { header: 'ยกยอดไป', width: 14 },
    { header: 'เคลียร์', width: 8 },
    { header: 'ยกเลิก', width: 8 },
  ]
}

// ข้อมูลหนึ่ง sheet (คนขับหนึ่งคน) — ใช้ทั้ง export รายคนและ export ทั้งหมด
export type DriverSheetData = {
  driverName: string
  vehicleNumber?: string
  jobs: JobWithRelations[]
  banners?: ExportBanner[]
}

// workbook แบบปกติและแบบ streaming มี API ที่เราใช้ (addWorksheet/getRow/getColumn/
// mergeCells/columns/views) เหมือนกัน แต่ type ของ exceljs ไม่ได้ประกาศร่วมกันไว้
type AnyWorkbook = ExcelJS.Workbook | ExcelJS.stream.xlsx.WorkbookWriter

// สร้าง worksheet หนึ่งแผ่นลงใน workbook ที่ส่งเข้ามา
// (แยกจาก generateJobsExcel เพื่อให้ export ทั้งหมดวนสร้างหลาย sheet ในไฟล์เดียวได้)
function buildJobsWorksheet(
  workbook: AnyWorkbook,
  sheetName: string,
  jobs: JobWithRelations[],
  driverName: string,
  month: string,
  vehicleNumber?: string,
  isAdmin = false,
  banners: ExportBanner[] = [],
): ExcelJS.Worksheet {
  // Max number of completed transfers across all jobs this month → one column per transfer
  const maxTransfers = jobs.reduce((max, job) => (isAdvanceType(job) ? max : Math.max(max, completedTransferAmounts(job).length)), 0)
  const columns = buildColumns(isAdmin, maxTransfers)
  const totalCols = columns.length

  type CellValue = string | number | Date | null
  const jobRows = jobs.map((job) => {
    const advance = isAdvanceType(job)
    const noJob = isNoJobType(job)
    const amounts = advance ? [] : completedTransferAmounts(job)
    // One cell per transfer column; blank when this job has fewer transfers than maxTransfers
    const transferCells = Array.from({ length: maxTransfers }, (_, i) => (i < amounts.length ? amounts[i] : null))
    const day = job.jobDate ? dayjs(job.jobDate).date() : 0
    const cells: CellValue[] = [
      job.jobDate ? utcDate(dayjs(job.jobDate).year(), dayjs(job.jobDate).month() + 1, dayjs(job.jobDate).date()) : null,
      // ไม่มีงาน = label พาด 4 คอลัมน์, เบิกล่วงหน้า = ไม่โชว์เลขที่ ADV
      noJob ? noJobLabel(job) : advance ? null : job.jobNumber,
      noJob ? null : getJobTypeLabel(job.jobType),
      noJob ? null : (job.customer?.name ?? null),
      noJob ? null : (job.size ?? null),
      job.pickupLocation?.name ?? null,
      job.factoryLocation?.name ?? null,
      job.returnLocation?.name ?? null,
      ...(isAdmin ? [job.income != null ? Number(job.income) : null, job.driverWage != null ? Number(job.driverWage) : null] : []),
      job.advance != null ? Number(job.advance) : null,
      job.toll != null ? Number(job.toll) : null,
      job.pickupFee != null ? Number(job.pickupFee) : null,
      job.returnFee != null ? Number(job.returnFee) : null,
      job.liftFee != null ? Number(job.liftFee) : null,
      job.storageFee != null ? Number(job.storageFee) : null,
      job.tire != null ? Number(job.tire) : null,
      job.other != null ? Number(job.other) : null,
      advance ? null : computeDriverOverall(job),
      noJob ? null : (job.remarks ?? null), // ไม่มีงาน: หมายเหตุอยู่ใน label แล้ว

      job.mileage != null ? Number(job.mileage) : null,
      job.fuelOfficeLiters != null ? Number(job.fuelOfficeLiters) : null,
      job.fuelCashLiters != null ? Number(job.fuelCashLiters) : null,
      job.fuelCashAmount != null ? Number(job.fuelCashAmount) : null,
      job.fuelCreditLiters != null ? Number(job.fuelCreditLiters) : null,
      job.fuelCreditAmount != null ? Number(job.fuelCreditAmount) : null,
      job.actualTransferPrev != null ? Number(job.actualTransferPrev) : null,
      ...transferCells,
      advance ? null : computeTotal(job),
      advance ? null : computeDifference(job),
      advance ? null : (job.carryOverToJob?.jobNumber ?? null),
      job.clearStatus ? '✓' : null,
      job.isCancelled ? '✓' : null,
    ]
    return { day, cells, isBanner: false, isMerged: noJob, cancelled: !!job.isCancelled }
  })

  // คอลัมน์ index: วันที่=0, JOB=1, ลักษณะงาน=2, ลูกค้า=3, SIZE=4
  const BANNER_LABEL_COL = 1 // JOB/เลขที่
  const BANNER_LABEL_SPAN = 4 // JOB+ลักษณะงาน+ลูกค้า+SIZE
  // banner rows: วันที่ = เลขวัน, label ที่ JOB (merge 4 คอลัมน์), ที่เหลือว่าง
  const [bannerYear, bannerMonth] = month.split('-').map(Number)
  const bannerRows = banners.map((b) => {
    const cells: CellValue[] = Array(totalCols).fill(null)
    cells[0] = utcDate(bannerYear, bannerMonth, b.day)
    cells[BANNER_LABEL_COL] = b.label
    return { day: b.day, cells, isBanner: true, isMerged: true, cancelled: false }
  })

  // รวม jobs + banners เรียงตามวันที่
  const merged = [...jobRows, ...bannerRows].sort((a, b) => a.day - b.day)

  // views ต้องตั้งตอน addWorksheet — streaming writer เปิด ws.views เป็น getter อย่างเดียว
  const ws = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', ySplit: HEADER_ROW }],
  }) as ExcelJS.Worksheet

  ws.columns = columns.map((c) => ({ width: c.width }))

  const lastDataRow = FIRST_DATA_ROW + merged.length - 1

  // --- Title ---
  const titleRow = ws.getRow(TITLE_ROW)
  titleRow.getCell(1).value = `รายการงานวิ่ง - ${vehicleNumber ? `${driverName} ${vehicleNumber}` : driverName} - เดือน ${dayjs(month).format('MMMM YYYY')}`
  titleRow.getCell(1).font = { name: FONT_NAME, size: TITLE_FONT_SIZE, bold: true }
  titleRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' }
  titleRow.height = 62
  ws.mergeCells(TITLE_ROW, 1, TITLE_ROW, totalCols)

  // --- เส้นตั้ง ---
  // edge e = เส้นระหว่างคอลัมน์ index e-1 กับ e (0 = ขอบซ้ายสุด, totalCols = ขอบขวาสุด)
  // คิดเป็นรายเส้นแล้วให้ทั้งสองเซลล์ที่ชนกันใช้ค่าเดียวกัน ไม่งั้น Excel เลือกแสดงเส้นใดเส้นหนึ่งไม่แน่นอน
  const isStrongEdge = (e: number): boolean => {
    const leftCol = columns[e - 1]?.strongBorder
    const rightCol = columns[e]?.strongBorder
    return leftCol === 'right' || leftCol === 'both' || rightCol === 'left' || rightCol === 'both'
  }
  const edgeStyle = (e: number): ExcelJS.BorderStyle => (isStrongEdge(e) ? 'medium' : 'thin')

  // แถวข้อมูล: เส้นบางสีเทาเฉพาะช่วงคอลัมน์ก่อน "ยกยอด" ส่วนที่เหลือเป็นเส้นดำ
  const lightGridEnd = columns.findIndex((c) => c.header === LIGHT_GRID_END_HEADER)
  const inLightGrid = (i: number) => i < lightGridEnd
  const thinSide = (light: boolean): Partial<ExcelJS.Border> =>
    light ? { style: 'thin', color: LIGHT_GRID_COLOR } : { style: 'thin' }
  // เส้นตั้งในแถวข้อมูลเป็นสีเทาเมื่อคอลัมน์ทั้งสองฝั่ง (ที่มีอยู่จริง) อยู่ในช่วงเส้นเทา
  const dataEdge = (e: number): Partial<ExcelJS.Border> =>
    isStrongEdge(e)
      ? { style: 'medium' }
      : thinSide((e === 0 || inLightGrid(e - 1)) && (e === totalCols || inLightGrid(e)))

  // --- Header ---
  const headerRow = ws.getRow(HEADER_ROW)
  headerRow.height = 44 // รองรับ header 2 บรรทัด (wrapText)
  // หัวตารางตีกรอบเข้มรอบทั้งแถว เส้นคั่นข้างในเป็นเส้นบางสีดำ (ยกเว้นเส้นแบ่งกลุ่ม)
  const headerEdge = (e: number): ExcelJS.BorderStyle => (e === 0 || e === totalCols ? 'medium' : edgeStyle(e))

  columns.forEach((col, i) => {
    const cell = headerRow.getCell(i + 1)
    cell.value = col.header
    cell.font = { name: FONT_NAME, size: FONT_SIZE, bold: true }
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    cell.border = {
      top: { style: 'medium' },
      bottom: { style: 'medium' },
      left: { style: headerEdge(i) },
      right: { style: headerEdge(i + 1) },
    }
  })

  // --- Data ---
  merged.forEach((row, idx) => {
    const excelRow = ws.getRow(FIRST_DATA_ROW + idx)
    excelRow.height = 29
    // แถวสุดท้ายใช้เส้นล่างสีดำคั่นกับแถวสรุป (ต้องตรงกับเส้นบนของแถวสรุปแรก)
    const isLastDataRow = idx === merged.length - 1
    row.cells.forEach((value, i) => {
      const cell = excelRow.getCell(i + 1)
      if (value !== null) cell.value = value
      // งานที่ยกเลิก — ขีดฆ่าทั้งแถวให้เห็นชัดว่าไม่นับในรายงาน
      cell.font = { name: FONT_NAME, size: FONT_SIZE, ...(row.cancelled ? { strike: true } : {}) }
      cell.border = { bottom: thinSide(inLightGrid(i) && !isLastDataRow), left: dataEdge(i), right: dataEdge(i + 1) }
      if (i === 0) {
        cell.numFmt = DATE_FMT
        cell.alignment = { horizontal: 'center', vertical: 'middle' }
      } else if (columns[i].numeric || columns[i].money) {
        cell.numFmt = numFmtOf(columns[i])
        cell.alignment = { horizontal: 'center', vertical: 'middle' }
      } else {
        cell.alignment = { vertical: 'middle' }
      }
    })
    if (row.isMerged) {
      const r = FIRST_DATA_ROW + idx
      ws.mergeCells(r, BANNER_LABEL_COL + 1, r, BANNER_LABEL_COL + BANNER_LABEL_SPAN)
    }
  })

  // --- แถวสรุปท้ายตาราง ---
  // แถวละหนึ่งสัดส่วนแบ่งรายได้ (F = %, G = สูตรหักส่วนที่เหลือจากยอดรวมรายได้)
  // และแถวสุดท้ายรวมทุกคอลัมน์ตัวเลขด้วย =SUM(ช่วงข้อมูล)
  const incomeColIdx = columns.findIndex((c) => c.header === 'ค่าขนส่ง')
  const summaryStartRow = lastDataRow + 1
  const summaryLastRow = summaryStartRow + SHARE_RATIOS.length - 1
  const incomeCol = incomeColIdx >= 0 ? ws.getColumn(incomeColIdx + 1).letter : null

  SHARE_RATIOS.forEach((ratio, i) => {
    const rowIdx = summaryStartRow + i
    const row = ws.getRow(rowIdx)
    row.height = 29

    const ratioCell = row.getCell(6) // คอลัมน์ F
    ratioCell.value = ratio
    ratioCell.numFmt = '0%'
    ratioCell.font = { name: FONT_NAME, size: FONT_SIZE, bold: true }
    ratioCell.alignment = { horizontal: 'center', vertical: 'middle' }
    ratioCell.border = { left: { style: 'thin' }, right: { style: 'thin' } }

    const amountCell = row.getCell(7) // คอลัมน์ G
    if (incomeCol) {
      // ยอดของสัดส่วนนี้ = รายได้รวม − ส่วนของอีกฝ่าย
      const otherPct = Math.round((1 - ratio) * 100)
      amountCell.value = { formula: `${incomeCol}${summaryLastRow}-(${incomeCol}${summaryLastRow}*${otherPct}/100)` }
    }
    amountCell.numFmt = MONEY_FMT
    amountCell.font = { name: FONT_NAME, size: FONT_SIZE, bold: true }
    amountCell.alignment = { vertical: 'middle' }

    // ตีขอบทุกคอลัมน์ในแถวนี้ ไม่งั้นกรอบด้านล่างตารางจะขาดเป็นช่วงๆ
    // แถวแรกของกลุ่มสรุป: ช่วงเส้นเทาคั่นจากแถวข้อมูลด้วยเส้นดำบาง
    // ส่วนช่วงยกยอด→ยกเลิก ปิดขอบบนเข้มเหมือนเดิม
    columns.forEach((_, i) => {
      row.getCell(i + 1).border = {
        ...(rowIdx === summaryStartRow ? { top: { style: inLightGrid(i) ? ('thin' as const) : ('medium' as const) } } : {}),
        left: { style: edgeStyle(i) },
        right: { style: edgeStyle(i + 1) },
      }
    })

    ws.mergeCells(rowIdx, 1, rowIdx, 5)
  })

  // แถวรวมยอด (แถวสุดท้ายของกลุ่มสรุป)
  // ตีขอบทุกคอลัมน์ ไม่ใช่เฉพาะช่องที่มีสูตร ไม่งั้นกรอบล่างจะขาดเป็นช่วงๆ
  const totalRow = ws.getRow(summaryLastRow)
  columns.forEach((col, i) => {
    const cell = totalRow.getCell(i + 1)
    if (col.sum) {
      const letter = ws.getColumn(i + 1).letter
      cell.value = { formula: `SUM(${letter}${FIRST_DATA_ROW}:${letter}${lastDataRow})` }
      cell.numFmt = numFmtOf(col)
      cell.alignment = { horizontal: 'center', vertical: 'middle' }
    }
    cell.font = { name: FONT_NAME, size: FONT_SIZE, bold: true }
    cell.border = {
      top: { style: 'medium' },
      bottom: { style: 'medium' },
      left: { style: edgeStyle(i) },
      right: { style: edgeStyle(i + 1) },
    }
  })

  // --- แถวสรุปพิเศษท้ายสุด: ยอดรวมโอนเงินให้ พขร + รวมเติมน้ำมันทั้งหมด ---
  const advanceColIdx = columns.findIndex((c) => c.header === 'เบิกล่วงหน้า')
  const driverTotalColIdx = columns.findIndex((c) => c.header === 'รวมคนรถปิดงาน')
  const fuelOfficeLitersColIdx = columns.findIndex((c) => c.header === 'น้ำมัน OFF (ลิตร)')
  const fuelCashLitersColIdx = columns.findIndex((c) => c.header === 'น้ำมันสด (ลิตร)')
  const fuelCreditLitersColIdx = columns.findIndex((c) => c.header === 'น้ำมันเครดิต (ลิตร)')

  const extraSummaryRow = (rowIdx: number, label: string, note: string, valueCol: number, formula: string, numFmt: string) => {
    const row = ws.getRow(rowIdx)
    row.height = 29

    const labelCell = row.getCell(1)
    labelCell.value = label
    labelCell.font = { name: FONT_NAME, size: FONT_SIZE, bold: true }
    labelCell.alignment = { horizontal: 'right', vertical: 'middle' }
    if (valueCol > 1) ws.mergeCells(rowIdx, 1, rowIdx, valueCol - 1)

    const valueCell = row.getCell(valueCol)
    valueCell.value = { formula }
    valueCell.numFmt = numFmt
    valueCell.font = { name: FONT_NAME, size: FONT_SIZE, bold: true }
    valueCell.alignment = { horizontal: 'center', vertical: 'middle' }

    const noteCell = row.getCell(valueCol + 1)
    noteCell.value = note
    noteCell.font = { name: FONT_NAME, size: FONT_SIZE }
    noteCell.alignment = { horizontal: 'left', vertical: 'middle' }
  }

  if (advanceColIdx >= 0 && driverTotalColIdx >= 0) {
    const advanceCol = ws.getColumn(advanceColIdx + 1).letter
    const driverTotalCol = ws.getColumn(driverTotalColIdx + 1).letter
    // น้ำมันสด (฿) รวมอยู่ใน "รวมคนรถปิดงาน" แล้ว (computeDriverOverall) — ห้ามบวกซ้ำ
    extraSummaryRow(
      summaryLastRow + 1,
      'ยอดรวมโอนเงินงานให้ พขร ทั้งหมด',
      '(เบิกล่วงหน้า+รวมคนรถปิดงาน+น้ำมันเงินสดบาท)',
      advanceColIdx + 1,
      `${advanceCol}${summaryLastRow}+${driverTotalCol}${summaryLastRow}`,
      MONEY_FMT,
    )
  }

  if (fuelOfficeLitersColIdx >= 0 && fuelCashLitersColIdx >= 0 && fuelCreditLitersColIdx >= 0) {
    const fuelOfficeLitersCol = ws.getColumn(fuelOfficeLitersColIdx + 1).letter
    const fuelCashLitersCol = ws.getColumn(fuelCashLitersColIdx + 1).letter
    const fuelCreditLitersCol = ws.getColumn(fuelCreditLitersColIdx + 1).letter
    extraSummaryRow(
      summaryLastRow + 2,
      'รวมเติมน้ำมันทั้งหมด จำนวน',
      'ลิตร',
      fuelOfficeLitersColIdx + 1,
      `SUM(${fuelOfficeLitersCol}${FIRST_DATA_ROW}:${fuelOfficeLitersCol}${lastDataRow})+SUM(${fuelCashLitersCol}${FIRST_DATA_ROW}:${fuelCashLitersCol}${lastDataRow})+SUM(${fuelCreditLitersCol}${FIRST_DATA_ROW}:${fuelCreditLitersCol}${lastDataRow})`,
      LITER_FMT,
    )
  }

  return ws
}

export async function generateJobsExcel(
  jobs: JobWithRelations[],
  driverName: string,
  month: string,
  vehicleNumber?: string,
  isAdmin = false,
  banners: ExportBanner[] = [],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  buildJobsWorksheet(workbook, 'งาน', jobs, driverName, month, vehicleNumber, isAdmin, banners)
  const arrayBuffer = await workbook.xlsx.writeBuffer()
  return Buffer.from(arrayBuffer)
}

// ชื่อ sheet: Excel จำกัด 31 ตัวอักษร, ห้ามใช้ : \\ / ? * [ ] และห้ามซ้ำ
function toSheetName(name: string, used: Set<string>): string {
  const base = (name.replace(/[:\\/?*[\]]/g, ' ').trim() || 'คนขับ').slice(0, 31)
  if (!used.has(base)) {
    used.add(base)
    return base
  }
  // ชื่อซ้ำ → ต่อท้าย (2), (3), ... โดยตัดให้ยังไม่เกิน 31 ตัว
  for (let i = 2; ; i++) {
    const suffix = ` (${i})`
    const candidate = base.slice(0, 31 - suffix.length) + suffix
    if (!used.has(candidate)) {
      used.add(candidate)
      return candidate
    }
  }
}

// Export ทั้งหมด: หนึ่งไฟล์ หนึ่ง sheet ต่อคนขับหนึ่งคน
//
// ใช้ streaming writer: แต่ละ sheet ถูก commit ทันทีที่สร้างเสร็จ → byte ไหลออก stream
// และ row ของคนนั้นถูกปล่อยจาก memory ทำให้ export คนขับหลักร้อยคนไม่บวมตามจำนวนคน
// (commit ทั้ง sheet ทีเดียว ไม่ commit ทีละ row เพราะ mergeCells ต้องเข้าถึง cell
// ที่ยังไม่ commit — title/banner/แถวสรุป ใช้ merge ทั้งหมด)
//
// drivers เป็น AsyncIterable เพื่อให้ caller ดึงข้อมูลทีละ batch ได้ ไม่ต้องโหลดงาน
// ของทุกคนมาไว้ใน memory พร้อมกันก่อนเริ่มเขียน
export function streamAllDriversJobsExcel(
  drivers: AsyncIterable<DriverSheetData> | Iterable<DriverSheetData>,
  month: string,
  isAdmin = false,
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      // WorkbookWriter เขียนลง stream ที่เราส่งให้ — ต่อเข้ากับ ReadableStream ของ Response
      const sink = new PassThrough()
      sink.on('data', (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)))

      const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
        stream: sink,
        useStyles: true, // จำเป็น — ทั้ง sheet ใช้ font/border/numFmt
        useSharedStrings: false, // shared strings ต้องเก็บทุก string ไว้จนจบไฟล์ = กิน memory
      })

      const finished = new Promise<void>((resolve, reject) => {
        sink.on('end', resolve)
        sink.on('error', reject)
      })

      try {
        const used = new Set<string>()
        for await (const d of drivers) {
          const ws = buildJobsWorksheet(
            workbook,
            toSheetName(d.driverName, used),
            d.jobs,
            d.driverName,
            month,
            d.vehicleNumber,
            isAdmin,
            d.banners ?? [],
          )
          // ปิด sheet ของคนนี้ทันที → เขียนลง zip แล้วคืน memory
          ws.commit()
        }
        await workbook.commit()
        await finished
        controller.close()
      } catch (err) {
        controller.error(err)
      }
    },
  })
}
