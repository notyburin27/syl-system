'use client'

import { useState, useEffect, useCallback } from 'react'
import { Table, Button, Card, App, Space, Tag, Tabs, Statistic, Row, Col, Modal, Form, DatePicker } from 'antd'
import { ArrowLeftOutlined, FileTextOutlined, DollarOutlined, DeleteOutlined, PrinterOutlined } from '@ant-design/icons'
import type { ColumnsType } from 'antd/es/table'
import type { StockOut, Invoice } from '@/types/stock'
import { useRouter, useParams } from 'next/navigation'
import dayjs from 'dayjs'
import { nextMonthDueDate } from '@/lib/utils/dueDate'
import { compareDateNullsLast } from '@/lib/utils/tableSort'

interface BuyerDetail {
  id: string
  name: string
  phone: string | null
  defaultDueDay: number | null
  totalPurchased: number
  outstandingAmount: number
  paidAmount: number
}

export default function BuyerDetailPage() {
  const { message, modal } = App.useApp()
  const router = useRouter()
  const params = useParams()
  const buyerId = params.id as string

  const [buyer, setBuyer] = useState<BuyerDetail | null>(null)
  const [uninvoicedOuts, setUninvoicedOuts] = useState<StockOut[]>([])
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [invoiceLoading, setInvoiceLoading] = useState(false)
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false)
  const [creatingInvoice, setCreatingInvoice] = useState(false)
  const [invoiceForm] = Form.useForm<{ dueDate: dayjs.Dayjs }>()
  const [payingInvoice, setPayingInvoice] = useState<Invoice | null>(null)
  const [paying, setPaying] = useState(false)
  const [payForm] = Form.useForm<{ paidAt: dayjs.Dayjs }>()

  const fetchBuyer = useCallback(async () => {
    try {
      const res = await fetch(`/api/stock/buyers/${buyerId}`)
      if (res.ok) setBuyer(await res.json())
    } catch { /* ignore */ }
  }, [buyerId])

  const fetchUninvoiced = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/stock/buyers/${buyerId}/stock-outs`)
      if (res.ok) setUninvoicedOuts(await res.json())
    } catch { /* ignore */ }
    finally { setLoading(false) }
  }, [buyerId])

  const fetchInvoices = useCallback(async () => {
    setInvoiceLoading(true)
    try {
      const res = await fetch(`/api/stock/invoices?buyerId=${buyerId}`)
      if (res.ok) setInvoices(await res.json())
    } catch { /* ignore */ }
    finally { setInvoiceLoading(false) }
  }, [buyerId])

  useEffect(() => {
    fetchBuyer()
    fetchUninvoiced()
    fetchInvoices()
  }, [fetchBuyer, fetchUninvoiced, fetchInvoices])

  const openInvoiceModal = () => {
    if (selectedRowKeys.length === 0) {
      message.warning('กรุณาเลือกรายการ')
      return
    }
    invoiceForm.resetFields()
    invoiceForm.setFieldsValue({
      dueDate: buyer?.defaultDueDay ? nextMonthDueDate(buyer.defaultDueDay) : undefined,
    })
    setInvoiceModalOpen(true)
  }

  const handleCreateInvoice = async ({ dueDate }: { dueDate: dayjs.Dayjs }) => {
    setCreatingInvoice(true)
    try {
      const res = await fetch('/api/stock/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          buyerId,
          stockOutIds: selectedRowKeys,
          dueDate: dueDate.startOf('day').toISOString(),
        }),
      })

      if (!res.ok) {
        const error = await res.json()
        message.error(error.error || 'เกิดข้อผิดพลาด')
        return
      }

      message.success('ออกใบเสร็จสำเร็จ')
      setInvoiceModalOpen(false)
      setSelectedRowKeys([])
      fetchBuyer()
      fetchUninvoiced()
      fetchInvoices()
    } catch {
      message.error('เกิดข้อผิดพลาด')
    } finally {
      setCreatingInvoice(false)
    }
  }

  const openPayModal = (invoice: Invoice) => {
    payForm.resetFields()
    payForm.setFieldsValue({ paidAt: dayjs() })
    setPayingInvoice(invoice)
  }

  const handlePay = async ({ paidAt }: { paidAt: dayjs.Dayjs }) => {
    if (!payingInvoice) return
    setPaying(true)
    try {
      const res = await fetch(`/api/stock/invoices/${payingInvoice.id}/pay`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paidAt: paidAt.startOf('day').toISOString() }),
      })
      if (res.ok) {
        message.success('บันทึกชำระเงินสำเร็จ')
        setPayingInvoice(null)
        fetchBuyer()
        fetchInvoices()
      } else {
        const error = await res.json()
        message.error(error.error || 'เกิดข้อผิดพลาด')
      }
    } catch {
      message.error('เกิดข้อผิดพลาด')
    } finally {
      setPaying(false)
    }
  }

  const handleDeleteInvoice = async (invoiceId: string) => {
    try {
      const res = await fetch(`/api/stock/invoices/${invoiceId}`, { method: 'DELETE' })
      if (res.ok) {
        message.success('ลบใบเสร็จสำเร็จ')
        fetchBuyer()
        fetchUninvoiced()
        fetchInvoices()
      } else {
        const error = await res.json()
        message.error(error.error || 'เกิดข้อผิดพลาด')
      }
    } catch {
      message.error('เกิดข้อผิดพลาด')
    }
  }

  const selectedTotal = uninvoicedOuts
    .filter(so => selectedRowKeys.includes(so.id))
    .reduce((sum, so) => sum + so.sellingPrice * so.quantity, 0)

  const uninvoicedColumns: ColumnsType<StockOut> = [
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
  ]

  const invoiceColumns: ColumnsType<Invoice> = [
    {
      title: 'เลขใบเสร็จ',
      dataIndex: 'id',
      key: 'id',
      sorter: (a, b) => a.id.slice(-8).toUpperCase().localeCompare(b.id.slice(-8).toUpperCase(), 'th'),
      render: (id: string) => id.slice(-8).toUpperCase(),
    },
    {
      title: 'วันที่',
      dataIndex: 'createdAt',
      key: 'createdAt',
      sorter: (a, b) => dayjs(a.createdAt).valueOf() - dayjs(b.createdAt).valueOf(),
      render: (date: string) => dayjs(date).format('DD/MM/YYYY HH:mm'),
    },
    {
      title: 'ยอดรวม (บาท)',
      dataIndex: 'totalAmount',
      key: 'totalAmount',
      sorter: (a, b) => a.totalAmount - b.totalAmount,
      render: (amount: number) => amount.toLocaleString('th-TH', { minimumFractionDigits: 2 }),
      align: 'right',
    },
    {
      title: 'ครบกำหนด',
      dataIndex: 'dueDate',
      key: 'dueDate',
      sorter: (a, b, sortOrder) => compareDateNullsLast(a.dueDate, b.dueDate, sortOrder),
      render: (date: string | null) => date ? dayjs(date).format('DD/MM/YYYY') : '-',
    },
    {
      title: 'สถานะ',
      key: 'status',
      sorter: (a, b) => Number(a.isPaid) - Number(b.isPaid),
      render: (_, record) =>
        record.isPaid ? (
          <Tag color="green">ชำระแล้ว</Tag>
        ) : (
          <Tag color="red">ค้างชำระ</Tag>
        ),
    },
    {
      title: 'วันที่ชำระ',
      dataIndex: 'paidAt',
      key: 'paidAt',
      sorter: (a, b, sortOrder) => compareDateNullsLast(a.paidAt, b.paidAt, sortOrder),
      render: (date: string | null) => date ? dayjs(date).format('DD/MM/YYYY') : '-',
    },
    {
      title: 'การดำเนินการ',
      key: 'actions',
      render: (_, record) => (
        <Space>
          <Button
            icon={<PrinterOutlined />}
            size="small"
            onClick={() => window.open(`/stock/invoices/${record.id}/print`, '_blank', 'noopener')}
          >
            ใบเสร็จ
          </Button>
          {!record.isPaid && (
            <>
              <Button
                type="primary"
                icon={<DollarOutlined />}
                size="small"
                onClick={() => openPayModal(record)}
              >
                บันทึกชำระเงิน
              </Button>
              <Button
                danger
                icon={<DeleteOutlined />}
                size="small"
                onClick={() =>
                  modal.confirm({
                    title: 'ยืนยันการลบ',
                    content: 'ลบใบเสร็จนี้? รายการขายจะกลับไปเป็นรายการที่ยังไม่ออกใบเสร็จ',
                    okText: 'ยืนยัน',
                    okButtonProps: { danger: true },
                    cancelText: 'ยกเลิก',
                    onOk: () => handleDeleteInvoice(record.id),
                  })
                }
              >
                ลบ
              </Button>
            </>
          )}
        </Space>
      ),
    },
  ]

  const expandedRowRender = (invoice: Invoice) => {
    const items = invoice.stockOuts || []
    return (
      <Table
        dataSource={items}
        rowKey="id"
        pagination={false}
        size="small"
        columns={[
          { title: 'สินค้า', dataIndex: ['product', 'name'], key: 'product' },
          { title: 'จำนวน', dataIndex: 'quantity', key: 'quantity', align: 'right' as const },
          {
            title: 'ราคา/หน่วย',
            dataIndex: 'sellingPrice',
            key: 'sellingPrice',
            render: (p: number) => p.toLocaleString('th-TH', { minimumFractionDigits: 2 }),
            align: 'right' as const,
          },
          {
            title: 'รวม',
            key: 'total',
            render: (_: unknown, r: StockOut) => (r.sellingPrice * r.quantity).toLocaleString('th-TH', { minimumFractionDigits: 2 }),
            align: 'right' as const,
          },
        ]}
      />
    )
  }

  return (
    <div>
      <Button
        icon={<ArrowLeftOutlined />}
        style={{ marginBottom: 16 }}
        onClick={() => router.push('/stock/buyers')}
      >
        กลับ
      </Button>

      {buyer && (
        <>
          <Card style={{ marginBottom: 16 }}>
            <h2 style={{ margin: 0 }}>{buyer.name}</h2>
            {buyer.phone && <p style={{ color: '#666', margin: '4px 0 0' }}>โทร: {buyer.phone}</p>}
          </Card>

          <Row gutter={16} style={{ marginBottom: 16 }}>
            <Col span={8}>
              <Card>
                <Statistic
                  title="ยอดซื้อทั้งหมด"
                  value={buyer.totalPurchased}
                  precision={2}
                  suffix="บาท"
                />
              </Card>
            </Col>
            <Col span={8}>
              <Card>
                <Statistic
                  title="ยอดค้างชำระ"
                  value={buyer.outstandingAmount}
                  precision={2}
                  suffix="บาท"
                  valueStyle={{ color: buyer.outstandingAmount > 0 ? '#cf1322' : '#3f8600' }}
                />
              </Card>
            </Col>
            <Col span={8}>
              <Card>
                <Statistic
                  title="ชำระแล้ว"
                  value={buyer.paidAmount}
                  precision={2}
                  suffix="บาท"
                  valueStyle={{ color: '#3f8600' }}
                />
              </Card>
            </Col>
          </Row>
        </>
      )}

      <Card>
        <Tabs
          items={[
            {
              key: 'uninvoiced',
              label: `รายการที่ยังไม่ออกใบเสร็จ (${uninvoicedOuts.length})`,
              children: (
                <>
                  <Table
                    rowSelection={{
                      selectedRowKeys,
                      onChange: (keys) => setSelectedRowKeys(keys as string[]),
                    }}
                    columns={uninvoicedColumns}
                    dataSource={uninvoicedOuts}
                    rowKey="id"
                    loading={loading}
                    pagination={false}
                    size="small"
                  />
                  {selectedRowKeys.length > 0 && (
                    <div style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>
                        เลือก {selectedRowKeys.length} รายการ | ยอดรวม:{' '}
                        <strong>{selectedTotal.toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท</strong>
                      </span>
                      <Button type="primary" icon={<FileTextOutlined />} onClick={openInvoiceModal}>
                        ออกใบเสร็จ
                      </Button>
                    </div>
                  )}
                </>
              ),
            },
            {
              key: 'invoices',
              label: `ใบเสร็จทั้งหมด (${invoices.length})`,
              children: (
                <Table
                  columns={invoiceColumns}
                  dataSource={invoices}
                  rowKey="id"
                  loading={invoiceLoading}
                  size="small"
                  pagination={{ defaultPageSize: 100 }}
                  expandable={{ expandedRowRender }}
                />
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title="ออกใบเสร็จ"
        open={invoiceModalOpen}
        onCancel={() => setInvoiceModalOpen(false)}
        onOk={() => invoiceForm.submit()}
        confirmLoading={creatingInvoice}
        okText="ออกใบเสร็จ"
        cancelText="ยกเลิก"
        forceRender
      >
        <p>
          {selectedRowKeys.length} รายการ | ยอดรวม:{' '}
          <strong>{selectedTotal.toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท</strong>
        </p>
        <Form form={invoiceForm} layout="vertical" onFinish={handleCreateInvoice}>
          <Form.Item
            name="dueDate"
            label="วันครบกำหนดชำระ"
            rules={[{ required: true, message: 'กรุณาเลือกวันครบกำหนดชำระ' }]}
            extra={buyer?.defaultDueDay
              ? `ค่าเริ่มต้นของลูกค้านี้: วันที่ ${buyer.defaultDueDay} ของเดือนถัดไป`
              : 'ตั้งค่าเริ่มต้นได้ที่หน้าแก้ไขลูกค้า'}
          >
            <DatePicker id="invoice-due-date" style={{ width: '100%' }} format="DD/MM/YYYY" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="บันทึกชำระเงิน"
        open={!!payingInvoice}
        onCancel={() => setPayingInvoice(null)}
        onOk={() => payForm.submit()}
        confirmLoading={paying}
        okText="บันทึก"
        cancelText="ยกเลิก"
        forceRender
      >
        {payingInvoice && (
          <p>
            ใบเสร็จ {payingInvoice.id.slice(-8).toUpperCase()} | ยอดชำระ:{' '}
            <strong>{payingInvoice.totalAmount.toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท</strong>
          </p>
        )}
        <Form form={payForm} layout="vertical" onFinish={handlePay}>
          <Form.Item
            name="paidAt"
            label="วันที่รับเงิน"
            rules={[{ required: true, message: 'กรุณาเลือกวันที่รับเงิน' }]}
          >
            <DatePicker
              id="invoice-paid-date"
              style={{ width: '100%' }}
              format="DD/MM/YYYY"
              disabledDate={(d) => d.isAfter(dayjs(), 'day')}
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
