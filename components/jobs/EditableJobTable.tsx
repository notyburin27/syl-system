'use client'

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { Table, Button, App, DatePicker, Checkbox, Tag, Tooltip } from 'antd'
import {
  FormOutlined,
  PlusOutlined,
  DeleteOutlined,
  UnlockOutlined,
  ArrowLeftOutlined,
  DashboardOutlined,
  DownloadOutlined,
  LoadingOutlined,
  CheckOutlined,
  CheckCircleOutlined,
  CalendarOutlined,
  LinkOutlined,
  DisconnectOutlined,
} from '@ant-design/icons'
import { useRouter, useSearchParams } from 'next/navigation'
import JobTableCell from './JobTableCell'
import { formatMoney, formatSignedMoney } from '@/lib/utils/money'
import JobFormModal from './JobFormModal'
import LeaveManagerModal from './LeaveManagerModal'
import PairJobModal from './PairJobModal'
import type { Job, Customer, Location } from '@/types/job'
import type { TowingWageUpdate } from '@/lib/utils/towingDailyWage'
import {
  JOB_TYPES,
  SIZE_OPTIONS,
  getNoJobReasonLabel,
  isPairableJobType,
  isPairableSize,
} from '@/types/job'
import type { DriverLeave, CompanyHoliday } from '@/types/leave'
import { LEAVE_TYPE_LABELS } from '@/types/leave'
import dayjs from 'dayjs'
import 'dayjs/locale/th'

dayjs.locale('th')

interface EditableJobTableProps {
  driverId: string
  driverName: string
  vehicleNumber?: string | null
  month: string // format: YYYY-MM
  isAdmin: boolean
  /** ADMIN | SENIOR_STAFF — แยกจาก isAdmin ที่คุมการมองเห็นคอลัมน์การเงิน */
  canPairJobs: boolean
  /** ADMIN | MANAGER — ปุ่มไปหน้าช่วงน้ำมัน */
  canViewFuelSegments?: boolean
}

interface BannerRow {
  _banner: 'leave' | 'holiday' | 'sunday' | 'noJob'
  _bannerKey: string // unique key e.g. "banner-2026-06-04"
  jobDate: string // YYYY-MM-DD — ใช้เรียงและแสดงเลขวัน
  label: string // ข้อความที่แสดง เช่น "🌴 ลาป่วย — เป็นไข้"
}

type RowData = Job | BannerRow

function isBanner(row: RowData): row is BannerRow {
  return '_banner' in row
}

function getRowKey(row: RowData): string {
  return isBanner(row) ? row._bannerKey : row.id
}

export default function EditableJobTable({
  driverId,
  driverName,
  vehicleNumber,
  month,
  isAdmin,
  canPairJobs,
  canViewFuelSegments = false,
}: EditableJobTableProps) {
  const { message, modal } = App.useApp()
  const router = useRouter()
  const searchParams = useSearchParams()
  const [jobs, setJobs] = useState<Job[]>([])
  const [loading, setLoading] = useState(false)
  const [modalEditMode, setModalEditMode] = useState(false)

  // Job form modal state
  const [formModalOpen, setFormModalOpen] = useState(false)
  const [formModalMode, setFormModalMode] = useState<'create' | 'edit'>('create')
  const [formModalJob, setFormModalJob] = useState<Job | null>(null)
  const [formModalJobLoading, setFormModalJobLoading] = useState(false)

  const [clearingId, setClearingId] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  // Job pairing state
  const [pairModalJob, setPairModalJob] = useState<Job | null>(null)
  const [unpairingId, setUnpairingId] = useState<string | null>(null)

  // งานที่ถูกส่งมาจากโมดัลค้นหา (?highlight=jobId) — scroll ไปหาแล้วเรืองแสงชั่วคราว
  const highlightId = searchParams.get('highlight')
  const [highlightedId, setHighlightedId] = useState<string | null>(null)

  useEffect(() => {
    if (!highlightId || loading) return
    if (!jobs.some((j) => j.id === highlightId)) return

    setHighlightedId(highlightId)
    // รอ antd render แถวเสร็จก่อนค่อย scroll
    const scrollTimer = setTimeout(() => {
      document
        .querySelector(`[data-row-key="${highlightId}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 150)
    const fadeTimer = setTimeout(() => setHighlightedId(null), 3000)
    return () => {
      clearTimeout(scrollTimer)
      clearTimeout(fadeTimer)
    }
  }, [highlightId, loading, jobs])

  const handleExport = async () => {
    setExporting(true)
    try {
      const params = new URLSearchParams({ driverId, driverName, month, vehicleNumber: vehicleNumber ?? '' })
      const res = await fetch(`/api/jobs/export?${params}`)
      if (!res.ok) throw new Error()
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const namePart = vehicleNumber ? `${driverName} ${vehicleNumber}` : driverName
      a.download = `รายการงานวิ่ง - ${namePart} - ${month}.xlsx`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      message.error('เกิดข้อผิดพลาดในการ export')
    } finally {
      setExporting(false)
    }
  }

  // Save status indicator
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const saveTimerRef = useRef<NodeJS.Timeout | null>(null)

  const handleSaveStatus = useCallback((status: 'saving' | 'saved' | 'error') => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    setSaveStatus(status)
    if (status === 'saved') {
      saveTimerRef.current = setTimeout(() => setSaveStatus('idle'), 2000)
    }
  }, [])

  // Reference data
  const [customers, setCustomers] = useState<Customer[]>([])

  const [locations, setLocations] = useState<Location[]>([])

  // Quick add modal

  // Import modal

  // Leave & holiday data (สำหรับ banner rows)
  const [leaves, setLeaves] = useState<DriverLeave[]>([])
  const [holidays, setHolidays] = useState<CompanyHoliday[]>([])
  const [leaveModalOpen, setLeaveModalOpen] = useState(false)

  const fetchLeavesAndHolidays = useCallback(async () => {
    try {
      const [leaveRes, holidayRes] = await Promise.all([
        fetch(`/api/jobs/leaves?driverId=${driverId}&month=${month}`),
        fetch(`/api/jobs/holidays?month=${month}`),
      ])
      if (leaveRes.ok) setLeaves(await leaveRes.json())
      if (holidayRes.ok) setHolidays(await holidayRes.json())
    } catch {
      // silent — banner เป็นข้อมูลเสริม ไม่ควรบล็อกตาราง
    }
  }, [driverId, month])

  const fetchJobs = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/jobs?month=${month}&driverId=${driverId}`)
      if (res.ok) {
        const data = await res.json()
        setJobs(data)
      }
    } catch {
      message.error('เกิดข้อผิดพลาดในการดึงข้อมูล')
    } finally {
      setLoading(false)
    }
  }, [month, driverId, message])

  const fetchReferenceData = useCallback(async () => {
    const [custRes, locRes] = await Promise.all([
      fetch('/api/customers'),
      fetch('/api/locations'),
    ])
    if (custRes.ok) setCustomers(await custRes.json())
    if (locRes.ok) setLocations(await locRes.json())
  }, [])

  useEffect(() => {
    fetchJobs()
    fetchReferenceData()
    fetchLeavesAndHolidays()
  }, [fetchJobs, fetchReferenceData, fetchLeavesAndHolidays])

  const factoryLocations = useMemo(
    () => locations.filter((l) => l.type === 'factory'),
    [locations]
  )
  const generalLocations = useMemo(
    () => locations.filter((l) => l.type === 'general'),
    [locations]
  )

  // identity คงที่เพื่อให้ React.memo ของ JobTableCell ทำงาน (ไม่งั้นสร้าง array ใหม่ทุก render)
  const jobTypeOptions = useMemo(() => JOB_TYPES.map((t) => ({ value: t.value, label: t.label })), [])
  const sizeOptions = useMemo(() => SIZE_OPTIONS.map((s) => ({ value: s, label: s })), [])
  const customerOptions = useMemo(() => customers.map((c) => ({ value: c.id, label: c.name })), [customers])
  const generalLocationOptions = useMemo(
    () => generalLocations.map((l) => ({ value: l.id, label: l.name })),
    [generalLocations]
  )
  const factoryLocationOptions = useMemo(
    () => factoryLocations.map((l) => ({ value: l.id, label: l.name })),
    [factoryLocations]
  )

  // Combined data: jobs + banner rows (วันลา/วันหยุด/อาทิตย์/ไม่มีงาน)
  const dataSource: RowData[] = useMemo(() => {
    const sorted = [...jobs].sort(
      (a, b) => new Date(a.jobDate).getTime() - new Date(b.jobDate).getTime()
    )

    // นับวันที่มีงานแล้ว (งานชนะทุกอย่าง — วันไหนมีงานไม่ขึ้น banner)
    const jobDateSet = new Set(
      jobs.map((j) => dayjs(j.jobDate).format('YYYY-MM-DD'))
    )
    const leaveMap = new Map<string, DriverLeave>()
    leaves.forEach((l) => leaveMap.set(dayjs(l.leaveDate).format('YYYY-MM-DD'), l))
    const holidayMap = new Map<string, CompanyHoliday>()
    holidays.forEach((h) => holidayMap.set(dayjs(h.holidayDate).format('YYYY-MM-DD'), h))

    const [year, mon] = month.split('-').map(Number)
    const daysInMonth = dayjs(`${month}-01`).daysInMonth()
    const today = dayjs().startOf('day')

    const banners: BannerRow[] = []
    for (let d = 1; d <= daysInMonth; d++) {
      const date = dayjs(new Date(year, mon - 1, d))
      const key = date.format('YYYY-MM-DD')

      // วันที่มีงาน → ไม่ขึ้น banner (งานชนะ)
      if (jobDateSet.has(key)) continue

      // วันลา → ขึ้นเสมอ แม้อนาคต (ข้อมูลที่ตั้งใจใส่)
      const leave = leaveMap.get(key)
      if (leave) {
        const noteSuffix = leave.note ? ` — ${leave.note}` : ''
        banners.push({
          _banner: 'leave',
          _bannerKey: `banner-${key}`,
          jobDate: key,
          label: `${LEAVE_TYPE_LABELS[leave.leaveType]}${noteSuffix}`,
        })
        continue
      }

      // banner วันว่าง (วันหยุด/อาทิตย์/ไม่มีงาน) → ซ่อนถ้าเป็นอนาคต
      if (date.isAfter(today)) continue

      const holiday = holidayMap.get(key)
      if (holiday) {
        banners.push({
          _banner: 'holiday',
          _bannerKey: `banner-${key}`,
          jobDate: key,
          label: holiday.name,
        })
      } else if (date.day() === 0) {
        banners.push({
          _banner: 'sunday',
          _bannerKey: `banner-${key}`,
          jobDate: key,
          label: 'วันอาทิตย์',
        })
      } else {
        banners.push({
          _banner: 'noJob',
          _bannerKey: `banner-${key}`,
          jobDate: key,
          label: 'ไม่มีงาน',
        })
      }
    }

    // รวม jobs + banners เรียงตามวันที่
    return [...sorted, ...banners].sort(
      (a, b) => new Date(a.jobDate).getTime() - new Date(b.jobDate).getTime()
    )
  }, [jobs, leaves, holidays, month])

  // Debounced save: batch pending changes per job
  const pendingChangesRef = useRef<Map<string, Record<string, unknown>>>(new Map())
  const debounceTimersRef = useRef<Map<string, NodeJS.Timeout>>(new Map())

  /** ค่าเที่ยวทอยตู้ที่ server คำนวณใหม่ทั้งวัน — อัปเดตแถวที่เกี่ยวข้องโดยไม่ต้องโหลดใหม่ */
  const applyTowingWageUpdates = useCallback((updates: TowingWageUpdate[] | undefined, selfId?: string) => {
    if (!updates?.length) return
    const byId = new Map(updates.map((u) => [u.id, u.driverWage]))
    setJobs((prev) => prev.map((j) => (byId.has(j.id) ? { ...j, driverWage: byId.get(j.id)! } : j)))
    const others = updates.filter((u) => u.id !== selfId).length
    if (others > 0) message.info(`ปรับค่าเที่ยวทอยตู้ ${others} ใบ`)
  }, [message])

  const flushSave = useCallback(async (jobId: string) => {
    const changes = pendingChangesRef.current.get(jobId)
    if (!changes) return true
    pendingChangesRef.current.delete(jobId)
    debounceTimersRef.current.delete(jobId)

    try {
      const res = await fetch(`/api/jobs/${jobId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changes),
      })
      if (!res.ok) {
        const err = await res.json()
        message.error(err.error || 'บันทึกล้มเหลว')
        handleSaveStatus('error')
        return false
      }
      const saved: { towingWageUpdates?: TowingWageUpdate[] } = await res.json()
      // Update fields locally without re-rendering other cells
      setJobs((prev) => {
        const job = prev.find((j) => j.id === jobId)
        if (job) Object.assign(job as unknown as Record<string, unknown>, changes)
        return prev
      })
      // หลัง assign ของ changes — ค่าที่ server คำนวณต้องชนะ
      applyTowingWageUpdates(saved.towingWageUpdates, jobId)
      handleSaveStatus('saved')
      return true
    } catch {
      message.error('บันทึกล้มเหลว')
      handleSaveStatus('error')
      return false
    }
  }, [message, handleSaveStatus, applyTowingWageUpdates])

  const handleCellSave = useCallback((
    jobId: string,
    field: string,
    value: unknown
  ): Promise<boolean> => {
    // Merge into pending changes
    const existing = pendingChangesRef.current.get(jobId) || {}
    existing[field] = value
    pendingChangesRef.current.set(jobId, existing)

    // Update local state immediately
    setJobs((prev) => {
      const job = prev.find((j) => j.id === jobId)
      if (job) (job as unknown as Record<string, unknown>)[field] = value
      return prev
    })

    handleSaveStatus('saving')

    // Clear existing timer and set new one
    const existingTimer = debounceTimersRef.current.get(jobId)
    if (existingTimer) clearTimeout(existingTimer)

    return new Promise((resolve) => {
      const timer = setTimeout(async () => {
        const result = await flushSave(jobId)
        resolve(result)
      }, 1000)
      debounceTimersRef.current.set(jobId, timer)
    })
  }, [flushSave, handleSaveStatus])

  const handleDeleteJob = async (row: RowData) => {
    if (isBanner(row)) return
    try {
      const res = await fetch(`/api/jobs/${row.id}`, { method: 'DELETE' })
      if (res.ok) {
        const data: { towingWageUpdates?: TowingWageUpdate[] } = await res.json()
        setJobs((prev) => prev.filter((j) => j.id !== row.id))
        message.success('ลบงานสำเร็จ')
        applyTowingWageUpdates(data.towingWageUpdates)
      } else {
        const err = await res.json()
        message.error(err.error || 'ลบล้มเหลว')
      }
    } catch {
      message.error('ลบล้มเหลว')
    }
  }

  // เปลี่ยนเดือน — sync ลง query param เพื่อให้ refresh/แชร์ลิงก์ได้
  const handleMonthChange = (val: dayjs.Dayjs | null) => {
    if (!val) return
    const params = new URLSearchParams(searchParams.toString())
    params.set('month', val.format('YYYY-MM'))
    router.push(`/jobs/${driverId}?${params.toString()}`)
  }

  // กลับไปหน้ารายการ พร้อมคืน tab กลุ่ม + เดือนเดิมที่คลิกเข้ามา
  const handleBack = () => {
    const params = new URLSearchParams()
    params.set('month', month)
    const group = searchParams.get('group')
    if (group) params.set('group', group)
    router.push(`/jobs?${params.toString()}`)
  }

  const handleToggleClear = async (jobId: string) => {
    try {
      const res = await fetch(`/api/jobs/${jobId}/clear`, { method: 'PATCH' })
      if (res.ok) {
        const updated = await res.json()
        setJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, clearStatus: updated.clearStatus } : j)))
        applyTowingWageUpdates(updated.towingWageUpdates, jobId)
      } else {
        const err = await res.json()
        message.error(err.error || 'เกิดข้อผิดพลาด')
      }
    } catch {
      message.error('เกิดข้อผิดพลาด')
    }
  }

  // แบก — ติ๊กได้จากหน้า list โดยไม่ต้องเปิด modal (optimistic + rollback ถ้า save ไม่ผ่าน)
  const handleToggleCarry = async (jobId: string, next: boolean) => {
    setJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, isCarry: next } : j)))
    try {
      const res = await fetch(`/api/jobs/${jobId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isCarry: next }),
      })
      if (!res.ok) throw new Error()
    } catch {
      setJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, isCarry: !next } : j)))
      message.error('บันทึกไม่สำเร็จ')
    }
  }

  // Computed fields
  const computeDriverOverall = (row: RowData) => {
    if (isBanner(row)) return null
    const hasAny = row.advance || row.toll || row.pickupFee || row.returnFee || row.liftFee || row.storageFee || row.tire || row.other || row.fuelCashAmount
    if (!hasAny) return null
    return (
      Number(row.advance || 0) +
      Number(row.toll || 0) +
      Number(row.pickupFee || 0) +
      Number(row.returnFee || 0) +
      Number(row.liftFee || 0) +
      Number(row.storageFee || 0) +
      Number(row.tire || 0) +
      Number(row.other || 0) +
      Number(row.fuelCashAmount || 0)
    )
  }

  const computeCompletedTransferSum = (row: RowData) => {
    if (!('transfers' in row) || !row.transfers) return 0
    return row.transfers.filter((t) => t.isCompleted).reduce((s, t) => s + Number(t.amount), 0)
  }

  // Amounts of completed transfers, ordered (server returns transfers by createdAt asc).
  // Advance jobs settle nothing, so they contribute no transfer columns.
  const completedTransferAmounts = (row: RowData): number[] => {
    if (isAdvanceType(row) || !('transfers' in row) || !row.transfers) return []
    return row.transfers.filter((t) => t.isCompleted).map((t) => Number(t.amount))
  }

  const computeDifference = (row: RowData) => {
    if (isBanner(row)) return null
    const cancelled = (row as Job).isCancelled
    const overall = computeDriverOverall(row)
    // Cancelled jobs void the driver's closing fees: difference = −(prev + completed transfers).
    if (overall === null && !cancelled) return null
    const prev = Number(row.actualTransferPrev || 0)
    const completed = computeCompletedTransferSum(row)
    return (cancelled ? 0 : (overall ?? 0)) - prev - completed
  }

  const computeTotal = (row: RowData) => {
    const completed = computeCompletedTransferSum(row)
    if (!completed) return null
    return completed
  }

  // งานประเภทพิเศษ (เบิกล่วงหน้า / ไม่มีงาน) ไม่มีข้อมูลการเงิน+น้ำมัน — คอลัมน์เหล่านั้นถูกปิด
  const isAdvanceType = (row: RowData) =>
    !isBanner(row) && (row.jobType === 'advance' || row.jobType === 'noJob')

  // record ไม่มีงาน: แสดงเหตุผล/หมายเหตุแทนเลข JOB และพาดคอลัมน์เหมือน banner
  // ── จับคู่งาน (2 ตู้ 20 ฟุตในเที่ยวเดียว) ──
  const pairInfo = (row: RowData) => {
    const j = row as Job
    const asPrimary = isBanner(row) ? null : j.pairLinkAsPrimary
    const asSecondary = isBanner(row) ? null : j.pairLinkAsSecondary
    return {
      isPrimary: !!asPrimary,
      isSecondary: !!asSecondary,
      isPaired: !!asPrimary || !!asSecondary,
      otherJobNumber:
        asPrimary?.secondaryJob?.jobNumber ?? asSecondary?.primaryJob?.jobNumber ?? '',
    }
  }

  const canPairRow = (row: RowData) => {
    if (isBanner(row)) return false
    const j = row as Job
    return (
      isPairableJobType(j.jobType) &&
      isPairableSize(j.size) &&
      !j.clearStatus &&
      !j.isCancelled &&
      !pairInfo(row).isPaired
    )
  }

  const handleUnpair = async (row: Job) => {
    setUnpairingId(row.id)
    try {
      const res = await fetch(`/api/jobs/${row.id}/pair-link`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) {
        message.error(data.error || 'ปลดคู่ไม่สำเร็จ')
        return
      }
      message.success('ปลดคู่เรียบร้อย')
      await fetchJobs()
    } catch {
      message.error('เกิดข้อผิดพลาดในการปลดคู่')
    } finally {
      setUnpairingId(null)
    }
  }

  const isNoJobRecord = (row: RowData): row is Job =>
    !isBanner(row) && row.jobType === 'noJob'

  // "ไม่มีงาน (ซ่อมรถ: เปลี่ยนยาง)" / "ไม่มีงาน (ซ่อมรถ)" / "ไม่มีงาน"
  const noJobLabel = (row: Job) => {
    const reason = row.noJobReason ? getNoJobReasonLabel(row.noJobReason) : ''
    const remarks = row.remarks?.trim() || ''
    const detail = reason && remarks ? `${reason}: ${remarks}` : reason || remarks
    return detail ? `ไม่มีงาน (${detail})` : 'ไม่มีงาน'
  }

  // แถวที่พาด 4 คอลัมน์แรกของกลุ่ม "ข้อมูลงาน" (banner + record ไม่มีงาน)
  const isMergedInfoRow = (row: RowData) => isBanner(row) || isNoJobRecord(row)

  // Helper to render editable cell
  const renderCell = (
    row: RowData,
    field: string,
    cellType: 'text' | 'number' | 'select' | 'date',
    options?: { value: string; label: string }[],
    extraProps?: {
      precision?: number
      disabled?: boolean
      dateFormat?: string
    }
  ) => {
    // Banner row: เลขวันใน jobDate, label พาด 4 คอลัมน์ (JOB+ลักษณะงาน+ลูกค้า+SIZE)
    if (isBanner(row)) {
      if (field === 'jobNumber') {
        return <span style={{ fontWeight: 500, whiteSpace: 'nowrap' }}>{row.label}</span>
      }
      if (field === 'jobDate') {
        return <span>{dayjs(row.jobDate).format('DD')}</span>
      }
      return null
    }

    const isLocked = row.clearStatus
    const cellValue = (row as unknown as Record<string, unknown>)[field]

    return (
      <JobTableCell
        value={cellValue}
        cellType={cellType}
        options={options}
        precision={extraProps?.precision}
        dateFormat={extraProps?.dateFormat}
      />
    )
  }

  // Max completed transfers across all rows → one read-only column per transfer (matches Excel export)
  const maxTransfers = dataSource.reduce((max, row) => Math.max(max, completedTransferAmounts(row).length), 0)
  const transferColumns = Array.from({ length: maxTransfers }, (_, i) => ({
    title: `โอนครั้งที่ ${i + 1}`,
    key: `transfer-${i + 1}`,
    width: 110,
    render: (_: unknown, row: RowData) => {
      const amounts = completedTransferAmounts(row)
      const amount = i < amounts.length ? amounts[i] : null
      return (
        <JobTableCell
          value={amount}
          cellType="computed"
          format={(v) => formatMoney(v as number | null)}
        />
      )
    },
  }))

  const columns = [
    {
      title: 'วันที่',
      dataIndex: 'jobDate',
      key: 'jobDate',
      width: 60,
      fixed: 'left' as const,
      render: (_: unknown, row: RowData) =>
        renderCell(row, 'jobDate', 'date', undefined, { dateFormat: 'DD' }),
    },
    {
      title: 'ข้อมูลงาน',
      children: [
        {
          title: 'JOB/เลขที่',
          dataIndex: 'jobNumber',
          key: 'jobNumber',
          width: 155,
          // banner + record ไม่มีงาน: label พาด 4 คอลัมน์ (JOB+ลักษณะงาน+ลูกค้า+SIZE)
          onCell: (row: RowData) => (isMergedInfoRow(row) ? { colSpan: 4 } : {}),
          render: (_: unknown, row: RowData) =>
            isNoJobRecord(row) ? (
              <span style={{ fontWeight: 500, whiteSpace: 'nowrap' }}>{noJobLabel(row)}</span>
            ) : (
              renderCell(row, 'jobNumber', 'text', undefined, {
                disabled: isAdvanceType(row),
              })
            ),
        },
        {
          title: 'ลักษณะงาน',
          dataIndex: 'jobType',
          key: 'jobType',
          width: 100,
          onCell: (row: RowData) => (isMergedInfoRow(row) ? { colSpan: 0 } : {}),
          render: (_: unknown, row: RowData) =>
            renderCell(row, 'jobType', 'select', jobTypeOptions),
        },
        {
          title: 'ลูกค้า',
          dataIndex: 'customerId',
          key: 'customerId',
          width: 140,
          onCell: (row: RowData) => (isMergedInfoRow(row) ? { colSpan: 0 } : {}),
          render: (_: unknown, row: RowData) =>
            renderCell(row, 'customerId', 'select', customerOptions, {
            }),
        },
        {
          title: 'SIZE',
          dataIndex: 'size',
          key: 'size',
          // เผื่อ Tag "2x" ของงานที่จับคู่แล้ว
          width: 100,
          onCell: (row: RowData) => (isMergedInfoRow(row) ? { colSpan: 0 } : {}),
          render: (_: unknown, row: RowData) => {
            const p = pairInfo(row)
            const cell = renderCell(row, 'size', 'select', sizeOptions, {
              disabled: isAdvanceType(row),
            })
            const absorbed = !isBanner(row) && (row as Job).isTowingAbsorbed
            if (!p.isPaired && !absorbed) return cell
            // จับคู่แล้ว — size ใน DB ยังเป็น 20DC อยู่ Tag "2x" บอกว่าคิดอัตราคู่
            return (
              <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                {cell}
                {p.isPaired && (
                  <Tooltip
                    title={p.isPrimary ? `จับคู่กับ ${p.otherJobNumber}` : `ยอดรวมอยู่ที่ ${p.otherJobNumber}`}
                  >
                    <Tag
                      color={p.isPrimary ? 'blue' : undefined}
                      style={{ margin: 0, fontSize: 11 }}
                    >
                      2x
                    </Tag>
                  </Tooltip>
                )}
                {absorbed && (
                  <Tooltip title="ค่าเที่ยวรวมอยู่กับงานหลักที่รับตู้จากคาหาง/รับเช้าเดินทาง">
                    <Tag color="orange" style={{ margin: 0, fontSize: 11 }}>
                      รวม
                    </Tag>
                  </Tooltip>
                )}
              </span>
            )
          },
        },
      ],
    },
    {
      title: 'สถานที่',
      children: [
        {
          title: 'สถานที่รับตู้',
          dataIndex: 'pickupLocationId',
          key: 'pickupLocationId',
          width: 140,
          render: (_: unknown, row: RowData) =>
            renderCell(row, 'pickupLocationId', 'select', generalLocationOptions, {
              disabled: isAdvanceType(row),
            }),
        },
        {
          title: 'โรงงาน',
          dataIndex: 'factoryLocationId',
          key: 'factoryLocationId',
          width: 140,
          render: (_: unknown, row: RowData) =>
            renderCell(row, 'factoryLocationId', 'select', factoryLocationOptions, {
              disabled: isAdvanceType(row),
            }),
        },
        {
          title: 'สถานที่คืนตู้',
          dataIndex: 'returnLocationId',
          key: 'returnLocationId',
          width: 140,
          render: (_: unknown, row: RowData) =>
            renderCell(row, 'returnLocationId', 'select', generalLocationOptions, {
              disabled: isAdvanceType(row),
            }),
        },
      ],
    },
    ...(isAdmin
      ? [{
          title: 'การเงินหลัก',
          children: [
            {
              title: 'ค่าขนส่ง',
              dataIndex: 'income',
              key: 'income',
              width: 110,
              render: (_: unknown, row: RowData) =>
                renderCell(row, 'income', 'number', undefined, {
                  disabled: isAdvanceType(row) || pairInfo(row).isSecondary,
                }),
            },
            {
              title: 'ค่าเที่ยวคนขับ',
              dataIndex: 'driverWage',
              key: 'driverWage',
              width: 120,
              render: (_: unknown, row: RowData) =>
                renderCell(row, 'driverWage', 'number', undefined, {
                  // ทอยตู้คำนวณอัตโนมัติจากงานในวัน — แก้มือไม่ได้
                  disabled: isAdvanceType(row) || pairInfo(row).isSecondary || (!isBanner(row) && row.jobType === 'towing'),
                }),
            },
          ],
        }]
      : []),
    {
      title: 'ค่าใช้จ่ายคนขับ',
      children: [
        { title: 'เบิกล่วงหน้า', dataIndex: 'advance', key: 'advance', width: 110, render: (_: unknown, row: RowData) => renderCell(row, 'advance', 'number') },
        { title: 'ค่าทางด่วน', dataIndex: 'toll', key: 'toll', width: 100, render: (_: unknown, row: RowData) => renderCell(row, 'toll', 'number', undefined, { disabled: isAdvanceType(row) }) },
        { title: 'ค่ารับตู้', dataIndex: 'pickupFee', key: 'pickupFee', width: 100, render: (_: unknown, row: RowData) => renderCell(row, 'pickupFee', 'number', undefined, { disabled: isAdvanceType(row) }) },
        { title: 'ค่าคืนตู้', dataIndex: 'returnFee', key: 'returnFee', width: 100, render: (_: unknown, row: RowData) => renderCell(row, 'returnFee', 'number', undefined, { disabled: isAdvanceType(row) }) },
        { title: 'ค่ายกตู้', dataIndex: 'liftFee', key: 'liftFee', width: 100, render: (_: unknown, row: RowData) => renderCell(row, 'liftFee', 'number', undefined, { disabled: isAdvanceType(row) }) },
        { title: 'ค่าฝากตู้', dataIndex: 'storageFee', key: 'storageFee', width: 100, render: (_: unknown, row: RowData) => renderCell(row, 'storageFee', 'number', undefined, { disabled: isAdvanceType(row) }) },
        { title: 'ค่ายาง', dataIndex: 'tire', key: 'tire', width: 90, render: (_: unknown, row: RowData) => renderCell(row, 'tire', 'number', undefined, { disabled: isAdvanceType(row) }) },
        { title: 'อื่นๆ', dataIndex: 'other', key: 'other', width: 90, render: (_: unknown, row: RowData) => renderCell(row, 'other', 'number', undefined, { disabled: isAdvanceType(row) }) },
      ],
    },
    {
      title: 'สรุป',
      children: [
        {
          title: 'รวมคนรถปิดงาน',
          key: 'driverOverall',
          width: 130,
          render: (_: unknown, row: RowData) => (
            <JobTableCell value={isAdvanceType(row) ? null : computeDriverOverall(row)} cellType="computed" />
          ),
        },
        {
          title: 'ยกยอด',
          dataIndex: 'actualTransferPrev',
          key: 'actualTransferPrev',
          width: 120,
          render: (_: unknown, row: RowData) =>
            renderCell(row, 'actualTransferPrev', 'number', undefined, {
              disabled: isAdvanceType(row),
            }),
        },
        ...transferColumns,
        {
          title: 'รวมยอดโอน',
          key: 'totalTransfer',
          width: 120,
          render: (_: unknown, row: RowData) => (
            <JobTableCell
              value={isAdvanceType(row) ? null : computeTotal(row)}
              cellType="computed"
              format={(v) => formatMoney(v as number | null)}
            />
          ),
        },
        {
          title: 'ส่วนต่าง',
          key: 'difference',
          width: 110,
          render: (_: unknown, row: RowData) => {
            const diff = isAdvanceType(row) ? null : computeDifference(row)
            const rounded = diff == null ? null : Math.round(diff * 100) / 100
            return (
              <JobTableCell
                value={diff}
                cellType="computed"
                valueColor={
                  rounded == null || rounded === 0
                    ? undefined
                    : rounded < 0
                      ? '#cf1322'
                      : '#1677ff'
                }
                format={(v) => formatSignedMoney(v as number | null)}
              />
            )
          },
        },
        {
          title: 'ยกยอดไป',
          key: 'carryOverTo',
          width: 120,
          render: (_: unknown, row: RowData) => {
            const jobNumber = !isBanner(row) && !isAdvanceType(row) ? (row.carryOverToJob?.jobNumber ?? null) : null
            return (
              <JobTableCell
                value={jobNumber}
                cellType="computed"
                format={(v) => (v == null ? '-' : String(v))}
              />
            )
          },
        },
        {
          title: 'หมายเหตุ',
          key: 'remarks',
          width: 180,
          render: (_: unknown, row: RowData) => {
            const remarks = !isBanner(row) ? (row.remarks ?? null) : null
            return (
              <JobTableCell
                value={remarks}
                cellType="computed"
                format={(v) => (v == null || v === '' ? '-' : String(v))}
              />
            )
          },
        },
      ],
    },
    {
      title: 'น้ำมัน/ไมล์',
      children: [
        { title: 'ไมล์รถ', dataIndex: 'mileage', key: 'mileage', width: 90, render: (_: unknown, row: RowData) => renderCell(row, 'mileage', 'number', undefined, { precision: 0, disabled: isAdvanceType(row) }) },
        { title: 'น้ำมัน OFF (ลิตร)', dataIndex: 'fuelOfficeLiters', key: 'fuelOfficeLiters', width: 120, render: (_: unknown, row: RowData) => renderCell(row, 'fuelOfficeLiters', 'number', undefined, { precision: 2, disabled: isAdvanceType(row) }) },
        { title: 'น้ำมันสด (ลิตร)', dataIndex: 'fuelCashLiters', key: 'fuelCashLiters', width: 120, render: (_: unknown, row: RowData) => renderCell(row, 'fuelCashLiters', 'number', undefined, { precision: 2, disabled: isAdvanceType(row) }) },
        { title: 'น้ำมันสด (฿)', dataIndex: 'fuelCashAmount', key: 'fuelCashAmount', width: 110, render: (_: unknown, row: RowData) => renderCell(row, 'fuelCashAmount', 'number', undefined, { precision: 2, disabled: isAdvanceType(row) }) },
        { title: 'น้ำมันเครดิต (ลิตร)', dataIndex: 'fuelCreditLiters', key: 'fuelCreditLiters', width: 130, render: (_: unknown, row: RowData) => renderCell(row, 'fuelCreditLiters', 'number', undefined, { precision: 2, disabled: isAdvanceType(row) }) },
        { title: 'น้ำมันเครดิต (฿)', dataIndex: 'fuelCreditAmount', key: 'fuelCreditAmount', width: 120, render: (_: unknown, row: RowData) => renderCell(row, 'fuelCreditAmount', 'number', undefined, { precision: 2, disabled: isAdvanceType(row) }) },
      ],
    },
    {
      title: 'สถานะ',
      fixed: 'right' as const,
      width: (isAdmin ? 124 : 84) + (canPairJobs ? 40 : 0),
      children: [
        {
          title: 'แบก',
          key: 'isCarry',
          width: 44,
          fixed: 'right' as const,
          align: 'center' as const,
          render: (_: unknown, row: RowData) => {
            if (isBanner(row)) return null
            // เบิกล่วงหน้า/ไม่มีงาน/งานที่ยกเลิก ไม่มีการแบก และงานที่เคลียร์แล้วล็อกไม่ให้แก้
            if (row.jobType === 'advance' || row.jobType === 'noJob') return null
            if ((row as Job).isCancelled) return null
            // จับคู่แล้ว = วิ่งครั้งเดียว แบกจึงติ๊กได้ใบเดียว (ใบที่ถือยอด)
            if (pairInfo(row).isSecondary) return null
            return (
              <Checkbox
                data-testid={`job-carry-checkbox-${row.id}`}
                checked={!!(row as Job).isCarry}
                disabled={row.clearStatus}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => handleToggleCarry(row.id, e.target.checked)}
              />
            )
          },
        },
        ...(canPairJobs
          ? [{
              title: '',
              key: 'pairLink',
              width: 40,
              fixed: 'right' as const,
              align: 'center' as const,
              render: (_: unknown, row: RowData) => {
                if (isBanner(row)) return null
                if (row.jobType === 'advance' || row.jobType === 'noJob') return null
                const p = pairInfo(row)

                if (p.isPaired) {
                  const busy = unpairingId === row.id
                  return (
                    <Button
                      data-testid={`job-unpair-btn-${row.id}`}
                      type="link"
                      size="small"
                      icon={busy ? <LoadingOutlined /> : <DisconnectOutlined style={{ color: '#fa8c16' }} />}
                      disabled={busy || row.clearStatus}
                      title={`ปลดคู่กับ ${p.otherJobNumber}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        modal.confirm({
                          title: `ปลดคู่ ${(row as Job).jobNumber} + ${p.otherJobNumber}?`,
                          content: p.isPrimary
                            ? `ยอดของ ${p.otherJobNumber} จะยังเป็นค่าว่าง — ต้องกรอกหรือกด "ดึงข้อมูล" เอง และยอดของใบนี้จะยังเป็นอัตราคู่`
                            : `ยอดของใบนี้จะยังเป็นค่าว่าง — ต้องกรอกหรือกด "ดึงข้อมูล" เอง และยอดของ ${p.otherJobNumber} จะยังเป็นอัตราคู่`,
                          okText: 'ปลดคู่',
                          cancelText: 'ยกเลิก',
                          onOk: () => handleUnpair(row as Job),
                        })
                      }}
                    />
                  )
                }

                if (!canPairRow(row)) return null
                return (
                  <Button
                    data-testid={`job-pair-btn-${row.id}`}
                    type="link"
                    size="small"
                    icon={<LinkOutlined />}
                    title="จับคู่งาน"
                    onClick={(e) => {
                      e.stopPropagation()
                      setPairModalJob(row as Job)
                    }}
                  />
                )
              },
            }]
          : []),
        {
          title: '',
          key: 'clearStatus',
          width: 40,
          fixed: 'right' as const,
          align: 'center' as const,
          render: (_: unknown, row: RowData) => {
            if (isBanner(row)) return null
            if (row.jobType === 'advance' || row.jobType === 'noJob') return null
            if (row.clearStatus) return null
            const isClearing = clearingId === row.id
            // เคลียร์ได้เมื่อส่วนต่างเป็น 0 เท่านั้น (ยกยอดไปงานอื่นแล้วถือว่าปิดยอดได้)
            const diff = computeDifference(row)
            const hasCarryOver = !!(row as Job).carryOverToJobId
            const cancelled = !!(row as Job).isCancelled
            const diffBlocked =
              !hasCarryOver && !cancelled && diff !== null && Math.round(diff) !== 0
            return (
              <Button
                type="link"
                size="small"
                icon={isClearing ? <LoadingOutlined /> : <CheckCircleOutlined />}
                disabled={isClearing || diffBlocked}
                title={diffBlocked ? 'ส่วนต่างต้องเป็น 0 จึงจะเคลียร์ได้' : undefined}
                onClick={async (e) => {
                  e.stopPropagation()
                  setClearingId(row.id)
                  await handleToggleClear(row.id)
                  setClearingId(null)
                }}
              />
            )
          },
        },
        ...(isAdmin
          ? [
              {
                title: '',
                key: 'actions',
                width: 40,
                fixed: 'right' as const,
                render: (_: unknown, row: RowData) => {
                  if (isBanner(row)) return null
                  if (row.clearStatus) {
                    const isUnlocking = clearingId === row.id
                    return (
                      <Button
                        type="link"
                        size="small"
                        icon={isUnlocking ? <LoadingOutlined /> : <UnlockOutlined />}
                        disabled={isUnlocking}
                        onClick={async (e) => {
                          e.stopPropagation()
                          setClearingId(row.id)
                          await handleToggleClear(row.id)
                          setClearingId(null)
                        }}
                        title="ปลดล็อค"
                      />
                    )
                  }
                  return (
                    <Button
                      type="link"
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={(e) => {
                        e.stopPropagation()
                        modal.confirm({
                          title: 'ยืนยันการลบ',
                          content: 'ต้องการลบงานนี้?',
                          okText: 'ลบ',
                          okType: 'danger',
                          cancelText: 'ยกเลิก',
                          onOk: () => handleDeleteJob(row),
                        })
                      }}
                    />
                  )
                },
              },
            ]
          : []),
      ],
    },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
      {/* Header */}
      <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Button data-testid="back-to-jobs-btn" icon={<ArrowLeftOutlined />} onClick={handleBack}>
            กลับ
          </Button>
          <h2 style={{ margin: 0 }}>
            {driverName}{vehicleNumber ? ` (${vehicleNumber})` : ''}
          </h2>
          <DatePicker
            id="job-month-picker"
            picker="month"
            value={dayjs(month + '-01')}
            onChange={handleMonthChange}
            format="MMMM YYYY"
            allowClear={false}
            style={{ width: 180 }}
          />
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {saveStatus === 'saving' && (
            <span style={{ color: '#1890ff', fontSize: 13 }}>
              <LoadingOutlined style={{ marginRight: 4 }} />
              กำลังบันทึก...
            </span>
          )}
          {saveStatus === 'saved' && (
            <span style={{ color: '#52c41a', fontSize: 13 }}>
              <CheckOutlined style={{ marginRight: 4 }} />
              บันทึกแล้ว
            </span>
          )}
          {saveStatus === 'error' && (
            <span style={{ color: '#ff4d4f', fontSize: 13 }}>
              บันทึกล้มเหลว
            </span>
          )}
          {/* ปุ่มไอคอนอย่างเดียว — header เต็มแล้ว ถ้ายาวขึ้นจะตกบรรทัดและบีบปุ่มอื่น */}
          {canViewFuelSegments && (
            <Tooltip title="ช่วงน้ำมัน">
              <Button
                aria-label="ช่วงน้ำมัน"
                data-testid="fuel-segments-btn"
                icon={<DashboardOutlined />}
                onClick={() => router.push(`/jobs/${driverId}/fuel?month=${month}`)}
              />
            </Tooltip>
          )}
          <Button data-testid="manage-leave-btn" icon={<CalendarOutlined />} onClick={() => setLeaveModalOpen(true)}>
            จัดการวันลา
          </Button>
          <Button icon={<DownloadOutlined />} loading={exporting} onClick={handleExport}>
            Export Excel
          </Button>
          <Button
              data-testid="toggle-modal-edit-btn"
              // โหมดปกติ = ปุ่ม outline สีน้ำเงิน (ชวนกด), โหมดแก้ไข = ปุ่มทึบสีเขียว (ยืนยันจบงาน)
              type={modalEditMode ? 'primary' : 'default'}
              icon={modalEditMode ? <CheckOutlined /> : <FormOutlined />}
              style={{
                width: 190,
                ...(modalEditMode
                  ? { backgroundColor: '#52c41a', borderColor: '#52c41a' }
                  : { color: '#1677ff', borderColor: '#1677ff' }),
              }}
              onClick={() => {
                if (modalEditMode) {
                  fetchJobs()
                }
                setModalEditMode(!modalEditMode)
              }}
            >
              {modalEditMode ? 'เสร็จสิ้น' : 'เปิดการแก้ไขแบบรายการ'}
            </Button>
        </div>
      </div>

      {/* Table */}
      <div style={{ flex: 1, overflow: 'hidden', minHeight: 0 }}>
      <Table
        columns={columns}
        dataSource={dataSource}
        rowKey={(row) => getRowKey(row as RowData)}
        loading={loading}
        scroll={{ x: 4000, y: `calc(100vh - ${modalEditMode ? 297 : 233}px)` }}
        size="small"
        pagination={false}
        bordered
        rowClassName={(row) => {
          const r = row as RowData
          if (!isBanner(r) && r.id === highlightedId) return 'highlight-row'
          if (isBanner(r)) return `banner-row banner-${r._banner}`
          if (r.jobType === 'noJob') return 'no-job-row'
          if (r.jobType === 'advance') return 'advance-row'
          if (r.clearStatus) return 'locked-row'
          if ((r as Job).isCancelled) return 'cancelled-row'
          if (pairInfo(r).isPaired) return 'paired-row'
          if (modalEditMode) return 'clickable-row'
          return ''
        }}
        onRow={(row) => {
          if (!modalEditMode) return {}
          const r = row as RowData
          if (isBanner(r)) return {}
          return {
            onClick: async () => {
              const row = r as Job
              setFormModalJob(row)
              setFormModalMode('edit')
              setFormModalOpen(true)
              setFormModalJobLoading(true)
              try {
                const res = await fetch(`/api/jobs/${row.id}`)
                if (res.ok) {
                  const fresh: Job = await res.json()
                  setFormModalJob(fresh)
                }
              } catch { /* ใช้ row data เดิมถ้า fetch ไม่ได้ */ } finally {
                setFormModalJobLoading(false)
              }
            },
            style: { cursor: 'pointer' },
          }
        }}
      />
      </div>

      {/* Add Row Button — flexShrink 0: header ตกบรรทัดแล้วปุ่มต้องไม่ถูกบีบจนสูง 0 */}
      {modalEditMode && (
        <div style={{ marginTop: 12, flexShrink: 0 }}>
          <Button
            data-testid="add-job-btn"
            icon={<PlusOutlined />}
            type="primary"
            block
            onClick={() => {
              setFormModalJob(null)
              setFormModalMode('create')
              setFormModalOpen(true)
            }}
          >
            เพิ่มงานใหม่
          </Button>
        </div>
      )}

      {/* Leave Manager Modal */}
      <LeaveManagerModal
        open={leaveModalOpen}
        driverId={driverId}
        driverName={driverName}
        month={month}
        jobDates={jobs.map((j) => dayjs(j.jobDate).format('YYYY-MM-DD'))}
        onClose={() => setLeaveModalOpen(false)}
        onChange={fetchLeavesAndHolidays}
      />

      {/* Job Form Modal */}
      <JobFormModal
        open={formModalOpen}
        mode={formModalMode}
        job={formModalJob}
        driverId={driverId}
        month={month}
        isAdmin={isAdmin}
        customers={customers}
        factoryLocations={factoryLocations}
        generalLocations={generalLocations}
        onClose={() => { setFormModalOpen(false); fetchJobs() }}
        onCreated={(newJob) => {
          setJobs((prev) => {
            prev.push(newJob)
            return prev
          })
        }}
        onFieldSave={handleCellSave}
        onRefreshReferenceData={fetchReferenceData}
      />

      {/* Pair Job Modal */}
      <PairJobModal
        open={!!pairModalJob}
        job={
          pairModalJob
            ? {
                id: pairModalJob.id,
                jobNumber: pairModalJob.jobNumber,
                size: pairModalJob.size,
                income: pairModalJob.income,
                driverWage: pairModalJob.driverWage,
              }
            : null
        }
        isAdmin={isAdmin}
        onClose={() => setPairModalJob(null)}
        onSuccess={fetchJobs}
      />

      <style jsx global>{`
        @keyframes highlight-fade {
          0%, 55% { background-color: #ffe58f; }
          100% { background-color: #fffbe6; }
        }
        .highlight-row td,
        .highlight-row td.ant-table-cell-fix-left,
        .highlight-row td.ant-table-cell-fix-right {
          background-color: #ffe58f !important;
          animation: highlight-fade 3s ease-out forwards;
        }
        .cancelled-row td {
          background-color: #fff1f0 !important;
        }
        .cancelled-row:hover td {
          background-color: #ffccc7 !important;
        }
        .cancelled-row td.ant-table-cell-fix-left,
        .cancelled-row td.ant-table-cell-fix-right {
          background-color: #fff1f0 !important;
        }
        .cancelled-row:hover td.ant-table-cell-fix-left,
        .cancelled-row:hover td.ant-table-cell-fix-right {
          background-color: #ffccc7 !important;
        }
        .locked-row td {
          background-color: #f6ffed !important;
        }
        .locked-row:hover td {
          background-color: #d9f7be !important;
        }
        .locked-row td.ant-table-cell-fix-left,
        .locked-row td.ant-table-cell-fix-right {
          background-color: #f6ffed !important;
        }
        .locked-row:hover td.ant-table-cell-fix-left,
        .locked-row:hover td.ant-table-cell-fix-right {
          background-color: #d9f7be !important;
        }
        .paired-row td {
          background-color: #f0f7ff !important;
        }
        .paired-row:hover td {
          background-color: #d6e9ff !important;
        }
        .paired-row td.ant-table-cell-fix-left,
        .paired-row td.ant-table-cell-fix-right {
          background-color: #f0f7ff !important;
        }
        .paired-row:hover td.ant-table-cell-fix-left,
        .paired-row:hover td.ant-table-cell-fix-right {
          background-color: #d6e9ff !important;
        }
        .ant-table-cell {
          padding: 4px 8px !important;
        }
        .advance-row td {
          background-color: #fff7e6 !important;
        }
        .advance-row:hover td {
          background-color: #ffe7ba !important;
        }
        .advance-row td.ant-table-cell-fix-left,
        .advance-row td.ant-table-cell-fix-right {
          background-color: #fff7e6 !important;
        }
        .advance-row:hover td.ant-table-cell-fix-left,
        .advance-row:hover td.ant-table-cell-fix-right {
          background-color: #ffe7ba !important;
        }
        .clickable-row:hover td {
          background-color: #e6f4ff !important;
        }
        /* Banner rows: read-only — ตัวอักษรจาง, cursor not-allowed, แถบสีซ้ายบอกสถานะ */
        .banner-row td {
          color: #8c8c8c !important;
          cursor: not-allowed !important;
        }
        .banner-row:hover td {
          /* ไม่ตอบสนอง hover เพื่อสื่อว่าแก้ไม่ได้ — คงสีพื้นเดิมไว้ */
        }
        /* แถบสีด้านซ้ายของแถว (cell แรก = คอลัมน์วันที่ ซึ่ง fixed-left) */
        .banner-row td.ant-table-cell-fix-left:first-child {
          border-left-width: 3px !important;
          border-left-style: solid !important;
        }
        .banner-leave td {
          background-color: #fff8db !important;
        }
        .banner-leave td.ant-table-cell-fix-left:first-child {
          border-left-color: #fadb14 !important;
        }
        .banner-holiday td,
        .banner-sunday td {
          background-color: #ffe3e0 !important;
        }
        .banner-holiday td.ant-table-cell-fix-left:first-child,
        .banner-sunday td.ant-table-cell-fix-left:first-child {
          border-left-color: #ff7875 !important;
        }
        .banner-noJob td,
        .no-job-row td {
          background-color: #f0f0f0 !important;
        }
        .no-job-row td {
          color: #8c8c8c !important;
        }
        .no-job-row td.ant-table-cell-fix-left:first-child {
          border-left: 3px solid #bfbfbf !important;
        }
        .banner-noJob td.ant-table-cell-fix-left:first-child {
          border-left-color: #bfbfbf !important;
        }
      `}</style>
    </div>
  )
}
