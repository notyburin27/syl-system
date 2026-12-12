import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isLaemChabangJob } from "@/lib/utils/laemChabang";

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { jobType, size, factoryLocationId, customerId, jobDate, pickupLocationId, returnLocationId } = body;

    if (!jobType || !size || !factoryLocationId || !customerId) {
      return NextResponse.json({ income: null, fuelPrice: null });
    }

    const rate = await prisma.rateIncome.findUnique({
      where: {
        jobType_size_factoryLocationId_customerId: {
          jobType,
          size,
          factoryLocationId,
          customerId,
        },
      },
      include: {
        fuelSurcharges: { orderBy: { fuelPriceMin: "asc" } },
      },
    });

    if (!rate) {
      return NextResponse.json({ income: null, fuelPrice: null });
    }

    const baseIncome = Number(rate.income);

    // ค่าเพิ่มแหลมฉบัง — ตั้งต่อลูกค้า บวกเมื่อรับหรือคืนตู้ที่แหลมฉบัง (ครั้งเดียวต่อเที่ยว)
    const locationIds = [pickupLocationId, returnLocationId].filter(
      (v): v is string => typeof v === "string" && v !== ""
    );
    const [customer, locations] = await Promise.all([
      prisma.customer.findUnique({ where: { id: customerId }, select: { laemChabangSurcharge: true } }),
      locationIds.length > 0
        ? prisma.location.findMany({ where: { id: { in: locationIds } }, select: { id: true, name: true } })
        : Promise.resolve([] as { id: string; name: string }[]),
    ]);
    const nameOf = (id: unknown) => locations.find((l) => l.id === id)?.name ?? null;
    const customerLaemChabangSurcharge = Number(customer?.laemChabangSurcharge ?? 0);
    const isLaemChabang = isLaemChabangJob(nameOf(pickupLocationId), nameOf(returnLocationId));
    const laemChabangSurcharge = isLaemChabang ? customerLaemChabangSurcharge : 0;

    // ดึงราคาน้ำมัน ณ วันที่งาน (วันล่าสุดที่ <= jobDate)
    let fuelPrice: number | null = null;
    let surcharge = 0;

    if (jobDate && rate.fuelSurcharges.length > 0) {
      const targetDate = new Date(jobDate);
      const fuelLog = await prisma.fuelPriceLog.findFirst({
        where: { effectiveDate: { lte: targetDate } },
        orderBy: { effectiveDate: "desc" },
      });

      if (fuelLog) {
        fuelPrice = Number(fuelLog.pricePerLiter);
        const matched = rate.fuelSurcharges.find(
          (s) => fuelPrice! >= Number(s.fuelPriceMin) && fuelPrice! < Number(s.fuelPriceMax)
        );
        // ไม่อยู่ในช่วงใด → ไม่เติม (ราคาฐานคือราคาของช่วงอื่น ใช้แทนไม่ได้)
        if (!matched) {
          return NextResponse.json({ income: null, baseIncome, fuelPrice, outOfFuelRange: true });
        }
        surcharge = Number(matched.surcharge);
      }
    }

    const incomeBeforeLaemChabang = baseIncome + surcharge;
    return NextResponse.json({
      income: incomeBeforeLaemChabang + laemChabangSurcharge,
      baseIncome,
      surcharge,
      fuelPrice,
      incomeBeforeLaemChabang,
      laemChabangSurcharge,
      customerLaemChabangSurcharge,
      isLaemChabang,
    });
  } catch (error) {
    console.error("Error calculating income:", error);
    return NextResponse.json(
      { error: "เกิดข้อผิดพลาดในการคำนวณ" },
      { status: 500 }
    );
  }
}
