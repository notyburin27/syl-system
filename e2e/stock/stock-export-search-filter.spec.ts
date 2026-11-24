import { test, expect, type Page } from '@playwright/test'
import { login, expectJson } from '../renewals/helpers'

const suffix = Date.now()
const productA = `E2E กรองขาย ข้าว ${suffix}`
const productB = `E2E กรองขาย น้ำ ${suffix}`
const buyerX = `E2E ผู้ซื้อ สมศรี ${suffix}`
const buyerY = `E2E ผู้ซื้อ มานพ ${suffix}`

async function pickOption(page: Page, selectId: string, text: string) {
  await page.locator(`#${selectId}`).click({ force: true })
  await page.locator('.ant-select-item-option', { hasText: text }).click()
}

test.describe('ขายสินค้า — ค้นหา + กรองสถานะ', () => {
  const ids = { products: [] as string[], buyers: [] as string[], stockIns: [] as string[], stockOuts: [] as string[] }

  test.beforeEach(async ({ page }) => {
    await login(page, 'testadmin', /:\d+\/(?!login)/)
    const post = async (url: string, data: object) => (await expectJson<{ id: string }>(await page.request.post(url, { data }))).id

    ids.products = [await post('/api/stock/products', { name: productA, sellingPrice: 100 }), await post('/api/stock/products', { name: productB, sellingPrice: 20 })]
    ids.buyers = [await post('/api/stock/buyers', { name: buyerX }), await post('/api/stock/buyers', { name: buyerY })]
    for (const productId of ids.products) {
      ids.stockIns.push(await post('/api/stock/import', { productId, purchasePrice: 10, quantity: 5, date: '2099-01-01T00:00:00.000Z' }))
    }
    // A ขายให้ X (ส่งแล้ว), B ขายให้ Y (ยังไม่ส่ง)
    for (const [i, delivered] of [[0, true], [1, false]] as const) {
      const id = await post('/api/stock/export', {
        productId: ids.products[i], buyerId: ids.buyers[i], quantity: 1, sellingPrice: 100, date: '2099-01-02T00:00:00.000Z',
      })
      ids.stockOuts.push(id)
      if (delivered) expect((await page.request.patch(`/api/stock/export/${id}/deliver`)).ok()).toBeTruthy()
    }
  })

  test.afterEach(async ({ page }) => {
    for (const id of ids.stockOuts.splice(0)) await page.request.delete(`/api/stock/export/${id}`)
    for (const id of ids.stockIns.splice(0)) await page.request.delete(`/api/stock/import/${id}`)
    for (const id of ids.products.splice(0)) await page.request.delete(`/api/stock/products/${id}`)
    for (const id of ids.buyers.splice(0)) await page.request.delete(`/api/stock/buyers/${id}`)
  })

  test('ค้นหาด้วยชื่อสินค้า/ผู้ซื้อ และกรองสถานะจัดส่ง', async ({ page }) => {
    await page.goto('/stock/export')
    const rowA = page.getByRole('row', { name: new RegExp(productA) })
    const rowB = page.getByRole('row', { name: new RegExp(productB) })
    const search = page.getByPlaceholder('ค้นหาสินค้า/ผู้ซื้อ/หมายเหตุ')
    await expect(rowA).toBeVisible()

    await search.fill(`ข้าว ${suffix}`)
    await expect(rowA).toBeVisible()
    await expect(rowB).toHaveCount(0)

    await search.fill(`มานพ ${suffix}`)
    await expect(rowB).toBeVisible()
    await expect(rowA).toHaveCount(0)

    await search.fill(String(suffix))
    await expect(rowA).toBeVisible()
    await expect(rowB).toBeVisible()

    await pickOption(page, 'stock-export-delivery-filter', 'ยังไม่ได้รับ')
    await expect(rowB).toBeVisible()
    await expect(rowA).toHaveCount(0)

    await pickOption(page, 'stock-export-delivery-filter', 'ได้รับแล้ว')
    await expect(rowA).toBeVisible()
    await expect(rowB).toHaveCount(0)

    // ทั้งสองรายการยังไม่ออกใบเสร็จ
    await pickOption(page, 'stock-export-invoice-filter', 'ออกใบเสร็จแล้ว')
    await expect(rowA).toHaveCount(0)
    await pickOption(page, 'stock-export-invoice-filter', 'ยังไม่ออก')
    await expect(rowA).toBeVisible()
  })
})
