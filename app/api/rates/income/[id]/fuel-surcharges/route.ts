import { NextResponse } from "next/server";
import { requireApiRoles } from "@/lib/utils/roleGuard";
import { RATE_ROLES } from "@/lib/settingsNav";
import { prisma } from "@/lib/prisma";
import { checkFuelTableEdits, toStoredFuelRanges, type FuelTableEditRow } from "@/lib/utils/fuelRateExcel";
import { buildIncomeRateData } from "@/lib/utils/missingRates";

/**
 * แทนที่ตารางช่วงราคาน้ำมันของอัตราค่าขนส่งทั้งชุด (แก้จาก modal ช่วงราคาน้ำมัน)
 * body: { rows: { min, max, price }[] } — max แบบแสดงผล (รวมขอบ)
 * ราคาฐาน = ราคาของช่วงน้ำมันต่ำสุด เหมือนตอน Import Excel
 * ไม่แตะค่าขนส่งของงานที่กรอกไปแล้ว — งานที่ยังว่างใช้ปุ่มดึงข้อมูล
 */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireApiRoles(RATE_ROLES);
  if (denied) return denied;

  try {
    const { id } = await params;
    const body = (await req.json()) as { rows?: FuelTableEditRow[] };
    const rows = Array.isArray(body.rows) ? body.rows : [];
    const typed = rows.every(
      (r) => [r?.min, r?.max, r?.price].every((v) => v === null || (typeof v === "number" && Number.isFinite(v)))
    );
    if (!typed) return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });
    const { error } = checkFuelTableEdits(rows);
    if (error) return NextResponse.json({ error }, { status: 400 });

    const ranges = toStoredFuelRanges(rows);
    const { income, surcharges } = buildIncomeRateData(ranges, ranges[0].price);

    const rate = await prisma.$transaction(async (tx) => {
      const existing = await tx.rateIncome.findUnique({ where: { id }, select: { id: true } });
      if (!existing) return null;
      await tx.rateIncomeFuelSurcharge.deleteMany({ where: { rateIncomeId: id } });
      return tx.rateIncome.update({
        where: { id },
        data: { income, fuelSurcharges: { create: surcharges } },
        include: { fuelSurcharges: { orderBy: { fuelPriceMin: "asc" } } },
      });
    });
    if (!rate) return NextResponse.json({ error: "ไม่พบอัตราค่าขนส่งนี้" }, { status: 404 });
    return NextResponse.json(rate);
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "เกิดข้อผิดพลาด" }, { status: 500 });
  }
}
