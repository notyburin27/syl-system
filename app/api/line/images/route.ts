import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { lineGroupFilter } from "@/lib/line/hiddenGroups"

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const { searchParams } = new URL(req.url)
    const date = searchParams.get("date")         // YYYY-MM-DD (single day)
    const dateFrom = searchParams.get("dateFrom") // YYYY-MM-DD (range start)
    const dateTo = searchParams.get("dateTo")     // YYYY-MM-DD (range end)
    const sender = searchParams.get("sender")     // senderId
    const groupId = lineGroupFilter(session.user.role, searchParams.get("group")) // groupId
    if (groupId === null) return NextResponse.json([])

    const where: Record<string, unknown> = {}

    if (date) {
      const start = new Date(`${date}T00:00:00.000Z`)
      const end = new Date(`${date}T23:59:59.999Z`)
      where.sentAt = { gte: start, lte: end }
    } else if (dateFrom || dateTo) {
      const sentAt: Record<string, Date> = {}
      if (dateFrom) sentAt.gte = new Date(`${dateFrom}T00:00:00.000Z`)
      if (dateTo) sentAt.lte = new Date(`${dateTo}T23:59:59.999Z`)
      where.sentAt = sentAt
    }

    if (sender) {
      where.senderId = sender
    }

    if (groupId !== undefined) {
      where.groupId = groupId
    }

    const images = await prisma.lineImage.findMany({
      where,
      orderBy: { sentAt: "asc" },
      take: 500,
    })

    return NextResponse.json(images)
  } catch (error) {
    console.error("Error fetching LINE images:", error)
    return NextResponse.json(
      { error: "เกิดข้อผิดพลาดในการดึงข้อมูลรูปภาพ" },
      { status: 500 }
    )
  }
}
