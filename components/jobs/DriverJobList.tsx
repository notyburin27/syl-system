'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { Card, Row, Col, DatePicker, Spin, Empty, Tabs, Divider, Button, App } from 'antd'
import { TruckOutlined, SearchOutlined, DownloadOutlined, FileSearchOutlined, FileExcelOutlined } from '@ant-design/icons'
import { useRouter, useSearchParams } from 'next/navigation'
import type { DriverJobSummary } from '@/types/job'
import dayjs from 'dayjs'
import JobSearchModal from './JobSearchModal'
import DriverSearchModal from './DriverSearchModal'
import { formatMoney } from '@/lib/utils/money'

const OTHER_GROUP_KEY = '__other__'

const fmt = (value: number) => formatMoney(value)

function JobTypeRow({
  label,
  count,
  amount,
  testIdCount,
  amountColor,
}: {
  label: string
  count?: number
  amount: number
  testIdCount?: string
  amountColor?: string
}) {
  const inactive = count !== undefined ? count === 0 : amount === 0
  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '5px 0',
      opacity: inactive ? 0.3 : 1,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ fontSize: 14, color: '#666', minWidth: 90 }}>{label}</span>
        {count !== undefined && (
          <span style={{ fontSize: 14, fontWeight: 700, color: '#222' }} data-testid={testIdCount}>
            {count}
          </span>
        )}
      </div>
      <span style={{ fontSize: 14, color: amountColor ?? '#444', fontWeight: inactive ? 400 : 500 }}>
        {fmt(amount)} ฿
      </span>
    </div>
  )
}

function DriverCard({ s, onCardClick, isAdmin }: { s: DriverJobSummary; onCardClick: (id: string) => void; isAdmin: boolean }) {
  return (
    <Card
      hoverable
      data-testid={`driver-card-${s.driverId}`}
      onClick={() => onCardClick(s.driverId)}
      styles={{ body: { padding: '16px 20px' } }}
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <TruckOutlined style={{ fontSize: 20, color: '#1890ff' }} />
        <span
          data-testid={`driver-card-name-${s.driverId}`}
          style={{ fontSize: 16, fontWeight: 600 }}
        >
          {s.driverName}{s.vehicleNumber ? ` (${s.vehicleNumber})` : ''}
        </span>
      </div>

      {/* Job type rows */}
      <JobTypeRow
        label="งาน"
        count={s.mainJobCount}
        amount={s.mainTransfer}
        testIdCount={`driver-card-main-count-${s.driverId}`}
      />
      <JobTypeRow
        label="ทอยตู้"
        count={s.towingJobCount}
        amount={s.towingTransfer}
      />
      <JobTypeRow
        label="เบิกล่วงหน้า"
        count={s.advanceJobCount}
        amount={s.advanceAmount}
      />
      <Divider style={{ margin: '8px 0' }} />

      {/* Total */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 14, color: '#888' }}>รวมโอนทั้งหมด</span>
        <span
          data-testid={`driver-card-total-transfer-${s.driverId}`}
          style={{ fontSize: 14, fontWeight: 700, color: '#389e0d' }}
        >
          {fmt(s.totalTransfer)} ฿
        </span>
      </div>

      {isAdmin && (
        <>
          <Divider style={{ margin: '8px 0' }} />
          <JobTypeRow
            label="ค่าเที่ยวคนขับ"
            amount={s.driverWageAmount}
            amountColor="#d46b08"
          />
        </>
      )}
    </Card>
  )
}

export default function DriverJobList({ isAdmin }: { isAdmin: boolean }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  // คืน state จาก query param (ใช้ตอนกด "กลับ" จากหน้ารายละเอียดคนขับ)
  const initialMonth = searchParams.get('month')
  const initialGroup = searchParams.get('group')
  const [summaries, setSummaries] = useState<DriverJobSummary[]>([])
  const [loading, setLoading] = useState(false)
  const [month, setMonth] = useState(
    initialMonth && dayjs(initialMonth + '-01').isValid() ? dayjs(initialMonth + '-01') : dayjs()
  )
  const [driverSearchOpen, setDriverSearchOpen] = useState(false)
  const [activeGroup, setActiveGroup] = useState<string>(initialGroup || OTHER_GROUP_KEY)
  const [prefilling, setPrefilling] = useState(false)
  const [jobSearchOpen, setJobSearchOpen] = useState(false)
  const [exportingAll, setExportingAll] = useState(false)
  const { message } = App.useApp()

  // Ctrl/Cmd+K เปิดค้นหา JOB (ข้ามเมื่อโฟกัสอยู่ในช่องกรอกอื่น)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setJobSearchOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const fetchSummary = useCallback(async (m: dayjs.Dayjs) => {
    setLoading(true)
    try {
      const monthStr = m.format('YYYY-MM')
      const res = await fetch(`/api/jobs/summary?month=${monthStr}`)
      if (res.ok) {
        const data = await res.json()
        setSummaries(data)
      }
    } catch {
      console.error('Error fetching summary')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchSummary(month)
  }, [month, fetchSummary])

  const groups = useMemo(() => {
    const groupSet = new Set<string>()
    summaries.forEach((s) => {
      if (s.groupName) groupSet.add(s.groupName)
    })
    const all = Array.from(groupSet).sort()
    return isAdmin ? all : all.filter((g) => g !== 'POP')
  }, [summaries, isAdmin])

  useEffect(() => {
    // ถ้ามี group จาก query param แล้ว ไม่ต้อง default ไป tab แรก
    if (initialGroup) return
    if (groups.length > 0 && activeGroup === OTHER_GROUP_KEY) {
      setActiveGroup(groups[0])
    }
  }, [groups]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isAdmin && activeGroup === 'POP') {
      setActiveGroup(groups[0] ?? OTHER_GROUP_KEY)
    }
  }, [isAdmin, activeGroup, groups])

  const tabItems = useMemo(() => {
    const items = groups.map((g) => ({ key: g, label: g }))
    items.push({ key: OTHER_GROUP_KEY, label: 'กลุ่มอื่นๆ' })
    return items
  }, [groups])

  const filteredSummaries = useMemo(() => {
    return summaries.filter((s) =>
      activeGroup === OTHER_GROUP_KEY ? !s.groupName : s.groupName === activeGroup
    )
  }, [summaries, activeGroup])

  // เติมค่าขนส่ง/ค่าเที่ยวคนขับจากอัตราในระบบ ให้ทุกงานในเดือนที่เลือก (เฉพาะช่องที่ยังว่าง)
  const handlePrefillRates = async () => {
    setPrefilling(true)
    try {
      const res = await fetch('/api/jobs/prefill-rates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month: month.format('YYYY-MM') }),
      })
      const data = await res.json()
      if (!res.ok) {
        message.error(data.error || 'เกิดข้อผิดพลาดในการดึงข้อมูล')
        return
      }
      if (data.incomeOutOfRange > 0) {
        message.warning(
          `ค่าขนส่ง ${data.incomeOutOfRange} งานยังไม่ได้เติม เพราะราคาน้ำมันไม่อยู่ในช่วงใดของตารางค่าขนส่ง — ดูที่หน้า "งานที่ยังไม่มีค่า"`,
          6
        )
      }
      if (data.towingWageUpdated > 0) {
        message.info(`ปรับค่าเที่ยวทอยตู้ตามงานในวัน ${data.towingWageUpdated} ใบ`)
        if (data.updated === 0) fetchSummary(month)
      }
      if (data.updated === 0) {
        if (data.towingWageUpdated > 0) return
        message.info('ไม่มีงานที่ต้องดึงข้อมูลเพิ่ม')
      } else {
        message.success(
          `ดึงข้อมูลสำเร็จ ${data.updated} งาน (ค่าขนส่ง ${data.incomeFilled}, ค่าเที่ยวคนขับ ${data.driverWageFilled})`
        )
        fetchSummary(month)
      }
    } catch {
      message.error('เกิดข้อผิดพลาดในการดึงข้อมูล')
    } finally {
      setPrefilling(false)
    }
  }

  // Export คนขับทุกคนในกลุ่มที่เปิดอยู่ เป็นไฟล์เดียว หนึ่ง sheet ต่อคน
  const handleExportAll = async () => {
    setExportingAll(true)
    try {
      const monthStr = month.format('YYYY-MM')
      const params = new URLSearchParams({ month: monthStr, group: activeGroup })
      const res = await fetch(`/api/jobs/export-all?${params}`)
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        message.error(data?.error || 'เกิดข้อผิดพลาดในการ export')
        return
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const groupLabel = activeGroup === OTHER_GROUP_KEY ? 'กลุ่มอื่นๆ' : activeGroup
      a.download = `รายการงานวิ่ง - ${groupLabel} - ${monthStr}.xlsx`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      message.error('เกิดข้อผิดพลาดในการ export')
    } finally {
      setExportingAll(false)
    }
  }

  const handleCardClick = (driverId: string) => {
    const params = new URLSearchParams({ month: month.format('YYYY-MM') })
    if (activeGroup !== OTHER_GROUP_KEY) params.set('group', activeGroup)
    router.push(`/jobs/${driverId}?${params.toString()}`)
  }

  // เลือกคนขับจาก modal ค้นหา → สลับไป tab กลุ่มของคนนั้น แล้ว scroll ไปที่การ์ด
  const handleSearchSelect = (driverId: string, groupName: string | null) => {
    setDriverSearchOpen(false)
    setActiveGroup(groupName ?? OTHER_GROUP_KEY)
    // รอ tab เปลี่ยนเสร็จก่อนค่อย scroll — การ์ดยังไม่อยู่ใน DOM ตอนนี้
    setTimeout(() => {
      document
        .querySelector(`[data-testid="driver-card-${driverId}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 100)
  }

  return (
    <div>
      <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 style={{ margin: 0, fontSize: 24 }}>รายการงานขนส่ง</h1>
        <div style={{ display: 'flex', gap: 12 }}>
          {isAdmin && (
            <Button
              data-testid="jobs-prefill-rates-btn"
              icon={<DownloadOutlined />}
              loading={prefilling}
              onClick={handlePrefillRates}
            >
              ดึงข้อมูล
            </Button>
          )}
          <Button
            data-testid="export-all-btn"
            icon={<FileExcelOutlined />}
            loading={exportingAll}
            disabled={filteredSummaries.length === 0}
            onClick={handleExportAll}
          >
            Export ทั้งกลุ่ม
          </Button>
          <Button
            data-testid="job-search-btn"
            icon={<FileSearchOutlined />}
            onClick={() => setJobSearchOpen(true)}
          >
            ค้นหา JOB
          </Button>
          <Button
            data-testid="driver-search-btn"
            icon={<SearchOutlined />}
            onClick={() => setDriverSearchOpen(true)}
          >
            ค้นหาคนขับ
          </Button>
          <div data-testid="month-picker">
            <DatePicker
              picker="month"
              value={month}
              onChange={(val) => val && setMonth(val)}
              format="MMMM YYYY"
              allowClear={false}
              style={{ width: 200 }}
            />
          </div>
        </div>
      </div>

      <Tabs
        activeKey={activeGroup}
        onChange={setActiveGroup}
        items={tabItems}
        style={{ marginBottom: 8 }}
      />

      {loading ? (
        <div style={{ textAlign: 'center', padding: 60 }}>
          <Spin size="large" data-testid="jobs-loading" />
        </div>
      ) : filteredSummaries.length === 0 ? (
        <Empty description={summaries.length === 0 ? 'ไม่มีข้อมูลคนขับ' : 'ไม่พบคนขับในกลุ่มนี้'} />
      ) : (
        <Row gutter={[16, 16]} data-testid="driver-cards-list">
          {filteredSummaries.map((s) => (
            <Col xs={24} sm={12} key={s.driverId}>
              <DriverCard s={s} onCardClick={handleCardClick} isAdmin={isAdmin} />
            </Col>
          ))}
        </Row>
      )}

      <JobSearchModal
        open={jobSearchOpen}
        isAdmin={isAdmin}
        onClose={() => setJobSearchOpen(false)}
      />

      <DriverSearchModal
        open={driverSearchOpen}
        summaries={summaries}
        onClose={() => setDriverSearchOpen(false)}
        onSelect={handleSearchSelect}
      />
    </div>
  )
}
