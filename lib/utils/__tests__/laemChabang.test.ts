import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isLaemChabangJob, laemChabangAddOn, nextIncomeOnLocationChange } from '../laemChabang'

test('isLaemChabangJob: รับหรือคืนที่ชื่อมีคำว่า แหลม', () => {
  assert.equal(isLaemChabangJob('B4 /แหลมฉบัง', 'SYL'), true)
  assert.equal(isLaemChabangJob('SYL', 'แหลมฉบัง'), true)
  assert.equal(isLaemChabangJob('KRC /แหลมฉบัง', 'เคอรี่ /แหลมฉบัง'), true)
  assert.equal(isLaemChabangJob('SYL', 'ลาดกระบัง'), false)
  assert.equal(isLaemChabangJob(null, undefined), false)
})

test('laemChabangAddOn: บวกครั้งเดียวต่อเที่ยว', () => {
  assert.equal(laemChabangAddOn('SYL', 'B4 /แหลมฉบัง', 1500), 1500)
  assert.equal(laemChabangAddOn('D1 /แหลมฉบัง', 'SYL', 1500), 1500)
  assert.equal(laemChabangAddOn('D1 /แหลมฉบัง', 'B4 /แหลมฉบัง', 1500), 1500)
  assert.equal(laemChabangAddOn('SYL', 'ลาดกระบัง', 1500), 0)
  assert.equal(laemChabangAddOn('SYL', 'B4 /แหลมฉบัง', 0), 0)
})

test('nextIncomeOnLocationChange: ช่องว่าง → เติมยอดอัตโนมัติ', () => {
  assert.equal(nextIncomeOnLocationChange(null, 6000, 1500, true), 7500)
  assert.equal(nextIncomeOnLocationChange(null, 6000, 1500, false), 6000)
  assert.equal(nextIncomeOnLocationChange(null, 6000, 0, true), 6000)
})

test('nextIncomeOnLocationChange: เปลี่ยนเป็น/ออกจากแหลมฉบัง ปรับยอดอัตโนมัติ', () => {
  assert.equal(nextIncomeOnLocationChange(6000, 6000, 1500, true), 7500)
  assert.equal(nextIncomeOnLocationChange(7500, 6000, 1500, false), 6000)
})

test('nextIncomeOnLocationChange: ไม่แตะยอดที่ตรงอยู่แล้ว หรือที่แก้เอง', () => {
  assert.equal(nextIncomeOnLocationChange(7500, 6000, 1500, true), null)
  assert.equal(nextIncomeOnLocationChange(6000, 6000, 1500, false), null)
  assert.equal(nextIncomeOnLocationChange(13500, 6000, 1500, true), null)
  assert.equal(nextIncomeOnLocationChange(6000, 6000, 0, true), null)
})
