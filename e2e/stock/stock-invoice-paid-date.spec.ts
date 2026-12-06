import { test, expect, type Page } from '@playwright/test'
import dayjs from 'dayjs'
import { login, expectJson } from '../renewals/helpers'

type InvoiceRow = { id: string; isPaid: boolean; paidAt: string | null }

const suffix = Date.now()
const productName = `E2E วันรับเงิน ${suffix}`
const buyerName = `E2E ลูกค้าวันรับเงิน ${suffix}`

// ใบเสร็จที่ชำระแล้วลบผ่าน API ไม่ได้ — ข้อมูลที่เหลือถูกล้างตอน global-setup รอบถัดไป (ชื่อมี suffix ไม่ชนกัน)
test.describe('บันทึกชำระเงิน — วันที่รับเงิน', () => {
  let productId: string
  let buyerId: string
  let invoiceId: string

  const post = async <T,>(page: Page, url: string, data: object) =>
    expectJson<T>(await page.request.post(url, { data }))

  const getInvoice = async (page: Page) => {
    const list = await expectJson<InvoiceRow[]>(await page.request.get(`/api/stock/invoices?buyerId=${buyerId}`))
    return list.find((i) => i.id === invoiceId)!
  }

  async function openPayModal(page: Page) {
    await page.goto(`/stock/buyers/${buyerId}`)
    await page.getByRole('tab', { name: /ใบเสร็จทั้งหมด/ }).click()
    const row = page.getByRole('row', { name: new RegExp(invoiceId.slice(-8).toUpperCase()) })
    await expect(async () => {
      await row.getByRole('button', { name: 'บันทึกชำระเงิน' }).click()
      await expect(page.getByRole('dialog')).toBeVisible({ timeout: 2000 })
    }).toPass()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('วันที่รับเงิน')).toBeVisible()
    return { dialog, row }
  }

  test.beforeEach(async ({ page }) => {
    await login(page, 'testadmin', /:\d+\/(?!login)/)
    productId = (await post<{ id: string }>(page, '/api/stock/products', { name: productName, sellingPrice: 100 })).id
    buyerId = (await post<{ id: string }>(page, '/api/stock/buyers', { name: buyerName })).id
    await post(page, '/api/stock/import', {
      productId, purchasePrice: 50, quantity: 5, date: '2099-01-01T00:00:00.000Z',
    })
    const stockOutId = (await post<{ id: string }>(page, '/api/stock/export', {
      productId, buyerId, quantity: 1, sellingPrice: 100, date: '2099-01-02T00:00:00.000Z',
    })).id
    invoiceId = (await post<{ id: string }>(page, '/api/stock/invoices', {
      buyerId, stockOutIds: [stockOutId], dueDate: '2099-02-01T00:00:00.000Z',
    })).id
  })

  test('success: ค่าเริ่มต้นเป็นวันนี้ เปลี่ยนเป็นวันที่ย้อนหลังแล้วบันทึก → วันที่ชำระตรงกับที่เลือก', async ({ page }) => {
    const { dialog, row } = await openPayModal(page)
    const picker = dialog.locator('#invoice-paid-date')
    await expect(picker).toHaveValue(dayjs().format('DD/MM/YYYY'))

    const paidDate = dayjs().subtract(3, 'day').format('DD/MM/YYYY')
    await picker.click()
    await picker.fill(paidDate)
    await picker.press('Enter')
    await dialog.getByRole('button', { name: 'บันทึก' }).click()

    await expect(page.getByText('บันทึกชำระเงินสำเร็จ')).toBeVisible()
    const invoice = await getInvoice(page)
    expect(invoice.isPaid).toBe(true)
    expect(dayjs(invoice.paidAt).format('DD/MM/YYYY')).toBe(paidDate)
    await expect(row).toContainText('ชำระแล้ว')
    await expect(row).toContainText(paidDate)
  })

  test('fail: ล้างวันที่ออก → บันทึกไม่ได้', async ({ page }) => {
    const { dialog } = await openPayModal(page)
    const picker = dialog.locator('#invoice-paid-date')
    await picker.hover()
    await dialog.locator('.ant-picker-clear').click()
    await dialog.getByRole('button', { name: 'บันทึก' }).click()

    await expect(dialog.getByText('กรุณาเลือกวันที่รับเงิน')).toBeVisible()
    expect((await getInvoice(page)).isPaid).toBe(false)
  })

  test('fail: API วันที่ในอนาคต / วันที่ผิดรูปแบบ → 400 / ชำระซ้ำ → 400', async ({ page }) => {
    const future = await page.request.patch(`/api/stock/invoices/${invoiceId}/pay`, {
      data: { paidAt: dayjs().add(2, 'day').toISOString() },
    })
    expect(future.status()).toBe(400)
    expect((await future.json()).error).toBe('วันที่รับเงินต้องไม่เกินวันนี้')

    const bad = await page.request.patch(`/api/stock/invoices/${invoiceId}/pay`, { data: { paidAt: 'not-a-date' } })
    expect(bad.status()).toBe(400)
    expect((await bad.json()).error).toBe('วันที่รับเงินไม่ถูกต้อง')
    expect((await getInvoice(page)).isPaid).toBe(false)

    const ok = await page.request.patch(`/api/stock/invoices/${invoiceId}/pay`, { data: {} })
    expect(ok.status()).toBe(200)
    const again = await page.request.patch(`/api/stock/invoices/${invoiceId}/pay`, { data: {} })
    expect(again.status()).toBe(400)
    expect((await again.json()).error).toBe('ใบเสร็จนี้ชำระเงินแล้ว')
  })
})
