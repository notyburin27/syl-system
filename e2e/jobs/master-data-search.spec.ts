import { test, expect, type Page } from '@playwright/test'
import { Client } from 'pg'
import * as dotenv from 'dotenv'
import path from 'path'

dotenv.config({ path: path.resolve(__dirname, '../../.env.test') })

// ช่องค้นหาในหน้าข้อมูลหลัก (ลูกค้า / คนขับรถ / สถานที่) — กรองตารางฝั่ง client
const P = 'e2e_mds_'

async function sql<T = unknown>(text: string, params: unknown[] = []): Promise<T[]> {
  const connectionString = process.env.DATABASE_URL!
  const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(connectionString)
  const client = new Client({ connectionString, ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }) })
  await client.connect()
  try {
    return (await client.query(text, params)).rows as T[]
  } finally {
    await client.end()
  }
}

async function cleanup() {
  await sql(`DELETE FROM customers WHERE id LIKE '${P}%'`)
  await sql(`DELETE FROM drivers WHERE id LIKE '${P}%'`)
  await sql(`DELETE FROM locations WHERE id LIKE '${P}%'`)
}

async function seed() {
  await sql(
    `INSERT INTO customers (id, name, "updatedAt") VALUES
      ('${P}c1', 'E2E_MDS ลูกค้าแอปเปิ้ล', now()),
      ('${P}c2', 'E2E_MDS ลูกค้ากล้วย', now())`,
  )
  await sql(
    `INSERT INTO drivers (id, name, "vehicleNumber", "vehicleRegistration", "groupName", "updatedAt") VALUES
      ('${P}d1', 'E2E_MDS คนขับหนึ่ง', 'Z91', '70-9911', 'E2E_MDS กลุ่มเหนือ', now()),
      ('${P}d2', 'E2E_MDS คนขับสอง', 'Z92', '70-9922', NULL, now())`,
  )
  await sql(
    `INSERT INTO locations (id, name, type, "updatedAt") VALUES
      ('${P}l1', 'E2E_MDS ลานตู้บางนา', 'general', now()),
      ('${P}l2', 'E2E_MDS โรงงานระยอง', 'factory', now())`,
  )
}

async function login(page: Page, username = 'testadmin') {
  await page.goto('/login')
  await page.getByPlaceholder('ชื่อผู้ใช้').fill(username)
  await page.getByPlaceholder('รหัสผ่าน').fill('admin123')
  await page.getByRole('button', { name: 'เข้าสู่ระบบ' }).click()
  await page.waitForURL(/\/jobs|\/line-images/, { timeout: 20000 })
}

test.describe.serial('ค้นหาข้อมูลหลัก', () => {
  test.beforeAll(async () => {
    await cleanup()
    await seed()
  })
  test.afterAll(async () => cleanup())

  test('ลูกค้า: ค้นหาจากชื่อ', async ({ page }) => {
    await login(page)
    await page.goto('/jobs/settings/customers')
    await expect(page.getByText('จัดการลูกค้า')).toBeVisible()

    const search = page.getByTestId('customer-search-input')
    await search.fill('แอปเปิ้ล')
    await expect(page.getByRole('row', { name: /E2E_MDS ลูกค้าแอปเปิ้ล/ })).toBeVisible()
    await expect(page.getByRole('row', { name: /E2E_MDS ลูกค้ากล้วย/ })).toHaveCount(0)

    await search.fill('e2e_mds') // ไม่สนตัวพิมพ์ — เห็นทั้งสองรายการ
    await expect(page.getByRole('row', { name: /E2E_MDS ลูกค้ากล้วย/ })).toBeVisible()
    await expect(page.getByRole('row', { name: /E2E_MDS ลูกค้าแอปเปิ้ล/ })).toBeVisible()
  })

  test('คนขับ: ค้นหาจากเบอร์รถ / ทะเบียน / กลุ่ม (ไม่สนตัวพิมพ์)', async ({ page }) => {
    await login(page)
    await page.goto('/jobs/settings/drivers')
    await expect(page.getByText('จัดการคนขับรถ')).toBeVisible()

    const search = page.getByTestId('driver-search-input')
    const row1 = page.getByRole('row', { name: /E2E_MDS คนขับหนึ่ง/ })
    const row2 = page.getByRole('row', { name: /E2E_MDS คนขับสอง/ })

    await search.fill('z92') // เบอร์รถ ตัวพิมพ์เล็ก
    await expect(row2).toBeVisible()
    await expect(row1).toHaveCount(0)

    await search.fill('70-9911') // ทะเบียน
    await expect(row1).toBeVisible()
    await expect(row2).toHaveCount(0)

    await search.fill('กลุ่มเหนือ') // กลุ่ม
    await expect(row1).toBeVisible()
    await expect(row2).toHaveCount(0)
  })

  test('สถานที่: ค้นหาจากชื่อ', async ({ page }) => {
    await login(page)
    await page.goto('/jobs/settings/locations')
    await expect(page.getByText('จัดการสถานที่')).toBeVisible()

    await page.getByTestId('location-search-input').fill('ระยอง')
    await expect(page.getByRole('row', { name: /E2E_MDS โรงงานระยอง/ })).toBeVisible()
    await expect(page.getByRole('row', { name: /E2E_MDS ลานตู้บางนา/ })).toHaveCount(0)
  })
})
