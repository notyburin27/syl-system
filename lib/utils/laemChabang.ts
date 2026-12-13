// ค่าเพิ่มแหลมฉบัง (ตั้งต่อลูกค้า) — pure logic ใช้ได้ทั้ง server และ client
import { isLaemChabangName } from '@/lib/utils/fuelSegments'

const round2 = (n: number) => Math.round(n * 100) / 100

/** งานผ่านแหลมฉบัง = สถานที่รับตู้หรือคืนตู้ชื่อมีคำว่า "แหลม" */
export function isLaemChabangJob(pickupName?: string | null, returnName?: string | null): boolean {
  return isLaemChabangName(pickupName) || isLaemChabangName(returnName)
}

/** ยอดที่ต้องบวกเข้าค่าขนส่ง — บวกครั้งเดียวต่อเที่ยวแม้ทั้งรับและคืนที่แหลมฉบัง */
export function laemChabangAddOn(
  pickupName: string | null | undefined,
  returnName: string | null | undefined,
  customerSurcharge: number,
): number {
  return customerSurcharge > 0 && isLaemChabangJob(pickupName, returnName) ? customerSurcharge : 0
}

/**
 * ฟอร์มงาน: ค่าขนส่งที่ควรตั้งหลังเปลี่ยนข้อมูล — null = ไม่แตะ
 * ช่องว่าง → เติมยอดอัตโนมัติ; มียอดอยู่แล้วปรับเฉพาะเมื่อยอดนั้นเป็นยอดอัตโนมัติของอีกสถานะ
 * (ยังไม่บวก ↔ บวกแหลมฉบังแล้ว) ยอดที่ผู้ใช้แก้เองไม่ถูกทับ
 */
export function nextIncomeOnLocationChange(
  current: number | null,
  autoBase: number,
  customerSurcharge: number,
  isLcb: boolean,
): number | null {
  const withAddOn = round2(autoBase + customerSurcharge)
  if (current === null) return isLcb ? withAddOn : autoBase
  if (customerSurcharge <= 0) return null
  const cur = round2(current)
  if (isLcb && cur === round2(autoBase)) return withAddOn
  if (!isLcb && cur === withAddOn) return autoBase
  return null
}
