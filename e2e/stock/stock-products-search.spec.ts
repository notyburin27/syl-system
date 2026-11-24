import { test, expect } from '@playwright/test'
import { login, expectJson } from '../renewals/helpers'

const suffix = Date.now()
const nameA = `E2E ค้นหาสินค้า แก๊ส ${suffix}`
const nameB = `E2E ค้นหาสินค้า Water ${suffix}`

test.describe('รายการสินค้า — ค้นหา', () => {
  let ids: string[] = []

  test.beforeEach(async ({ page }) => {
    await login(page, 'testadmin', /:\d+\/(?!login)/)
    ids = []
    for (const name of [nameA, nameB]) {
      const res = await page.request.post('/api/stock/products', { data: { name, sellingPrice: 100 } })
      ids.push((await expectJson<{ id: string }>(res)).id)
    }
  })

  test.afterEach(async ({ page }) => {
    for (const id of ids) await page.request.delete(`/api/stock/products/${id}`)
  })

  test('ค้นหาด้วยชื่อ (ไม่สนตัวพิมพ์เล็ก/ใหญ่) → แสดงเฉพาะที่ตรง, ล้างแล้วกลับมาครบ', async ({ page }) => {
    await page.goto('/stock/products')
    const rowA = page.getByRole('row', { name: new RegExp(nameA) })
    const rowB = page.getByRole('row', { name: new RegExp(nameB) })
    const search = page.getByPlaceholder('ค้นหาชื่อสินค้า')
    await expect(rowA).toBeVisible()

    await search.fill(`แก๊ส ${suffix}`)
    await expect(rowA).toBeVisible()
    await expect(rowB).toHaveCount(0)

    await search.fill(`water ${suffix}`)
    await expect(rowB).toBeVisible()
    await expect(rowA).toHaveCount(0)

    await search.fill('')
    await expect(rowA).toBeVisible()
    await expect(rowB).toBeVisible()
  })
})
