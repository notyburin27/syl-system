import { test, expect, type Page } from '@playwright/test'
import ExcelJS from 'exceljs'
import { login, expectJson } from '../renewals/helpers'

const suffix = Date.now()
const nameA = `E2E ส่งออก สมชาย ${suffix}`
const nameB = `E2E ส่งออก มานี ${suffix}`
const phoneB = `08${String(suffix).slice(-8)}`

async function createBuyer(page: Page, data: { name: string; phone?: string }): Promise<string> {
  return (await expectJson<{ id: string }>(await page.request.post('/api/stock/buyers', { data }))).id
}

test.describe('รายการลูกค้า — ดาวน์โหลด Excel', () => {
  let ids: string[] = []

  test.beforeEach(async ({ page }) => {
    await login(page, 'testadmin', /:\d+\/(?!login)/)
    ids = [await createBuyer(page, { name: nameA }), await createBuyer(page, { name: nameB, phone: phoneB })]
  })

  test.afterEach(async ({ page }) => {
    for (const id of ids) await page.request.delete(`/api/stock/buyers/${id}`)
  })

  test('กดดาวน์โหลดตอนค้นหา → ได้ไฟล์เฉพาะลูกค้าที่ตรง เรียงตามชื่อ พร้อมแถวรวม', async ({ page }) => {
    await page.goto('/stock/buyers')
    await page.getByPlaceholder('ค้นหาชื่อ/เบอร์โทร').fill(`ส่งออก`)
    await expect(page.getByRole('row', { name: new RegExp(nameA) })).toBeVisible()

    const downloadPromise = page.waitForEvent('download')
    await page.getByTestId('buyers-export-excel').click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/^buyers-\d{8}\.xlsx$/)

    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.readFile(await download.path())
    const ws = workbook.worksheets[0]
    const rows: unknown[][] = []
    ws.eachRow((row) => rows.push((row.values as unknown[]).slice(1)))

    expect(rows[0]).toEqual(['ชื่อลูกค้า', 'เบอร์โทร', 'ยอดค้างชำระ (บาท)', 'ค้างตามใบเสร็จ (บาท)', 'วันครบกำหนดชำระ'])
    // คำค้นหา "ส่งออก" ตรงเฉพาะ 2 คนที่สร้าง (ลูกค้า E2E อื่นใช้คำต่างกัน) — "มานี" มาก่อน "สมชาย"
    expect(rows.slice(1)).toEqual([
      [nameB, phoneB, 0, 0, '-'],
      [nameA, '', 0, 0, '-'],
      ['รวม', undefined, 0, 0],
    ])
  })
})
