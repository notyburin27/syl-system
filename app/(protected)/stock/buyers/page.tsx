'use client'

import { useState, useEffect } from 'react'
import { Table, Button, Card, App, Space, Input } from 'antd'
import { PlusOutlined, EditOutlined, DeleteOutlined, EyeOutlined, SearchOutlined, DownloadOutlined } from '@ant-design/icons'
import type { ColumnsType } from 'antd/es/table'
import type { Buyer } from '@/types/stock'
import BuyerFormModal from '@/components/stock/BuyerFormModal'
import { compareDateNullsLast } from '@/lib/utils/tableSort'
import { filterBuyers } from '@/lib/stock/buyerFilter'
import { useRouter } from 'next/navigation'
import dayjs from 'dayjs'

const renderAmount = (amount: number | undefined) => (
  <span style={{ color: (amount ?? 0) > 0 ? '#cf1322' : '#3f8600', fontWeight: 500 }}>
    {(amount ?? 0).toLocaleString('th-TH', { minimumFractionDigits: 2 })}
  </span>
)

export default function BuyersPage() {
  const { message, modal } = App.useApp()
  const router = useRouter()
  const [buyers, setBuyers] = useState<Buyer[]>([])
  const [loading, setLoading] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingBuyer, setEditingBuyer] = useState<Buyer | null>(null)
  const [search, setSearch] = useState('')

  const fetchBuyers = async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/stock/buyers')
      if (res.ok) {
        setBuyers(await res.json())
      }
    } catch {
      message.error('เกิดข้อผิดพลาดในการโหลดข้อมูล')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchBuyers()
  }, [])

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/stock/buyers/${id}`, { method: 'DELETE' })
      if (res.ok) {
        message.success('ลบลูกค้าสำเร็จ')
        fetchBuyers()
      } else {
        const error = await res.json()
        message.error(error.error || 'เกิดข้อผิดพลาด')
      }
    } catch {
      message.error('เกิดข้อผิดพลาด')
    }
  }

  const columns: ColumnsType<Buyer> = [
    {
      title: 'ชื่อลูกค้า',
      dataIndex: 'name',
      key: 'name',
      sorter: (a, b) => a.name.localeCompare(b.name, 'th', { numeric: true }),
    },
    {
      title: 'ยอดค้างชำระ (บาท)',
      dataIndex: 'outstandingAmount',
      key: 'outstandingAmount',
      sorter: (a, b) => (a.outstandingAmount ?? 0) - (b.outstandingAmount ?? 0),
      render: renderAmount,
      align: 'right',
    },
    {
      title: 'ค้างตามใบเสร็จ (บาท)',
      dataIndex: 'invoicedOutstandingAmount',
      key: 'invoicedOutstandingAmount',
      sorter: (a, b) => (a.invoicedOutstandingAmount ?? 0) - (b.invoicedOutstandingAmount ?? 0),
      render: renderAmount,
      align: 'right',
    },
    {
      title: 'วันครบกำหนดชำระ',
      dataIndex: 'nextDueDate',
      key: 'nextDueDate',
      render: (date: string | null) => (date ? dayjs(date).format('DD/MM/YYYY') : '-'),
      sorter: (a, b, sortOrder) => compareDateNullsLast(a.nextDueDate, b.nextDueDate, sortOrder),
    },
    {
      title: 'การดำเนินการ',
      key: 'actions',
      render: (_, record) => (
        <Space>
          <Button
            icon={<EyeOutlined />}
            size="small"
            type="primary"
            onClick={() => router.push(`/stock/buyers/${record.id}`)}
          >
            ดูรายละเอียด
          </Button>
          <Button
            icon={<EditOutlined />}
            size="small"
            onClick={() => {
              setEditingBuyer(record)
              setModalOpen(true)
            }}
          >
            แก้ไข
          </Button>
          <Button
            danger
            icon={<DeleteOutlined />}
            size="small"
            onClick={() =>
              modal.confirm({
                title: 'ยืนยันการลบ',
                content: `คุณแน่ใจหรือไม่ที่จะลบลูกค้า "${record.name}"?`,
                okText: 'ยืนยัน',
                okButtonProps: { danger: true },
                cancelText: 'ยกเลิก',
                onOk: () => handleDelete(record.id),
              })
            }
          >
            ลบ
          </Button>
        </Space>
      ),
    },
  ]

  const filteredBuyers = filterBuyers(buyers, search)

  const handleExport = () => {
    // สร้างไฟล์ฝั่ง server — ไม่ต้องโหลด exceljs มาที่เครื่องผู้ใช้; ส่งคำค้นหาไปให้ได้ไฟล์ตรงกับที่เห็นในตาราง
    const params = new URLSearchParams()
    if (search.trim()) params.set('search', search.trim())
    const qs = params.toString()
    window.location.href = `/api/stock/buyers/export${qs ? `?${qs}` : ''}`
  }

  return (
    <div>
      <Card
        title="รายการลูกค้า"
        extra={
          <Space>
            <Input
              allowClear
              prefix={<SearchOutlined />}
              placeholder="ค้นหาชื่อ/เบอร์โทร"
              style={{ width: 220 }}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Button
              icon={<DownloadOutlined />}
              onClick={handleExport}
              data-testid="buyers-export-excel"
            >
              ดาวน์โหลด Excel
            </Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => {
                setEditingBuyer(null)
                setModalOpen(true)
              }}
            >
              เพิ่มลูกค้า
            </Button>
          </Space>
        }
      >
        <Table
          columns={columns}
          dataSource={filteredBuyers}
          rowKey="id"
          loading={loading}
          size="small"
          pagination={{ defaultPageSize: 100 }}
        />
      </Card>

      <BuyerFormModal
        open={modalOpen}
        buyer={editingBuyer}
        onClose={() => {
          setModalOpen(false)
          setEditingBuyer(null)
        }}
        onSuccess={fetchBuyers}
      />
    </div>
  )
}
