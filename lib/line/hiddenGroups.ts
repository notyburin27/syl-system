// กลุ่ม LINE ที่ซ่อนจากทุก role ยกเว้น ADMIN (hardcode ตาม groupId ของ LINE)
export const ADMIN_ONLY_GROUP_IDS: readonly string[] = [
  'Cbb4c72196f2331cac7105d6d2a4231cc', // เจ้ป๊อป - ลุงสุเมษ
]

/**
 * เงื่อนไข groupId สำหรับ prisma.lineImage ตาม role
 * - ADMIN: เห็นทุกกลุ่ม (กรองตาม group ที่ขอถ้ามี)
 * - role อื่น: ตัดกลุ่มที่ซ่อนออก; ถ้าขอกลุ่มที่ซ่อนตรงๆ → null (ให้คืนผลว่าง)
 */
export function lineGroupFilter(
  role: string | undefined,
  group: string | null,
): string | { notIn: string[] } | undefined | null {
  if (role === 'ADMIN') return group ?? undefined
  if (group) return ADMIN_ONLY_GROUP_IDS.includes(group) ? null : group
  return { notIn: [...ADMIN_ONLY_GROUP_IDS] }
}
