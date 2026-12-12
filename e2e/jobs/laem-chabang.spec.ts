import { test, expect, type Page } from '@playwright/test'
import { Client } from 'pg'
import * as dotenv from 'dotenv'
import path from 'path'

dotenv.config({ path: path.resolve(__dirname, '../../.env.test') })

// ค่าเพิ่มแหลมฉบัง (ตั้งต่อลูกค้า) — เดือนเก่าที่ไม่มี spec อื่นใช้ เพื่อให้ prefill-rates แตะแค่งานของ spec นี้
const MONTH = '2020-03'
const P = 'e2e_lcb_'
const CUSTOMER = 'E2E_LCB ลูกค้า'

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
  await sql(`DELETE FROM jobs WHERE id LIKE '${P}%'`)
  await sql(`DELETE FROM rate_income WHERE id LIKE '${P}%'`)
  await sql(`DELETE FROM customers WHERE id LIKE '${P}%'`)
  await sql(`DELETE FROM locations WHERE id LIKE '${P}%'`)
}

async function seed() {
  const [admin] = await sql<{ id: string }>(`SELECT id FROM auth_users WHERE username = 'testadmin'`)
  await sql(
    `INSERT INTO customers (id, name, "laemChabangSurcharge", "updatedAt") VALUES ($1, $2, 1500, now())`,
    [`${P}c1`, CUSTOMER],
  )
  await sql(
    `INSERT INTO locations (id, name, type, "updatedAt") VALUES
      ('${P}f1', 'E2E_LCB โรงงาน', 'factory', now()),
      ('${P}lcb1', 'E2E_LCB B4 /แหลมฉบัง', 'general', now()),
      ('${P}lcb2', 'E2E_LCB D1 /แหลมฉบัง', 'general', now()),
      ('${P}bkk', 'E2E_LCB ลาดกระบัง', 'general', now())`,
  )
  await sql(
    `INSERT INTO rate_income (id, "jobType", size, "factoryLocationId", "customerId", income, "updatedAt")
     VALUES ('${P}r1', 'outbound', '20DC', '${P}f1', '${P}c1', 6000, now())`,
  )
  const job = (n: number, pickup: string | null, ret: string | null, income: number | null) =>
    sql(
      `INSERT INTO jobs (id, "jobDate", "jobType", "jobNumber", size, "customerId", "factoryLocationId",
         "pickupLocationId", "returnLocationId", income, "createdById", "updatedAt")
       VALUES ($1, $2, 'outbound', $3, '20DC', '${P}c1', '${P}f1', $4, $5, $6, $7, now())`,
      [`${P}j${n}`, `${MONTH}-10`, `E2E-LCB-${n}`, pickup, ret, income, admin.id],
    )
  await job(1, `${P}bkk`, `${P}lcb1`, null) // คืนแหลมฉบัง
  await job(2, `${P}lcb2`, `${P}lcb1`, null) // รับ + คืนแหลมฉบัง → บวกครั้งเดียว
  await job(3, `${P}bkk`, `${P}bkk`, null) // ไม่ผ่านแหลมฉบัง
  await job(4, `${P}bkk`, `${P}lcb1`, 9999) // มียอดแล้ว → ไม่ทับ
}

async function login(page: Page, username = 'testadmin') {
  await page.goto('/login')
  await page.getByPlaceholder('ชื่อผู้ใช้').fill(username)
  await page.getByPlaceholder('รหัสผ่าน').fill('admin123')
  await page.getByRole('button', { name: 'เข้าสู่ระบบ' }).click()
  await page.waitForURL(/\/jobs|\/line-images/, { timeout: 20000 })
}

const incomeOf = async (n: number) => {
  const [r] = await sql<{ income: string | null }>(`SELECT income FROM jobs WHERE id = $1`, [`${P}j${n}`])
  return r.income === null ? null : Number(r.income)
}

test.describe.serial('ค่าเพิ่มแหลมฉบัง', () => {
  test.beforeEach(async () => {
    await cleanup()
    await seed()
  })
  test.afterEach(async () => cleanup())

  test('Case 1: calculate/income บวกเมื่อรับหรือคืนที่แหลมฉบัง', async ({ page }) => {
    await login(page)
    const calc = async (pickupLocationId: string | null, returnLocationId: string | null) => {
      const res = await page.request.post('/api/jobs/calculate/income', {
        data: {
          jobType: 'outbound', size: '20DC', factoryLocationId: `${P}f1`, customerId: `${P}c1`,
          jobDate: `${MONTH}-10`, pickupLocationId, returnLocationId,
        },
      })
      expect(res.ok()).toBeTruthy()
      return res.json()
    }
    const lcb = await calc(`${P}bkk`, `${P}lcb1`)
    expect(lcb).toMatchObject({
      income: 7500, incomeBeforeLaemChabang: 6000, laemChabangSurcharge: 1500,
      customerLaemChabangSurcharge: 1500, isLaemChabang: true,
    })
    expect((await calc(`${P}lcb2`, `${P}lcb1`)).income).toBe(7500)
    const plain = await calc(`${P}bkk`, null)
    expect(plain).toMatchObject({ income: 6000, laemChabangSurcharge: 0, isLaemChabang: false })
  })

  test('Case 2: prefill-rates เติมทั้งเดือน บวกครั้งเดียว ไม่ทับยอดเดิม', async ({ page }) => {
    await login(page)
    const res = await page.request.post('/api/jobs/prefill-rates', { data: { month: MONTH } })
    expect(res.ok()).toBeTruthy()
    expect(await incomeOf(1)).toBe(7500)
    expect(await incomeOf(2)).toBe(7500)
    expect(await incomeOf(3)).toBe(6000)
    expect(await incomeOf(4)).toBe(9999)
  })

  test('Case 3: แก้ค่าเพิ่มแหลมฉบังได้เฉพาะ ADMIN/MANAGER', async ({ page }) => {
    await login(page, 'testsenior')
    const denied = await page.request.patch(`/api/customers/${P}c1`, {
      data: { name: CUSTOMER, laemChabangSurcharge: 2000 },
    })
    expect(denied.status()).toBe(403)
    // แก้ชื่ออย่างเดียวยังได้ตามเดิม
    const nameOnly = await page.request.patch(`/api/customers/${P}c1`, { data: { name: CUSTOMER } })
    expect(nameOnly.ok()).toBeTruthy()

    await page.context().clearCookies()
    await login(page, 'testmanager')
    const bad = await page.request.patch(`/api/customers/${P}c1`, {
      data: { name: CUSTOMER, laemChabangSurcharge: -5 },
    })
    expect(bad.status()).toBe(400)
    const ok = await page.request.patch(`/api/customers/${P}c1`, {
      data: { name: CUSTOMER, laemChabangSurcharge: 2000 },
    })
    expect(ok.ok()).toBeTruthy()
    const [c] = await sql<{ s: string }>(`SELECT "laemChabangSurcharge" s FROM customers WHERE id = $1`, [`${P}c1`])
    expect(Number(c.s)).toBe(2000)
  })

  test('Case 4: หน้าลูกค้าแสดงและแก้ค่าเพิ่มแหลมฉบัง', async ({ page }) => {
    await login(page)
    await page.goto('/jobs/settings/customers')
    const row = page.locator('tr.ant-table-row').filter({ hasText: CUSTOMER })
    await expect(row).toContainText('1,500.00', { timeout: 20000 })
    await row.getByRole('button').first().click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await dialog.locator('#customer-laem-chabang-surcharge').fill('2500')
    await dialog.getByRole('button', { name: 'บันทึก' }).click()
    await expect(row).toContainText('2,500.00')
  })
})
