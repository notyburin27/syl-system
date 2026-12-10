'use client'

import { useEffect, useState } from 'react'
import { Alert, App, Button, InputNumber, Modal, Space, Table, Typography } from 'antd'
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons'
import {
  checkFuelTableEdits,
  displayRangeLabel,
  effectiveIncome,
  fromStoredMax,
  nextFuelTableRow,
  type FuelTableEditRow,
} from '@/lib/utils/fuelRateExcel'
import { moneyInputProps } from '@/components/jobs/MissingRateModals'

interface FuelSurcharge {
  id: string
  fuelPriceMin: number | string
  fuelPriceMax: number | string
  surcharge: number | string
}

interface FuelRateViewModalProps {
  open: boolean
  onClose: () => void
  rateId: string | null
  rateLabel: string // เช่น "ขาเข้า / 20DC / โรงงาน ABC / บริษัท XYZ"
  baseIncome: number | string
  surcharges: FuelSurcharge[]
  fuelPrice: number | null // ราคาน้ำมันปัจจุบัน
  /** บันทึกตารางใหม่สำเร็จ — ส่งราคาฐาน + ช่วงใหม่กลับไปให้หน้าแม่ */
  onSaved?: (rate: { income: number | string; fuelSurcharges: FuelSurcharge[] }) => void
}

type EditRow = FuelTableEditRow & { key: number }

const fuelInputProps = { min: 0, step: 0.01, precision: 2, style: { width: '100%' } }

export default function FuelRateViewModal({
  open,
  onClose,
  rateId,
  rateLabel,
  baseIncome,
  surcharges,
  fuelPrice,
  onSaved,
}: FuelRateViewModalProps) {
  const { message } = App.useApp()
  const [editing, setEditing] = useState(false)
  const [rows, setRows] = useState<EditRow[]>([])
  const [saving, setSaving] = useState(false)

  const sorted = [...surcharges].sort((a, b) => Number(a.fuelPriceMin) - Number(b.fuelPriceMin))

  useEffect(() => {
    if (!open) setEditing(false)
  }, [open])

  const startEdit = () => {
    setRows(
      sorted.map((s, i) => ({
        key: i,
        min: Number(s.fuelPriceMin),
        max: fromStoredMax(Number(s.fuelPriceMax)),
        price: Number(baseIncome) + Number(s.surcharge),
      }))
    )
    setEditing(true)
  }

  const setCell = (key: number, field: keyof FuelTableEditRow, v: number | null) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, [field]: v } : r)))

  const addRow = () =>
    setRows((prev) => [...prev, { ...nextFuelTableRow(prev), key: Math.max(-1, ...prev.map((r) => r.key)) + 1 }])

  const removeRow = (key: number) => setRows((prev) => prev.filter((r) => r.key !== key))

  const check = checkFuelTableEdits(rows)

  const handleSave = async () => {
    if (!rateId || check.error) return
    setSaving(true)
    try {
      const res = await fetch(`/api/rates/income/${rateId}/fuel-surcharges`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: rows.map(({ min, max, price }) => ({ min, max, price })) }),
      })
      const data = await res.json()
      if (!res.ok) {
        message.error(data.error || 'เกิดข้อผิดพลาดในการบันทึก')
        return
      }
      message.success('บันทึกช่วงราคาน้ำมันแล้ว')
      setEditing(false)
      onSaved?.(data)
    } catch {
      message.error('เกิดข้อผิดพลาดในการบันทึก')
    } finally {
      setSaving(false)
    }
  }

  const currentIncome = effectiveIncome({ income: baseIncome, fuelSurcharges: surcharges }, fuelPrice)

  const isCurrent = (s: FuelSurcharge) =>
    fuelPrice != null && fuelPrice >= Number(s.fuelPriceMin) && fuelPrice < Number(s.fuelPriceMax)

  const viewColumns = [
    {
      title: 'ช่วงราคาน้ำมัน (บาท/ลิตร)',
      key: 'range',
      render: (_: unknown, s: FuelSurcharge) => displayRangeLabel(s.fuelPriceMin, s.fuelPriceMax),
    },
    {
      title: 'ค่าขนส่ง (บาท)',
      key: 'income',
      align: 'right' as const,
      render: (_: unknown, s: FuelSurcharge) =>
        (Number(baseIncome) + Number(s.surcharge)).toLocaleString(),
    },
  ]

  const editColumns = [
    {
      title: 'น้ำมันตั้งแต่',
      key: 'min',
      render: (_: unknown, r: EditRow) => (
        <InputNumber {...fuelInputProps} value={r.min} onChange={(v) => setCell(r.key, 'min', v)} data-testid="fuel-edit-min" />
      ),
    },
    {
      title: 'ถึง',
      key: 'max',
      render: (_: unknown, r: EditRow) => (
        <InputNumber {...fuelInputProps} value={r.max} onChange={(v) => setCell(r.key, 'max', v)} data-testid="fuel-edit-max" />
      ),
    },
    {
      title: 'ค่าขนส่ง (บาท)',
      key: 'price',
      render: (_: unknown, r: EditRow) => (
        <InputNumber {...moneyInputProps} style={{ width: '100%' }} value={r.price} onChange={(v) => setCell(r.key, 'price', v)} data-testid="fuel-edit-price" />
      ),
    },
    {
      title: '',
      key: 'del',
      width: 40,
      render: (_: unknown, r: EditRow) => (
        <Button type="text" danger size="small" icon={<DeleteOutlined />} onClick={() => removeRow(r.key)} title="ลบช่วงนี้" data-testid="fuel-edit-delete" />
      ),
    },
  ]

  const footer = editing ? (
    <Space>
      <Button onClick={() => setEditing(false)} disabled={saving}>ยกเลิก</Button>
      <Button type="primary" onClick={handleSave} loading={saving} disabled={!!check.error} data-testid="fuel-edit-save">
        บันทึก
      </Button>
    </Space>
  ) : null

  return (
    <Modal title="ช่วงราคาน้ำมัน" open={open} onCancel={onClose} footer={footer} width={editing ? 560 : 480} destroyOnHidden>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <Typography.Text type="secondary">{rateLabel}</Typography.Text>
        {!editing && rateId && (
          <Button size="small" icon={<EditOutlined />} onClick={startEdit} data-testid="fuel-edit-btn">
            แก้ไข
          </Button>
        )}
      </div>

      {editing ? (
        <>
          <Table<EditRow> columns={editColumns} dataSource={rows} rowKey="key" size="small" pagination={false} />
          <Button type="dashed" block icon={<PlusOutlined />} onClick={addRow} style={{ marginTop: 8 }} data-testid="fuel-edit-add">
            เพิ่มช่วง
          </Button>
          {check.error ? (
            <Alert type="error" showIcon message={check.error} style={{ marginTop: 12 }} />
          ) : check.gaps.length > 0 ? (
            <Alert
              type="warning"
              showIcon
              style={{ marginTop: 12 }}
              message={`ยังไม่มีราคาช่วง ${check.gaps.join(', ')} — งานที่น้ำมันอยู่ในช่วงนี้จะไม่ถูกเติมค่าขนส่ง`}
            />
          ) : null}
          <Typography.Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
            * ค่าขนส่งของงานที่กรอกไปแล้วไม่เปลี่ยน — งานที่ยังว่างให้กด &quot;ดึงข้อมูล&quot;
          </Typography.Text>
        </>
      ) : (
        <>
          <Table
            columns={viewColumns}
            dataSource={sorted}
            rowKey="id"
            size="small"
            pagination={false}
            rowClassName={(s) => (isCurrent(s) ? 'ant-table-row-selected' : '')}
          />
          <Typography.Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
            {fuelPrice == null
              ? 'ยังไม่มีบันทึกราคาน้ำมัน — ใช้ราคาฐาน'
              : currentIncome == null
                ? `⛽ ราคาน้ำมันปัจจุบัน ${fuelPrice.toFixed(2)} บาท/ลิตร ไม่อยู่ในช่วงใด — กด "แก้ไข" เพื่อเพิ่มช่วง`
                : `⛽ ราคาน้ำมันปัจจุบัน ${fuelPrice.toFixed(2)} บาท/ลิตร → ค่าขนส่ง ${currentIncome.toLocaleString()} บาท (แถวที่ไฮไลต์)`}
          </Typography.Text>
        </>
      )}
    </Modal>
  )
}
