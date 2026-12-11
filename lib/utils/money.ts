/** รูปแบบราคา/ยอดเงิน — ทศนิยม 2 ตำแหน่งเสมอ (100 → 100.00) ทั้งหน้าจอและไฟล์ Excel */

/** number format ของ Excel สำหรับคอลัมน์เงิน */
export const MONEY_FMT = '#,##0.00'

/** 1234.5 → "1,234.50" — ค่าว่าง/ไม่ใช่ตัวเลขคืน `empty` (Prisma Decimal ที่ serialize เป็น string ใช้ได้) */
export function formatMoney(v: number | string | null | undefined, empty = '-'): string {
  if (v == null || v === '') return empty
  const n = Number(v)
  if (Number.isNaN(n)) return empty
  return n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** ยอดที่มีเครื่องหมาย: +1,234.50 / -1,234.50 / 0.00 */
export function formatSignedMoney(v: number | null | undefined, empty = '-'): string {
  if (v == null) return empty
  const r = Math.round(v * 100) / 100
  return r > 0 ? `+${formatMoney(r)}` : formatMoney(r === 0 ? 0 : r)
}

/** ใส่ comma เฉพาะส่วนจำนวนเต็ม (กันส่วนทศนิยมโดนใส่ comma ระหว่างพิมพ์) */
const groupThousands = (v: string | number | undefined) => {
  const [int, dec] = `${v ?? ''}`.split('.')
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return dec === undefined ? grouped : `${grouped}.${dec}`
}

/**
 * formatter ของช่องกรอกราคา — rc-input-number ไม่เติมทศนิยมตาม precision เมื่อมี formatter เอง
 * จึงเติม .00 ที่นี่ (ยกเว้นตอนกำลังพิมพ์ ไม่งั้นพิมพ์ "15" แล้วกลายเป็น "15.00" ทันที)
 */
const formatMoneyInput = (v: string | number | undefined, info?: { userTyping: boolean }) => {
  const s = `${v ?? ''}`
  if (info?.userTyping || s.trim() === '' || Number.isNaN(Number(s))) return groupThousands(s)
  return groupThousands(Number(s).toFixed(2))
}

/** props ของ antd InputNumber สำหรับช่องกรอกราคา: 1,500.00 */
export const moneyInputProps = {
  min: 0,
  precision: 2,
  formatter: formatMoneyInput,
  // ช่องว่างต้องคืน '' (rc-input-number มองเป็นค่าว่าง → onChange(null)); Number('') = 0 จะกลายเป็นราคา 0
  parser: (v: string | undefined) => {
    const t = (v ?? '').replace(/,/g, '').trim()
    return (t === '' ? '' : Number(t)) as unknown as number
  },
}
