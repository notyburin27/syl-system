import { test, expect, type Page } from '@playwright/test'
import { execSync } from 'child_process'
import * as dotenv from 'dotenv'
import path from 'path'

dotenv.config({ path: path.resolve(__dirname, '../../.env.test') })

// antd Select showSearch: id prop อยู่บน search input โดยตรง
// ใช้ aria-controls ที่ input มีเพื่อหา popup id แล้ว scope option locator ให้อยู่ใน popup นั้น
async function selectOption(page: Page, selectId: string, text: string) {
  const input = page.locator(`#${selectId}`)
  // click parent wrapper เพื่อเปิด dropdown
  await input.locator('..').locator('..').click()
  await input.fill(text)
  // scope option ใน popup ที่ผูกกับ select นี้ (aria-controls = "${selectId}_list")
  const popupId = `${selectId}_list`
  const dropdown = page.locator(`[id="${popupId}"]`).locator('..')
  await dropdown.locator('.ant-select-item-option-content', { hasText: text }).first().click()
}

/**
 * เลือกหลายค่าใน antd Select mode="multiple"
 *
 * dropdown ไม่ปิดหลังเลือกแต่ละค่า จึงพิมพ์ค้นหา + คลิกทีละค่าแล้วปิดด้วย Escape ตอนท้าย
 */
async function selectMultiple(page: Page, selectId: string, texts: string[]) {
  const input = page.locator(`#${selectId}`)
  await input.locator('..').locator('..').click()
  const dropdown = dropdownFor(page, selectId)
  for (const text of texts) {
    await input.fill(text)
    // ตัวเลือกจริงอยู่ใน rc-virtual-list — `#${selectId}_list` เป็น listbox ซ่อน (0x0) สำหรับ screen reader
    const option = dropdown.locator('.rc-virtual-list .ant-select-item-option').filter({ hasText: text }).first()
    await option.scrollIntoViewIfNeeded()
    await option.click()
  }
  await input.fill('')
  await page.keyboard.press('Escape')
  await expect(dropdown).toBeHidden()
}

/** dropdown ของ Select ตัวที่ระบุ — หาจาก listbox id ที่ antd ผูกไว้กับ select นั้น */
function dropdownFor(page: Page, selectId: string) {
  return page.locator('.ant-select-dropdown').filter({ has: page.locator(`[id="${selectId}_list"]`) })
}

/**
 * กดปุ่มเปิด modal แล้วรอ dialog — retry ถ้ายังไม่เปิด
 *
 * dev server hydrate ช้ากว่า SSR paint: ปุ่มโผล่บนจอแล้วแต่ onClick ยังไม่ผูก
 * คลิกครั้งแรกจึงหายไปเงียบๆ เป็นครั้งคราว (flaky)
 */
async function openModal(page: Page, testId: string) {
  const dialog = page.getByRole('dialog')
  await expect(async () => {
    await page.getByTestId(testId).click()
    await expect(dialog).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 20_000 })
  return dialog
}

async function login(page: Page) {
  await page.goto('/login')
  await page.getByPlaceholder('ชื่อผู้ใช้').fill('testadmin')
  await page.getByPlaceholder('รหัสผ่าน').fill('admin123')
  await page.getByRole('button', { name: 'เข้าสู่ระบบ' }).click()
  await expect(page).toHaveURL(/\/jobs/, { timeout: 10_000 })
}

// suffix unique ต่อ test เพื่อป้องกัน unique constraint conflict ระหว่าง test runs
async function seedRefData(page: Page, suffix: string) {
  const locGeneral = await page.request.post('/api/locations', {
    data: { name: `E2E_TEST_LOC_GENERAL_${suffix}`, type: 'general' },
  })
  if (!locGeneral.ok()) throw new Error(`seedRefData: create general location failed — ${await locGeneral.text()}`)

  const locFactory = await page.request.post('/api/locations', {
    data: { name: `E2E_TEST_LOC_FACTORY_${suffix}`, type: 'factory' },
  })
  if (!locFactory.ok()) throw new Error(`seedRefData: create factory location failed — ${await locFactory.text()}`)

  const customer = await page.request.post('/api/customers', {
    data: { name: `E2E_TEST_CUST_${suffix}` },
  })
  if (!customer.ok()) throw new Error(`seedRefData: create customer failed — ${await customer.text()}`)

  return {
    locationGeneralId: ((await locGeneral.json()) as { id: string }).id,
    locationFactoryId: ((await locFactory.json()) as { id: string }).id,
    customerId: ((await customer.json()) as { id: string }).id,
    locGeneralName: `E2E_TEST_LOC_GENERAL_${suffix}`,
    locFactoryName: `E2E_TEST_LOC_FACTORY_${suffix}`,
    customerName: `E2E_TEST_CUST_${suffix}`,
  }
}

function cleanup() {
  execSync('npx tsx e2e/scripts/cleanup-settings.ts', {
    stdio: 'inherit',
    env: { ...process.env },
    cwd: path.resolve(__dirname, '../..'),
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. ราคาน้ำมัน (FuelPriceLog)
// ─────────────────────────────────────────────────────────────────────────────
test.describe.serial('ราคาน้ำมัน — CRUD', () => {
  test.beforeEach(async ({ page }) => { await login(page) })
  test.afterEach(() => cleanup())

  test('Case 1: เพิ่มราคาน้ำมัน → แสดงในตาราง', async ({ page }) => {
    await page.goto('/jobs/settings/fuel-price')
    await expect(page.getByText('บันทึกราคาน้ำมัน')).toBeVisible()

    const dialog = await openModal(page, 'fuel-price-add-btn')

    await page.locator('#fuel-price-effective-date').fill('01/12/2099')
    await page.locator('#fuel-price-effective-date').press('Tab')

    await page.getByTestId('fuel-price-per-liter-input').click()
    await page.getByTestId('fuel-price-per-liter-input').fill('42.50')
    await page.getByTestId('fuel-price-note-input').fill('ราคาน้ำมัน E2E Test')

    await dialog.getByRole('button', { name: 'เพิ่ม' }).click()
    await expect(page.getByText('เพิ่มสำเร็จ')).toBeVisible({ timeout: 5_000 })
    await expect(dialog).not.toBeVisible()
    await expect(page.getByText('42.50')).toBeVisible({ timeout: 5_000 })
    await expect(page.getByText('ราคาน้ำมัน E2E Test')).toBeVisible()
  })

  test('Case 2: validation — ส่ง form เปล่าต้องแสดง error', async ({ page }) => {
    await page.goto('/jobs/settings/fuel-price')
    const dialog = await openModal(page, 'fuel-price-add-btn')

    await dialog.getByRole('button', { name: 'เพิ่ม' }).click()
    await expect(dialog.getByText('กรุณาเลือกวันที่')).toBeVisible({ timeout: 3_000 })
    await expect(dialog.getByText('กรุณากรอกราคาน้ำมัน')).toBeVisible()
    await expect(dialog).toBeVisible()
  })

  test('Case 3: แก้ไขราคาน้ำมัน → ค่าใหม่ปรากฏในตาราง', async ({ page }) => {
    const res = await page.request.post('/api/fuel-price-log', {
      data: { effectiveDate: '2099-12-02', pricePerLiter: 40.00, note: 'before edit' },
    })
    expect(res.ok()).toBeTruthy()
    const { id } = (await res.json()) as { id: string }

    await page.goto('/jobs/settings/fuel-price')
    await expect(page.getByText('40.00')).toBeVisible({ timeout: 5_000 })

    await page.getByTestId(`fuel-price-edit-btn-${id}`).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()

    const priceInput = page.getByTestId('fuel-price-per-liter-input')
    await priceInput.click({ clickCount: 3 })
    await priceInput.fill('45.75')

    await dialog.getByRole('button', { name: 'บันทึก' }).click()
    await expect(page.getByText('แก้ไขสำเร็จ')).toBeVisible({ timeout: 5_000 })
    await expect(page.getByText('45.75')).toBeVisible({ timeout: 5_000 })
  })

  test('Case 4: ลบราคาน้ำมัน → หายออกจากตาราง', async ({ page }) => {
    const res = await page.request.post('/api/fuel-price-log', {
      data: { effectiveDate: '2099-12-03', pricePerLiter: 99.99, note: 'delete me' },
    })
    expect(res.ok()).toBeTruthy()
    const { id } = (await res.json()) as { id: string }

    await page.goto('/jobs/settings/fuel-price')
    await expect(page.getByText('99.99')).toBeVisible({ timeout: 5_000 })

    await page.getByTestId(`fuel-price-delete-btn-${id}`).click()
    await page.getByRole('button', { name: 'ลบ' }).click()
    await expect(page.getByText('ลบสำเร็จ')).toBeVisible({ timeout: 5_000 })
    await expect(page.getByText('99.99')).not.toBeVisible({ timeout: 5_000 })
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 2. อัตราค่าคืนตู้รับตู้ (RateTransfer)
// ─────────────────────────────────────────────────────────────────────────────
test.describe.serial('อัตราค่าคืนตู้รับตู้ — CRUD', () => {
  test.beforeEach(async ({ page }) => { await login(page) })
  test.afterEach(() => cleanup())

  test('Case 1: เพิ่มอัตราค่าคืนตู้รับตู้ → แสดงในตาราง', async ({ page }) => {
    const { locGeneralName } = await seedRefData(page, test.info().testId)

    await page.goto('/jobs/settings/rates/transfer')
    await expect(page.getByRole('heading', { name: 'อัตราค่าคืนตู้รับตู้' })).toBeVisible()

    const dialog = await openModal(page, 'rate-transfer-add-btn')

    await page.locator('#rate-transfer-job-type').click()
    await page.locator('.ant-select-item-option-content', { hasText: 'ขาเข้า' }).click()

    await page.locator('#rate-transfer-size').click()
    const sizeOption = page.locator('.ant-select-item-option-content').filter({ hasText: /^20DC$/ })
    await sizeOption.scrollIntoViewIfNeeded()
    await sizeOption.click()

    await selectOption(page, 'rate-transfer-location', locGeneralName)

    await page.getByTestId('rate-transfer-pickup-fee-input').fill('1000')
    await page.getByTestId('rate-transfer-return-fee-input').fill('800')

    await dialog.getByRole('button', { name: 'เพิ่ม' }).click()
    await expect(page.getByText('เพิ่มสำเร็จ')).toBeVisible({ timeout: 5_000 })
    await expect(dialog).not.toBeVisible()
    await expect(page.getByText('1,000')).toBeVisible({ timeout: 5_000 })
  })

  test('Case 2: validation — ส่ง form เปล่าต้องแสดง error', async ({ page }) => {
    await page.goto('/jobs/settings/rates/transfer')
    const dialog = await openModal(page, 'rate-transfer-add-btn')

    await dialog.getByRole('button', { name: 'เพิ่ม' }).click()
    await expect(dialog.getByText('กรุณาเลือกลักษณะงาน')).toBeVisible({ timeout: 3_000 })
    await expect(dialog.getByText('กรุณาเลือก SIZE')).toBeVisible()
    await expect(dialog.getByText('กรุณาเลือกสถานที่')).toBeVisible()
  })

  test('Case 3: แก้ไขค่าธรรมเนียม → ค่าใหม่ปรากฏในตาราง', async ({ page }) => {
    const { locationGeneralId } = await seedRefData(page, test.info().testId)
    const res = await page.request.post('/api/rates/transfer', {
      data: { jobType: 'inbound', size: '20DC', locationId: locationGeneralId, pickupFee: 500, returnFee: 500 },
    })
    expect(res.ok()).toBeTruthy()
    const { id } = (await res.json()) as { id: string }

    await page.goto('/jobs/settings/rates/transfer')
    await page.getByTestId(`rate-transfer-edit-btn-${id}`).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()

    const pickupInput = page.getByTestId('rate-transfer-pickup-fee-input')
    await pickupInput.click({ clickCount: 3 })
    await pickupInput.fill('1500')

    await dialog.getByRole('button', { name: 'บันทึก' }).click()
    await expect(page.getByText('แก้ไขสำเร็จ')).toBeVisible({ timeout: 5_000 })
    await expect(page.getByText('1,500')).toBeVisible({ timeout: 5_000 })
  })

  test('Case 4: filter ลักษณะงาน → แสดงเฉพาะ record ที่ตรง', async ({ page }) => {
    const suffix = test.info().testId
    const { locationGeneralId } = await seedRefData(page, suffix)
    await page.request.post('/api/rates/transfer', {
      data: { jobType: 'inbound', size: '20DC', locationId: locationGeneralId, pickupFee: 100, returnFee: 100 },
    })
    // location แยกเพื่อหลีกเลี่ยง unique constraint (jobType+size+locationId)
    const loc2 = await page.request.post('/api/locations', {
      data: { name: `E2E_TEST_LOC_GENERAL2_${suffix}`, type: 'general' },
    })
    const loc2Id = ((await loc2.json()) as { id: string }).id
    await page.request.post('/api/rates/transfer', {
      data: { jobType: 'outbound', size: '20DC', locationId: loc2Id, pickupFee: 200, returnFee: 200 },
    })

    await page.goto('/jobs/settings/rates/transfer')
    await page.locator('#rate-transfer-filter-job-type').click()
    await page.locator('.ant-select-item-option-content', { hasText: 'ขาออก' }).click()

    await expect(page.getByRole('cell', { name: 'ขาออก' })).toBeVisible({ timeout: 5_000 })
    await expect(page.getByRole('cell', { name: 'ขาเข้า' })).not.toBeVisible()
  })

  test('Case 5: ลบอัตราค่าคืนตู้รับตู้ → หายออกจากตาราง', async ({ page }) => {
    const { locationGeneralId } = await seedRefData(page, test.info().testId)
    const res = await page.request.post('/api/rates/transfer', {
      data: { jobType: 'mill', size: '40DC', locationId: locationGeneralId, pickupFee: 999, returnFee: 999 },
    })
    expect(res.ok()).toBeTruthy()
    const { id } = (await res.json()) as { id: string }

    await page.goto('/jobs/settings/rates/transfer')
    await expect(page.getByText('โรงสี')).toBeVisible({ timeout: 5_000 })

    await page.getByTestId(`rate-transfer-delete-btn-${id}`).click()
    await page.getByRole('button', { name: 'ลบ' }).click()
    await expect(page.getByText('ลบสำเร็จ')).toBeVisible({ timeout: 5_000 })
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 3. อัตราค่าขนส่ง (RateIncome)
// ─────────────────────────────────────────────────────────────────────────────
test.describe.serial('อัตราค่าขนส่ง — CRUD', () => {
  test.beforeEach(async ({ page }) => { await login(page) })
  test.afterEach(() => cleanup())

  test('Case 1: เพิ่มอัตราค่าขนส่ง → แสดงในตาราง', async ({ page }) => {
    const { locFactoryName, customerName } = await seedRefData(page, test.info().testId)

    await page.goto('/jobs/settings/rates/income')
    await expect(page.getByRole('heading', { name: 'อัตราค่าขนส่ง' })).toBeVisible()

    const dialog = await openModal(page, 'rate-income-add-btn')

    await page.locator('#rate-income-job-type').click()
    await page.locator('.ant-select-item-option-content', { hasText: 'ขาเข้า' }).click()

    await page.locator('#rate-income-size').click()
    const sizeOption = page.locator('.ant-select-item-option-content').filter({ hasText: /^20DC$/ })
    await sizeOption.scrollIntoViewIfNeeded()
    await sizeOption.click()

    await selectOption(page, 'rate-income-factory', locFactoryName)
    await selectOption(page, 'rate-income-customer', customerName)

    await page.getByTestId('rate-income-amount-input').fill('15000')

    await dialog.getByRole('button', { name: 'เพิ่ม' }).click()
    await expect(page.getByText('เพิ่มสำเร็จ')).toBeVisible({ timeout: 5_000 })
    await expect(dialog).not.toBeVisible()
    await expect(page.getByText('15,000')).toBeVisible({ timeout: 5_000 })
  })

  test('Case 2: validation — ส่ง form เปล่าต้องแสดง error', async ({ page }) => {
    await page.goto('/jobs/settings/rates/income')
    const dialog = await openModal(page, 'rate-income-add-btn')

    await dialog.getByRole('button', { name: 'เพิ่ม' }).click()
    await expect(dialog.getByText('กรุณาเลือกลักษณะงาน')).toBeVisible({ timeout: 3_000 })
    await expect(dialog.getByText('กรุณาเลือก SIZE')).toBeVisible()
    await expect(dialog.getByText('กรุณาเลือกโรงงาน')).toBeVisible()
    await expect(dialog.getByText('กรุณาเลือกลูกค้า')).toBeVisible()
  })

  test('Case 3: แก้ไขค่าขนส่ง → ค่าใหม่ปรากฏในตาราง', async ({ page }) => {
    const { locationFactoryId, customerId } = await seedRefData(page, test.info().testId)
    const res = await page.request.post('/api/rates/income', {
      data: { jobType: 'inbound', size: '20DC', factoryLocationId: locationFactoryId, customerId, income: 10000 },
    })
    expect(res.ok()).toBeTruthy()
    const { id } = (await res.json()) as { id: string }

    await page.goto('/jobs/settings/rates/income')
    await expect(page.getByText('10,000')).toBeVisible({ timeout: 5_000 })

    await page.getByTestId(`rate-income-edit-btn-${id}`).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()

    const incomeInput = page.getByTestId('rate-income-amount-input')
    await incomeInput.click({ clickCount: 3 })
    await incomeInput.fill('12000')

    await dialog.getByRole('button', { name: 'บันทึก' }).click()
    await expect(page.getByText('แก้ไขสำเร็จ')).toBeVisible({ timeout: 5_000 })
    await expect(page.getByText('12,000')).toBeVisible({ timeout: 5_000 })
  })

  test('Case 4: อัปโหลด Excel ช่วงราคาน้ำมัน → surcharge ปรากฏใน modal ช่วงราคา', async ({ page }) => {
    const { locationFactoryId, customerId } = await seedRefData(page, test.info().testId)
    const res = await page.request.post('/api/rates/income', {
      data: { jobType: 'inbound', size: '20DC', factoryLocationId: locationFactoryId, customerId, income: 8000 },
    })
    expect(res.ok()).toBeTruthy()
    const { id } = (await res.json()) as { id: string }

    // surcharge แก้ผ่าน Upload Excel เท่านั้น — สร้างไฟล์จาก endpoint template แล้วอัปโหลดกลับ
    const templateRes = await page.request.get('/api/rates/income/fuel-table/export?template=1')
    expect(templateRes.ok()).toBeTruthy()
    const templateXlsx = await templateRes.body()

    const importRes = await page.request.post('/api/rates/income/fuel-table/import', {
      multipart: {
        customerId,
        factoryLocationId: locationFactoryId,
        file: { name: 'fuel-rates.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: templateXlsx },
      },
    })
    expect(importRes.ok()).toBeTruthy()

    await page.goto('/jobs/settings/rates/income')
    await expect(page.getByText('10,000')).toBeVisible({ timeout: 5_000 })

    // เปิด modal ดูช่วงราคาของอัตรา "ขาเข้า / 20DC" ที่ import มา
    await page.getByTestId(`rate-income-fuel-view-btn-${id}`).first().click()
    const surchargeModal = page.getByRole('dialog')
    await expect(surchargeModal.getByText('ช่วงราคาน้ำมัน', { exact: true })).toBeVisible()
    await expect(surchargeModal.getByText('30.00-34.99')).toBeVisible({ timeout: 5_000 })
    await expect(surchargeModal.getByText('35.00-39.99')).toBeVisible()

    // แก้ใน modal: เพิ่มช่วงถัดไป (ระบบเติม 40.00-44.99 / 11,000 ให้) + แก้ราคาแถวแรก
    await surchargeModal.getByTestId('fuel-edit-btn').click()
    await surchargeModal.getByTestId('fuel-edit-add').click()
    await expect(surchargeModal.getByTestId('fuel-edit-min').nth(2)).toHaveValue('40.00')
    await expect(surchargeModal.getByTestId('fuel-edit-max').nth(2)).toHaveValue('44.99')
    await expect(surchargeModal.getByTestId('fuel-edit-price').nth(2)).toHaveValue('11,000.00')

    // ทับกัน → บันทึกไม่ได้
    const newMin = surchargeModal.getByTestId('fuel-edit-min').nth(2)
    await newMin.fill('39')
    await expect(surchargeModal.getByRole('alert')).toContainText('ทับกับ')
    await expect(surchargeModal.getByTestId('fuel-edit-save')).toBeDisabled()
    await newMin.fill('40')

    const firstPrice = surchargeModal.getByTestId('fuel-edit-price').first()
    await firstPrice.fill('9800')
    await surchargeModal.getByTestId('fuel-edit-save').click()
    await expect(page.getByText('บันทึกช่วงราคาน้ำมันแล้ว')).toBeVisible({ timeout: 5_000 })

    await expect(surchargeModal.getByText('40.00-44.99')).toBeVisible()
    await expect(surchargeModal.getByText('11,000')).toBeVisible()
    await expect(surchargeModal.getByText('9,800')).toBeVisible()
  })

  test('Case 5: ลบอัตราค่าขนส่ง → หายออกจากตาราง', async ({ page }) => {
    const { locationFactoryId, customerId } = await seedRefData(page, test.info().testId)
    const res = await page.request.post('/api/rates/income', {
      data: { jobType: 'towing', size: '20DC', factoryLocationId: locationFactoryId, customerId, income: 5000 },
    })
    expect(res.ok()).toBeTruthy()
    const { id } = (await res.json()) as { id: string }

    await page.goto('/jobs/settings/rates/income')
    await expect(page.getByText('5,000')).toBeVisible({ timeout: 5_000 })

    await page.getByTestId(`rate-income-delete-btn-${id}`).click()
    await page.getByRole('button', { name: 'ลบ' }).click()
    await expect(page.getByText('ลบสำเร็จ')).toBeVisible({ timeout: 5_000 })
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 4. อัตราค่าเที่ยวคนขับ (RateDriverWage)
// ─────────────────────────────────────────────────────────────────────────────
test.describe.serial('อัตราค่าเที่ยวคนขับ — CRUD', () => {
  test.beforeEach(async ({ page }) => { await login(page) })
  test.afterEach(() => cleanup())

  test('Case 1: เพิ่มค่าเที่ยว (ขาเข้า + โรงงาน) → แสดงในตาราง', async ({ page }) => {
    const { locFactoryName } = await seedRefData(page, test.info().testId)

    await page.goto('/jobs/settings/rates/driver-wage')
    await expect(page.getByRole('heading', { name: 'อัตราค่าเที่ยวคนขับ' })).toBeVisible()

    const dialog = await openModal(page, 'rate-driver-wage-add-btn')

    await selectMultiple(page, 'rate-driver-wage-job-type', ['ขาเข้า'])
    await selectMultiple(page, 'rate-driver-wage-size', ['20DC'])
    await selectMultiple(page, 'rate-driver-wage-factory', [locFactoryName])

    await page.getByTestId('rate-driver-wage-amount-input').fill('2500')

    await dialog.getByRole('button', { name: 'เพิ่ม' }).click()
    await expect(page.getByText('เพิ่มสำเร็จ 1 รายการ')).toBeVisible({ timeout: 5_000 })
    await expect(dialog).not.toBeVisible()
    await expect(page.getByText('2,500')).toBeVisible({ timeout: 5_000 })
  })

  test('Case 1b: ทอยตู้ไม่ต้องเลือกโรงงาน → เพิ่มได้โดยไม่ติด validation', async ({ page }) => {
    await seedRefData(page, test.info().testId)

    await page.goto('/jobs/settings/rates/driver-wage')
    await expect(page.getByRole('heading', { name: 'อัตราค่าเที่ยวคนขับ' })).toBeVisible()

    const dialog = await openModal(page, 'rate-driver-wage-add-btn')

    await selectMultiple(page, 'rate-driver-wage-job-type', ['ทอยตู้'])
    await selectMultiple(page, 'rate-driver-wage-size', ['40FL'])

    // เลือกทอยตู้อย่างเดียว → ช่องโรงงานต้องถูก disable และไม่บังคับกรอก
    await expect(dialog.getByText('ทอยตู้ไม่ต้องระบุโรงงาน')).toBeVisible()

    await page.getByTestId('rate-driver-wage-amount-input').fill('1750')

    await dialog.getByRole('button', { name: 'เพิ่ม' }).click()
    await expect(page.getByText('เพิ่มสำเร็จ 1 รายการ')).toBeVisible({ timeout: 5_000 })
    await expect(dialog).not.toBeVisible()
    await expect(page.getByText('กรุณาเลือกโรงงาน')).not.toBeVisible()
    await expect(page.getByText('1,750')).toBeVisible({ timeout: 5_000 })
  })

  test('Case 2: เลือกหลายลักษณะงาน x หลาย SIZE → เพิ่มครบทุก combination', async ({ page }) => {
    const { locFactoryName } = await seedRefData(page, test.info().testId)

    await page.goto('/jobs/settings/rates/driver-wage')
    await expect(page.getByRole('heading', { name: 'อัตราค่าเที่ยวคนขับ' })).toBeVisible({ timeout: 10_000 })
    const dialog = await openModal(page, 'rate-driver-wage-add-btn')

    // 2 ลักษณะงาน x 2 SIZE x 1 โรงงาน = 4 รายการ
    await selectMultiple(page, 'rate-driver-wage-job-type', ['ขาเข้า', 'ขาออก'])
    await selectMultiple(page, 'rate-driver-wage-size', ['20DC', '40DC'])
    await selectMultiple(page, 'rate-driver-wage-factory', [locFactoryName])

    await expect(dialog.getByText('จะเพิ่มทั้งหมด 4 รายการ')).toBeVisible()

    await page.getByTestId('rate-driver-wage-amount-input').fill('1800')
    await dialog.getByRole('button', { name: 'เพิ่ม' }).click()

    await expect(page.getByText('เพิ่มสำเร็จ 4 รายการ')).toBeVisible({ timeout: 10_000 })
    await expect(dialog).not.toBeVisible()
    await expect(page.getByRole('cell', { name: '1,800' })).toHaveCount(4, { timeout: 5_000 })
  })

  test('Case 2b: combination ที่มีอยู่แล้วต้องถูกข้าม + สรุปผล', async ({ page }) => {
    const { locFactoryName, locationFactoryId } = await seedRefData(page, test.info().testId)
    const seeded = await page.request.post('/api/rates/driver-wage', {
      data: { jobType: 'inbound', size: '20DC', factoryLocationId: locationFactoryId, driverWage: 999 },
    })
    expect(seeded.ok()).toBeTruthy()

    await page.goto('/jobs/settings/rates/driver-wage')
    await expect(page.getByRole('heading', { name: 'อัตราค่าเที่ยวคนขับ' })).toBeVisible({ timeout: 10_000 })
    const dialog = await openModal(page, 'rate-driver-wage-add-btn')

    // ขาเข้า/20DC ซ้ำกับที่ seed ไว้ — อีก 1 รายการต้องเพิ่มได้
    await selectMultiple(page, 'rate-driver-wage-job-type', ['ขาเข้า'])
    await selectMultiple(page, 'rate-driver-wage-size', ['20DC', '40DC'])
    await selectMultiple(page, 'rate-driver-wage-factory', [locFactoryName])

    await page.getByTestId('rate-driver-wage-amount-input').fill('2222')
    await dialog.getByRole('button', { name: 'เพิ่ม' }).click()

    await expect(page.getByText('เพิ่มสำเร็จ 1 รายการ, ข้าม 1 รายการที่มีอยู่แล้ว')).toBeVisible({ timeout: 10_000 })
    await expect(page.getByText('2,222')).toBeVisible({ timeout: 5_000 })
    await expect(page.getByText('999')).toBeVisible()
  })

  test('Case 3: validation — ส่ง form เปล่าต้องแสดง error', async ({ page }) => {
    await page.goto('/jobs/settings/rates/driver-wage')
    await expect(page.getByRole('heading', { name: 'อัตราค่าเที่ยวคนขับ' })).toBeVisible({ timeout: 10_000 })
    const dialog = await openModal(page, 'rate-driver-wage-add-btn')

    await dialog.getByRole('button', { name: 'เพิ่ม' }).click()
    await expect(dialog.getByText('กรุณาเลือกลักษณะงาน')).toBeVisible({ timeout: 3_000 })
    await expect(dialog.getByText('กรุณาเลือก SIZE')).toBeVisible()
    await expect(dialog.getByText('กรุณาเลือกโรงงาน')).toBeVisible()
  })

  test('Case 4: "เบิกล่วงหน้า" กับ "ไม่มีงาน" ต้องไม่อยู่ใน dropdown ลักษณะงาน', async ({ page }) => {
    await page.goto('/jobs/settings/rates/driver-wage')
    await expect(page.getByRole('heading', { name: 'อัตราค่าเที่ยวคนขับ' })).toBeVisible({ timeout: 10_000 })
    await openModal(page, 'rate-driver-wage-add-btn')

    await page.locator('#rate-driver-wage-job-type').locator('..').locator('..').click()
    const options = dropdownFor(page, 'rate-driver-wage-job-type').locator('.rc-virtual-list .ant-select-item-option')
    await expect(options.filter({ hasText: 'ขาเข้า' })).toBeVisible()
    await expect(options.filter({ hasText: 'เบิกล่วงหน้า' })).toHaveCount(0)
    await expect(options.filter({ hasText: 'ไม่มีงาน' })).toHaveCount(0)
  })

  test('Case 5: แก้ไขค่าเที่ยว → ค่าใหม่ปรากฏในตาราง', async ({ page }) => {
    const { locationFactoryId } = await seedRefData(page, test.info().testId)
    const res = await page.request.post('/api/rates/driver-wage', {
      data: { jobType: 'inbound', size: '20DC', factoryLocationId: locationFactoryId, driverWage: 2000 },
    })
    expect(res.ok()).toBeTruthy()
    const { id } = (await res.json()) as { id: string }

    await page.goto('/jobs/settings/rates/driver-wage')
    await expect(page.getByText('2,000')).toBeVisible({ timeout: 5_000 })

    await page.getByTestId(`rate-driver-wage-edit-btn-${id}`).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()

    const wageInput = page.getByTestId('rate-driver-wage-amount-input')
    await wageInput.click({ clickCount: 3 })
    await wageInput.fill('3000')

    await dialog.getByRole('button', { name: 'บันทึก' }).click()
    await expect(page.getByText('แก้ไขสำเร็จ')).toBeVisible({ timeout: 5_000 })
    await expect(page.getByText('3,000')).toBeVisible({ timeout: 5_000 })
  })

  test('Case 6: ลบค่าเที่ยว → หายออกจากตาราง', async ({ page }) => {
    const { locationFactoryId } = await seedRefData(page, test.info().testId)
    const res = await page.request.post('/api/rates/driver-wage', {
      data: { jobType: 'mill', size: '40DC', factoryLocationId: locationFactoryId, driverWage: 1111 },
    })
    expect(res.ok()).toBeTruthy()
    const { id } = (await res.json()) as { id: string }

    await page.goto('/jobs/settings/rates/driver-wage')
    await expect(page.getByText('1,111')).toBeVisible({ timeout: 5_000 })

    await page.getByTestId(`rate-driver-wage-delete-btn-${id}`).click()
    await page.getByRole('button', { name: 'ลบ' }).click()
    await expect(page.getByText('ลบสำเร็จ')).toBeVisible({ timeout: 5_000 })
    await expect(page.getByText('1,111')).not.toBeVisible({ timeout: 5_000 })
  })

  test('Case 7: SIZE dropdown แสดงทุกตัวเลือกไม่ขึ้นกับลักษณะงานที่เลือก', async ({ page }) => {
    await page.goto('/jobs/settings/rates/driver-wage')
    await expect(page.getByRole('heading', { name: 'อัตราค่าเที่ยวคนขับ' })).toBeVisible({ timeout: 10_000 })
    await openModal(page, 'rate-driver-wage-add-btn')

    await selectMultiple(page, 'rate-driver-wage-job-type', ['พื้นเรียบ'])

    const sizeInput = page.locator('#rate-driver-wage-size')
    await sizeInput.locator('..').locator('..').click()
    const options = dropdownFor(page, 'rate-driver-wage-size').locator('.rc-virtual-list .ant-select-item-option')
    await expect(options.filter({ hasText: /^20DC$/ })).toBeVisible()

    // truck อยู่ท้าย virtual list ที่ยังไม่ render — ค้นหาแทนการ scroll
    await sizeInput.fill('truck')
    await expect(options.filter({ hasText: 'truck' })).toBeVisible()
  })
})
