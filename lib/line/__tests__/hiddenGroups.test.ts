import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ADMIN_ONLY_GROUP_IDS, lineGroupFilter } from '../hiddenGroups'

const HIDDEN = ADMIN_ONLY_GROUP_IDS[0]

test('ADMIN เห็นทุกกลุ่ม รวมกลุ่มที่ซ่อน', () => {
  assert.equal(lineGroupFilter('ADMIN', null), undefined)
  assert.equal(lineGroupFilter('ADMIN', HIDDEN), HIDDEN)
  assert.equal(lineGroupFilter('ADMIN', 'Cabc'), 'Cabc')
})

test('role อื่นไม่เห็นกลุ่มที่ซ่อน', () => {
  for (const role of ['MANAGER', 'SENIOR_STAFF', 'STAFF', 'LINE_VIEWER', undefined]) {
    assert.deepEqual(lineGroupFilter(role, null), { notIn: [...ADMIN_ONLY_GROUP_IDS] }, String(role))
    assert.equal(lineGroupFilter(role, HIDDEN), null, String(role))
    assert.equal(lineGroupFilter(role, 'Cabc'), 'Cabc', String(role))
  }
})
