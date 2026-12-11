import { test } from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import { formatMoney, formatSignedMoney, moneyInputProps } from '../money'
import { writeRowsToBuffer } from '../excel'

test('formatMoney: ทศนิยม 2 ตำแหน่งเสมอ + comma', () => {
  assert.equal(formatMoney(1500), '1,500.00')
  assert.equal(formatMoney(1234.5), '1,234.50')
  assert.equal(formatMoney(0.005), '0.01')
  assert.equal(formatMoney('9000'), '9,000.00') // Prisma Decimal serialize เป็น string
  assert.equal(formatMoney(0), '0.00')
  assert.equal(formatMoney(null), '-')
  assert.equal(formatMoney(undefined, '—'), '—')
  assert.equal(formatMoney('abc'), '-')
})

test('formatSignedMoney: บวกมี +, ลบมี -, ศูนย์ไม่มีเครื่องหมาย', () => {
  assert.equal(formatSignedMoney(250), '+250.00')
  assert.equal(formatSignedMoney(-1428.5), '-1,428.50')
  assert.equal(formatSignedMoney(0), '0.00')
  assert.equal(formatSignedMoney(-0.001), '0.00') // ไม่แสดง -0.00
  assert.equal(formatSignedMoney(null), '-')
})

test('moneyInputProps.formatter: เติม .00 ตอนแสดงผล, comma เฉพาะจำนวนเต็ม', () => {
  assert.equal(moneyInputProps.formatter('5700'), '5,700.00')
  assert.equal(moneyInputProps.formatter(1234567.891), '1,234,567.89')
  assert.equal(moneyInputProps.formatter(''), '')
  // กำลังพิมพ์ → ไม่เติม .00 และไม่ใส่ comma ในส่วนทศนิยม
  assert.equal(moneyInputProps.formatter('15', { userTyping: true }), '15')
  assert.equal(moneyInputProps.formatter('1500.123', { userTyping: true }), '1,500.123')
  assert.equal(moneyInputProps.parser('1,500.00'), 1500)
  assert.equal(moneyInputProps.parser('') as unknown, '')
})

test('writeRowsToBuffer: moneyColumns ใส่ #,##0.00 เฉพาะ cell ที่เป็นตัวเลข', async () => {
  const buf = await writeRowsToBuffer(
    [
      ['ชื่อ', 'ราคา'],
      ['A', 1500],
    ],
    'x',
    { moneyColumns: [1] }
  )
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buf as unknown as ArrayBuffer)
  const ws = wb.worksheets[0]
  assert.equal(ws.getCell('B2').numFmt, '#,##0.00')
  assert.notEqual(ws.getCell('B1').numFmt, '#,##0.00') // header เป็นข้อความ
  assert.notEqual(ws.getCell('A2').numFmt, '#,##0.00')
})
