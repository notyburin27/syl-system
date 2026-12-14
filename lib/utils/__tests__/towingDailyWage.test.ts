import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  computeTowingWages,
  towingWageUpdates,
  TOWING_WAGE_SINGLE,
  TOWING_WAGE_MULTI,
  type DayJob,
} from '../towingDailyWage'

let seq = 0
const job = (over: Partial<DayJob> = {}): DayJob => ({
  id: `j${++seq}`,
  jobType: 'towing',
  isCancelled: false,
  clearStatus: false,
  isTowingAbsorbed: false,
  isPairSecondary: false,
  driverWage: null,
  ...over,
})
const run = (over: Partial<DayJob> = {}) => job({ jobType: 'outbound', ...over })

test('ค่าคงที่ 100 / 150', () => {
  assert.equal(TOWING_WAGE_SINGLE, 100)
  assert.equal(TOWING_WAGE_MULTI, 150)
})

test('มีงานวิ่ง + ทอย 1 เที่ยว → 100', () => {
  const t = job()
  const m = computeTowingWages([run(), t])
  assert.deepEqual([...m], [[t.id, 100]])
})

test('มีงานวิ่ง + ทอย 2 เที่ยว → ทั้งสองใบ 150', () => {
  const t1 = job()
  const t2 = job()
  const m = computeTowingWages([run(), t1, t2])
  assert.equal(m.get(t1.id), 150)
  assert.equal(m.get(t2.id), 150)
})

test('ไม่มีงานวิ่ง + ทอย 1 เที่ยว → 150', () => {
  const t = job()
  assert.equal(computeTowingWages([t]).get(t.id), 150)
})

test('flatbed และ mill นับเป็นงานวิ่ง', () => {
  for (const jobType of ['flatbed', 'mill', 'inbound', 'outbound']) {
    const t = job()
    assert.equal(computeTowingWages([job({ jobType }), t]).get(t.id), 100, jobType)
  }
})

test('towingHeavy ไม่นับเป็นงานและไม่ได้ค่าจากกฎ', () => {
  const h = job({ jobType: 'towingHeavy' })
  const t = job()
  const m = computeTowingWages([h, t])
  assert.equal(m.get(t.id), 150)
  assert.equal(m.has(h.id), false)
})

test('advance/noJob ไม่นับเป็นงาน', () => {
  const t = job()
  const m = computeTowingWages([job({ jobType: 'advance' }), job({ jobType: 'noJob' }), t])
  assert.equal(m.get(t.id), 150)
})

test('งานวิ่งที่ยกเลิกไม่นับเป็นงาน', () => {
  const t = job()
  assert.equal(computeTowingWages([run({ isCancelled: true }), t]).get(t.id), 150)
})

test('ทอยที่ยกเลิกไม่นับเป็นเที่ยวและไม่อยู่ใน map', () => {
  const c = job({ isCancelled: true })
  const t = job()
  const m = computeTowingWages([run(), c, t])
  assert.equal(m.get(t.id), 100)
  assert.equal(m.has(c.id), false)
})

test('ใบที่ถูกดูดซับไม่นับเป็นเที่ยว', () => {
  const a = job({ isTowingAbsorbed: true })
  const t = job()
  const m = computeTowingWages([run(), a, t])
  assert.equal(m.get(t.id), 100)
  assert.equal(m.has(a.id), false)
})

test('ใบรองของคู่ไม่นับ — คู่ 2x20 นับ 1 เที่ยว', () => {
  const p = job()
  const s = job({ isPairSecondary: true })
  const m = computeTowingWages([run(), p, s])
  assert.equal(m.get(p.id), 100)
  assert.equal(m.has(s.id), false)
})

test('ใบเคลียร์แล้วนับแต่ไม่อยู่ใน updates', () => {
  const cleared = job({ clearStatus: true, driverWage: 100 })
  const t = job()
  assert.deepEqual(towingWageUpdates([run(), cleared, t]), [{ id: t.id, driverWage: 150 }])
})

test('updates ข้ามใบที่ค่าเท่าเดิม', () => {
  assert.deepEqual(towingWageUpdates([run(), job({ driverWage: 100 })]), [])
})

test('updates ทับค่าที่แก้มือ', () => {
  const t = job({ driverWage: 150 })
  assert.deepEqual(towingWageUpdates([run(), t]), [{ id: t.id, driverWage: 100 }])
})

test('วันไม่มีทอย → map ว่าง', () => {
  assert.equal(computeTowingWages([run(), job({ jobType: 'towingHeavy' })]).size, 0)
})
