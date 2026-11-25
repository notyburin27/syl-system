import { test, expect, type Page } from '@playwright/test'
import { login } from '../renewals/helpers'

const HIDDEN_GROUP = 'Cbb4c72196f2331cac7105d6d2a4231cc'
const VISIBLE_GROUP = 'Ce2e-visible-group'
const RANGE = 'dateFrom=2026-01-15&dateTo=2026-01-15'

async function getJson<T>(page: Page, url: string): Promise<T> {
  const res = await page.request.get(url)
  expect(res.status(), url).toBe(200)
  return (await res.json()) as T
}

async function groupIds(page: Page) {
  return (await getJson<{ groupId: string }[]>(page, '/api/line/groups')).map((g) => g.groupId)
}

test.describe('สิทธิ์รูปภาพ LINE', () => {
  test('LINE_VIEWER: login แล้วอยู่ /line-images และเห็นเมนูเดียว', async ({ page }) => {
    await login(page, 'testlineviewer', /\/line-images/)
    const sider = page.locator('.ant-layout-sider')
    await expect(sider.getByText('รูปภาพ LINE')).toBeVisible()
    await expect(sider.locator('.ant-menu-item, .ant-menu-submenu')).toHaveCount(1)
  })

  test('LINE_VIEWER: เปิดหน้าอื่นตรงๆ ถูกพากลับ /line-images และ API อื่นได้ 403', async ({ page }) => {
    await login(page, 'testlineviewer', /\/line-images/)
    for (const path of ['/jobs', '/work-orders', '/renewals', '/admin/users']) {
      await page.goto(path)
      await expect(page).toHaveURL(/\/line-images$/)
    }
    expect((await page.request.get('/api/drivers')).status()).toBe(403)
  })

  test('role ที่ไม่ใช่ ADMIN ไม่เห็นกลุ่มที่ซ่อน', async ({ page }) => {
    await login(page, 'testlineviewer', /\/line-images/)
    const ids = await groupIds(page)
    expect(ids).toContain(VISIBLE_GROUP)
    expect(ids).not.toContain(HIDDEN_GROUP)

    const all = await getJson<{ groupId: string }[]>(page, `/api/line/images?${RANGE}`)
    expect(all.some((i) => i.groupId === VISIBLE_GROUP)).toBe(true)
    expect(all.some((i) => i.groupId === HIDDEN_GROUP)).toBe(false)

    // ขอกลุ่มที่ซ่อนตรงๆ ก็ได้ผลว่าง
    expect(await getJson(page, `/api/line/images?${RANGE}&group=${HIDDEN_GROUP}`)).toEqual([])
    expect(await getJson(page, `/api/line/senders?group=${HIDDEN_GROUP}`)).toEqual([])
    const senders = await getJson<{ senderId: string }[]>(page, '/api/line/senders')
    expect(senders.map((s) => s.senderId)).not.toContain('Ue2e-b')
  })

  test('MANAGER ก็ไม่เห็นกลุ่มที่ซ่อน', async ({ page }) => {
    await login(page, 'testmanager', /\/jobs/)
    expect(await groupIds(page)).not.toContain(HIDDEN_GROUP)
  })

  test('ADMIN เห็นกลุ่มที่ซ่อน', async ({ page }) => {
    await login(page, 'testadmin', /\/jobs/)
    expect(await groupIds(page)).toContain(HIDDEN_GROUP)
    const hidden = await getJson<unknown[]>(page, `/api/line/images?${RANGE}&group=${HIDDEN_GROUP}`)
    expect(hidden.length).toBeGreaterThan(0)
  })
})
