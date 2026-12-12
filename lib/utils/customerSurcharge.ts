// ตรวจค่าเพิ่มแหลมฉบังที่ส่งมากับ POST/PATCH ลูกค้า — server only
import { RATE_ROLES } from "@/lib/settingsNav";

export type SurchargeInput =
  | { ok: true; value: number | undefined }
  | { ok: false; status: number; error: string };

/** undefined = ไม่ได้ส่งมา (ไม่แก้); แก้ได้เฉพาะ ADMIN/MANAGER และต้องเป็นตัวเลข >= 0 */
export function parseLaemChabangSurcharge(raw: unknown, role: string | undefined): SurchargeInput {
  if (raw === undefined) return { ok: true, value: undefined };
  if (!role || !RATE_ROLES.includes(role)) {
    return { ok: false, status: 403, error: "ไม่มีสิทธิ์แก้ไขค่าเพิ่มแหลมฉบัง" };
  }
  const n = raw === null || raw === "" ? 0 : Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    return { ok: false, status: 400, error: "ค่าเพิ่มแหลมฉบังต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป" };
  }
  return { ok: true, value: Math.round(n * 100) / 100 };
}
