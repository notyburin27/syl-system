'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { Table, Button, Modal, Form, Input, InputNumber, App, Space, Tag, Popconfirm } from 'antd'
import { PlusOutlined, EditOutlined, DeleteOutlined, ImportOutlined, ExportOutlined, SearchOutlined } from '@ant-design/icons'
import ImportExcelModal from './ImportExcelModal'
import type { Customer } from '@/types/job'
import dayjs from 'dayjs'
import { formatMoney, moneyInputProps } from '@/lib/utils/money'

export default function CustomerManager({ canEditSurcharge = false }: { canEditSurcharge?: boolean }) {
  const { message } = App.useApp()
  const [customers, setCustomers] = useState<Customer[]>([])
  const [loading, setLoading] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null)
  const [form] = Form.useForm()
  const [submitLoading, setSubmitLoading] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [search, setSearch] = useState('')

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return customers
    return customers.filter((c) => c.name.toLowerCase().includes(q))
  }, [customers, search])

  const fetchCustomers = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/customers')
      if (res.ok) {
        const data = await res.json()
        setCustomers(data)
      }
    } catch {
      message.error('เกิดข้อผิดพลาดในการดึงข้อมูล')
    } finally {
      setLoading(false)
    }
  }, [message])

  useEffect(() => {
    fetchCustomers()
  }, [fetchCustomers])

  const handleOpenModal = (customer?: Customer) => {
    if (customer) {
      setEditingCustomer(customer)
      form.setFieldsValue({ name: customer.name, laemChabangSurcharge: Number(customer.laemChabangSurcharge ?? 0) })
    } else {
      setEditingCustomer(null)
      form.resetFields()
    }
    setModalOpen(true)
  }

  const handleSubmit = async (values: { name: string; laemChabangSurcharge?: number | null }) => {
    setSubmitLoading(true)
    try {
      const url = editingCustomer
        ? `/api/customers/${editingCustomer.id}`
        : '/api/customers'
      const method = editingCustomer ? 'PATCH' : 'POST'

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        // ไม่มีสิทธิ์แก้ค่าเพิ่มแหลมฉบัง → ไม่ส่งไป (API ตอบ 403 ถ้าส่ง)
        body: JSON.stringify(
          canEditSurcharge
            ? { name: values.name, laemChabangSurcharge: values.laemChabangSurcharge ?? 0 }
            : { name: values.name },
        ),
      })

      if (!res.ok) {
        const error = await res.json()
        message.error(error.error || 'เกิดข้อผิดพลาด')
        return
      }

      message.success(editingCustomer ? 'แก้ไขลูกค้าสำเร็จ' : 'เพิ่มลูกค้าสำเร็จ')
      setModalOpen(false)
      fetchCustomers()
    } catch {
      message.error('เกิดข้อผิดพลาด')
    } finally {
      setSubmitLoading(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/customers/${id}`, { method: 'DELETE' })
      if (res.ok) {
        message.success('ลบลูกค้าสำเร็จ')
        fetchCustomers()
      } else {
        const error = await res.json()
        message.error(error.error || 'เกิดข้อผิดพลาด')
      }
    } catch {
      message.error('เกิดข้อผิดพลาด')
    }
  }

  const handleExport = () => {
    // สร้างไฟล์ฝั่ง server — ไม่ต้องโหลด exceljs มาที่เครื่องผู้ใช้
    window.location.href = '/api/customers/export'
  }

  const columns = [
    {
      title: 'ชื่อลูกค้า',
      dataIndex: 'name',
      key: 'name',
      sorter: (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'th'),
      defaultSortOrder: 'ascend' as const,
    },
    {
      title: 'ค่าเพิ่มแหลมฉบัง',
      dataIndex: 'laemChabangSurcharge',
      key: 'laemChabangSurcharge',
      width: 150,
      align: 'right' as const,
      sorter: (a: Customer, b: Customer) => Number(a.laemChabangSurcharge) - Number(b.laemChabangSurcharge),
      render: (v: number | string) => (Number(v) > 0 ? formatMoney(v) : '-'),
    },
    {
      title: 'สถานะ',
      dataIndex: 'isActive',
      key: 'isActive',
      width: 100,
      render: (isActive: boolean) => (
        <Tag color={isActive ? 'green' : 'red'}>
          {isActive ? 'ใช้งาน' : 'ปิดใช้งาน'}
        </Tag>
      ),
    },
    {
      title: 'จัดการ',
      key: 'actions',
      width: 120,
      render: (_: unknown, record: Customer) => (
        <Space>
          <Button
            type="link"
            size="small"
            icon={<EditOutlined />}
            onClick={() => handleOpenModal(record)}
          />
          <Popconfirm
            title="ยืนยันการลบ"
            description="ต้องการลบลูกค้านี้ใช่หรือไม่?"
            onConfirm={() => handleDelete(record.id)}
            okText="ลบ"
            cancelText="ยกเลิก"
          >
            <Button type="link" size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ]

  return (
    <>
      <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0 }}>จัดการลูกค้า</h2>
        <Space>
          <Input
            data-testid="customer-search-input"
            allowClear
            prefix={<SearchOutlined />}
            placeholder="ค้นหาชื่อลูกค้า"
            style={{ width: 240 }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button icon={<ExportOutlined />} onClick={handleExport}>
            Export Excel
          </Button>
          <Button icon={<ImportOutlined />} onClick={() => setImportOpen(true)}>
            Import Excel
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => handleOpenModal()}>
            เพิ่มลูกค้า
          </Button>
        </Space>
      </div>

      <Table
        columns={columns}
        dataSource={filteredCustomers}
        rowKey="id"
        loading={loading}
        size="small"
        pagination={{ pageSize: 20 }}
      />

      <Modal
        title={editingCustomer ? 'แก้ไขลูกค้า' : 'เพิ่มลูกค้า'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={submitLoading}
        okText={editingCustomer ? 'บันทึก' : 'เพิ่ม'}
        cancelText="ยกเลิก"
      >
        <Form form={form} layout="vertical" onFinish={handleSubmit}>
          <Form.Item
            name="name"
            label="ชื่อลูกค้า"
            rules={[{ required: true, message: 'กรุณากรอกชื่อลูกค้า' }]}
          >
            <Input placeholder="ชื่อลูกค้า" />
          </Form.Item>
          <Form.Item
            name="laemChabangSurcharge"
            label="ค่าเพิ่มแหลมฉบัง (บาท/เที่ยว)"
            extra={
              canEditSurcharge
                ? 'บวกเข้าค่าขนส่งอัตโนมัติเมื่องานรับหรือคืนตู้ที่แหลมฉบัง (ครั้งเดียวต่อเที่ยว) — 0 = ไม่บวก'
                : 'แก้ได้เฉพาะ ADMIN / MANAGER'
            }
          >
            <InputNumber
              {...moneyInputProps}
              id="customer-laem-chabang-surcharge"
              disabled={!canEditSurcharge}
              style={{ width: '100%' }}
              placeholder="0.00"
            />
          </Form.Item>
        </Form>
      </Modal>

      <ImportExcelModal
        open={importOpen}
        title="Import ลูกค้า"
        apiEndpoint="/api/customers/import"
        headers={['name']}
        headerLabels={{ name: 'ชื่อลูกค้า' }}
        exampleRows={[['บริษัท ABC จำกัด']]}
        templateFileName="customer_import_template.xlsx"
        onClose={() => setImportOpen(false)}
        onSuccess={fetchCustomers}
      />
    </>
  )
}
