import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isAutoNumberJobType, validateJobNumber } from "@/lib/utils/jobNumber";
import { recalcDriverDays } from "@/lib/utils/towingDailyWageQuery";

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const month = searchParams.get("month"); // format: 2026-03
    const driverId = searchParams.get("driverId");

    if (!driverId) {
      return NextResponse.json(
        { error: "กรุณาระบุคนขับ" },
        { status: 400 }
      );
    }

    const where: {
      driverId: string;
      jobDate?: { gte: Date; lt: Date };
    } = { driverId };

    if (month) {
      const [year, mon] = month.split("-").map(Number);
      const startDate = new Date(year, mon - 1, 1);
      const endDate = new Date(year, mon, 1);
      where.jobDate = { gte: startDate, lt: endDate };
    }

    const jobs = await prisma.job.findMany({
      where,
      include: {
        customer: true,
        driver: { select: { id: true, name: true, vehicleNumber: true, groupName: true, startDate: true } },
        pickupLocation: true,
        factoryLocation: true,
        returnLocation: true,
        transfers: { orderBy: { createdAt: "asc" } },
        carryOverToJob: { select: { jobNumber: true } },
        towingLinksAsMain: {
          orderBy: { sequence: "asc" },
          include: {
            towingJob: { include: { pickupLocation: true, returnLocation: true } },
          },
        },
        towingLinkAsTowing: {
          include: { mainJob: { select: { id: true, jobNumber: true, jobDate: true, jobType: true } } },
        },
        pairLinkAsPrimary: {
          include: { secondaryJob: { select: { id: true, jobNumber: true, jobDate: true, size: true } } },
        },
        pairLinkAsSecondary: {
          include: { primaryJob: { select: { id: true, jobNumber: true, jobDate: true, size: true } } },
        },
      },
      orderBy: [{ jobDate: "asc" }, { createdAt: "asc" }],
    });

    return NextResponse.json(jobs);
  } catch (error) {
    console.error("Error fetching jobs:", error);
    return NextResponse.json(
      { error: "เกิดข้อผิดพลาดในการดึงข้อมูลงาน" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { jobType, jobNumber, customerId, driverId, jobDate, ...rest } = body;

    // Auto-generate job number สำหรับงานประเภทพิเศษ (เบิกล่วงหน้า / ไม่มีงาน)
    const AUTO_NUMBER_PREFIX: Record<string, string> = {
      advance: "ADV",
      noJob: "NJB",
    };
    let finalJobNumber = jobNumber;
    const autoPrefix = AUTO_NUMBER_PREFIX[jobType];
    if (autoPrefix && !jobNumber) {
      const existing = await prisma.job.findMany({
        where: { jobNumber: { startsWith: `${autoPrefix}-` } },
        select: { jobNumber: true },
      });
      const maxSeq = existing.reduce((max, j) => {
        const n = parseInt(j.jobNumber.replace(`${autoPrefix}-`, ""), 10);
        return isNaN(n) ? max : Math.max(max, n);
      }, 0);
      finalJobNumber = `${autoPrefix}-${String(maxSeq + 1).padStart(5, "0")}`;
    }

    if (!finalJobNumber) {
      return NextResponse.json(
        { error: "กรุณากรอกเลขที่งาน" },
        { status: 400 }
      );
    }

    // เลข JOB ที่คนกรอก ห้ามมีภาษาไทยหรือจุด — บันทึกค่าหลัง trim
    if (!isAutoNumberJobType(jobType)) {
      const result = validateJobNumber(finalJobNumber);
      if (!result.ok) {
        return NextResponse.json({ error: result.error }, { status: 400 });
      }
      finalJobNumber = result.value;
    }

    if (!jobDate) {
      return NextResponse.json(
        { error: "กรุณาระบุวันที่" },
        { status: 400 }
      );
    }

    const job = await prisma.job.create({
      data: {
        jobDate: new Date(jobDate),
        jobType: jobType || "",
        customerId: customerId || null,
        jobNumber: finalJobNumber,
        driverId: driverId || null,
        size: rest.size || null,
        pickupLocationId: rest.pickupLocationId || null,
        factoryLocationId: rest.factoryLocationId || null,
        returnLocationId: rest.returnLocationId || null,
        income: rest.income ?? null,
        actualTransferPrev: rest.actualTransferPrev ?? null,
        advance: rest.advance ?? null,
        toll: rest.toll ?? null,
        pickupFee: rest.pickupFee ?? null,
        returnFee: rest.returnFee ?? null,
        liftFee: rest.liftFee ?? null,
        storageFee: rest.storageFee ?? null,
        tire: rest.tire ?? null,
        other: rest.other ?? null,
        noJobReason: rest.noJobReason || null,
        remarks: rest.remarks || null,
        mileage: rest.mileage ?? null,
        fuelOfficeLiters: rest.fuelOfficeLiters ?? null,
        fuelCashLiters: rest.fuelCashLiters ?? null,
        fuelCashAmount: rest.fuelCashAmount ?? null,
        fuelCreditLiters: rest.fuelCreditLiters ?? null,
        fuelCreditAmount: rest.fuelCreditAmount ?? null,
        createdById: session.user.id as string,
      },
      include: {
        customer: true,
        driver: { select: { id: true, name: true, vehicleNumber: true, groupName: true, startDate: true } },
        pickupLocation: true,
        factoryLocation: true,
        returnLocation: true,
        transfers: { orderBy: { createdAt: "asc" } },
      },
    });

    // งานใหม่ในวันนั้นของคนขับ → ค่าเที่ยวทอยตู้ทั้งวันอาจเปลี่ยน (รวมใบนี้เองถ้าเป็นทอยตู้)
    const towingWageUpdates = await recalcDriverDays([{ driverId: job.driverId, jobDate: job.jobDate }]);
    const own = towingWageUpdates.find((u) => u.id === job.id);

    return NextResponse.json(
      { ...job, ...(own && { driverWage: own.driverWage }), towingWageUpdates },
      { status: 201 }
    );
  } catch (error: unknown) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "เลขที่งานนี้มีอยู่แล้ว" },
        { status: 400 }
      );
    }
    console.error("Error creating job:", error);
    return NextResponse.json(
      { error: "เกิดข้อผิดพลาดในการสร้างงาน" },
      { status: 500 }
    );
  }
}
