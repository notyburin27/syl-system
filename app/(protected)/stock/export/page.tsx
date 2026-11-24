'use client'

import { useState, useEffect, useCallback } from 'react'
import { Table, Button, Card, App, Space, Tag, DatePicker, Input, Select } from 'antd'
import { PlusOutlined, DeleteOutlined, CheckCircleOutlined, SearchOutlined } from '@ant-design/icons'
import type { ColumnsType } from 'antd/es/table'
import type { StockOut } from '@/types/stock'
import StockOutFormModal from '@/components/stock/StockOutFormModal'
import dayjs from 'dayjs'

const { RangePicker } = DatePicker

export default function StockExportPage() {
  const { message, modal } = App.useApp()
  const [stockOuts, setStockOuts] = useState<StockOut[]>([])
  const [loading, setLoading] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [filterDateRange, setFilterDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>(null)
  const [search, setSearch] = useState('')
  const [deliveryFilter, setDeliveryFilter] = useState<'delivered' | 'pending' | undefined>()
  const [invoiceFilter, setInvoiceFilter] = useState<'invoiced' | 'none' | undefined>()

  const fetchStockOuts = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (filterDateRange) {
        params.set('dateFrom', filterDateRange[0].startOf('day').toISOString())
        params.set('dateTo', filterDateRange[1].endOf('day').toISOString())
      }
      const res = await fetch(`/api/stock/export?${params.toString()}`)
      if (res.ok) setStockOuts(await res.json())
    } catch {
      message.error('เกิดข้อผิดพลาดในการโหลดข้อมูล')
    } finally {
      setLoading(false)
    }
  }, [filterDateRange, message])

  useEffect(() => {
    fetchStockOuts()
  }, [fetchStockOuts])

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/stock/export/${id}`, { method: 'DELETE' })
      if (res.ok) {
        message.success('ลบรายการสำเร็จ')
        fetchStockOuts()
      } else {
        const error = await res.json()
        message.error(error.error || 'เกิดข้อผิดพลาด')
      }
    } catch {
      message.error('เกิดข้อผิดพลาด')
    }
  }

  const handleDeliver = async (id: string) => {
    try {
      const res = await fetch(`/api/stock/export/${id}/deliver`, { method: 'PATCH' })
      if (res.ok) {
        message.success('ยืนยันรับสินค้าสำเร็จ')
        fetchStockOuts()
      } else {
        const error = await res.json()
        message.error(error.error || 'เกิดข้อผิดพลาด')
      }
    } catch {
      message.error('เกิดข้อผิดพลาด')
    }
  }

  const columns: ColumnsType<StockOut> = [
    {
      title: 'วันที่',
      dataIndex: 'date',
      key: 'date',
      sorter: (a, b) => dayjs(a.date).valueOf() - dayjs(b.date).valueOf(),
      render: (date: string) => dayjs(date).format('DD/MM/YYYY'),
    },
    {
      title: 'สินค้า',
      dataIndex: ['product', 'name'],
      key: 'product',
      sorter: (a, b) => (a.product?.name ?? '').localeCompare((b.product?.name ?? ''), 'th', { numeric: true }),
    },
    {
      title: 'ผู้ซื้อ',
      dataIndex: ['buyer', 'name'],
      key: 'buyer',
      sorter: (a, b) => (a.buyer?.name ?? '').localeCompare((b.buyer?.name ?? ''), 'th', { numeric: true }),
    },
    {
      title: 'จำนวน',
      dataIndex: 'quantity',
      key: 'quantity',
      sorter: (a, b) => a.quantity - b.quantity,
      align: 'right',
    },
    {
      title: 'ราคาขาย/หน่วย',
      dataIndex: 'sellingPrice',
      key: 'sellingPrice',
      sorter: (a, b) => a.sellingPrice - b.sellingPrice,
      render: (price: number) => price.toLocaleString('th-TH', { minimumFractionDigits: 2 }),
      align: 'right',
    },
    {
      title: 'รวม (บาท)',
      key: 'total',
      sorter: (a, b) => a.sellingPrice * a.quantity - b.sellingPrice * b.quantity,
      render: (_, record) => (record.sellingPrice * record.quantity).toLocaleString('th-TH', { minimumFractionDigits: 2 }),
      align: 'right',
    },
    {
      title: 'สถานะจัดส่ง',
      key: 'delivery',
      sorter: (a, b) => Number(a.isDelivered) - Number(b.isDelivered),
      render: (_, record) =>
        record.isDelivered ? (
          <Tag color="green">ได้รับแล้ว</Tag>
        ) : (
          <Tag color="orange">ยังไม่ได้รับ</Tag>
        ),
    },
    {
      title: 'ใบเสร็จ',
      key: 'invoice',
      sorter: (a, b) => Number(!!a.invoiceId) - Number(!!b.invoiceId),
      render: (_, record) =>
        record.invoiceId ? (
          <Tag color="blue">ออกใบเสร็จแล้ว</Tag>
        ) : (
          <Tag>ยังไม่ออก</Tag>
        ),
    },
    {
      title: 'การดำเนินการ',
      key: 'actions',
      render: (_, record) => (
        <Space>
          {!record.isDelivered && (
            <Button
              icon={<CheckCircleOutlined />}
              size="small"
              type="primary"
              ghost
              onClick={() => handleDeliver(record.id)}
            >
              ยืนยันรับสินค้า
            </Button>
          )}
          {!record.invoiceId && (
            <Button
              danger
              icon={<DeleteOutlined />}
              size="small"
              onClick={() =>
                modal.confirm({
                  title: 'ยืนยันการลบ',
                  content: 'คุณแน่ใจหรือไม่ที่จะลบรายการนี้?',
                  okText: 'ยืนยัน',
                  okButtonProps: { danger: true },
                  cancelText: 'ยกเลิก',
                  onOk: () => handleDelete(record.id),
                })
              }
            >
              ลบ
            </Button>
          )}
        </Space>
      ),
    },
  ]

  // ค้นหา/กรองฝั่ง client — ช่วงวันที่ยังกรองที่ API เหมือนเดิม
  const keyword = search.trim().toLowerCase()
  const filteredStockOuts = stockOuts.filter((so) => {
    if (keyword) {
      const haystack = `${so.product?.name ?? ''} ${so.buyer?.name ?? ''} ${so.note ?? ''}`.toLowerCase()
      if (!haystack.includes(keyword)) return false
    }
    if (deliveryFilter && so.isDelivered !== (deliveryFilter === 'delivered')) return false
    if (invoiceFilter && !!so.invoiceId !== (invoiceFilter === 'invoiced')) return false
    return true
  })

  return (
    <div>
      <Card
        title="ขายสินค้า"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalOpen(true)}>
            ขายสินค้า
          </Button>
        }
      >
        <Space style={{ marginBottom: 16 }} wrap>
          <RangePicker
            id="stock-export-date-range"
            format="DD/MM/YYYY"
            placeholder={['วันที่เริ่ม', 'วันที่สิ้นสุด']}
            onChange={(dates) => setFilterDateRange(dates as [dayjs.Dayjs, dayjs.Dayjs] | null)}
          />
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="ค้นหาสินค้า/ผู้ซื้อ/หมายเหตุ"
            style={{ width: 240 }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            id="stock-export-delivery-filter"
            allowClear
            placeholder="สถานะจัดส่ง"
            style={{ width: 160 }}
            value={deliveryFilter}
            onChange={setDeliveryFilter}
            options={[
              { value: 'pending', label: 'ยังไม่ได้รับ' },
              { value: 'delivered', label: 'ได้รับแล้ว' },
            ]}
          />
          <Select
            id="stock-export-invoice-filter"
            allowClear
            placeholder="ใบเสร็จ"
            style={{ width: 160 }}
            value={invoiceFilter}
            onChange={setInvoiceFilter}
            options={[
              { value: 'none', label: 'ยังไม่ออก' },
              { value: 'invoiced', label: 'ออกใบเสร็จแล้ว' },
            ]}
          />
        </Space>
        <Table
          columns={columns}
          dataSource={filteredStockOuts}
          rowKey="id"
          loading={loading}
          size="small"
          pagination={{ defaultPageSize: 100 }}
        />
      </Card>

      <StockOutFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSuccess={fetchStockOuts}
      />
    </div>
  )
}
