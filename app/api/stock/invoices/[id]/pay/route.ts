import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

// PATCH /api/stock/invoices/[id]/pay - Mark invoice as paid
// body (optional): { paidAt?: string } — วันที่รับเงิน (ISO); ไม่ส่งมาใช้เวลาปัจจุบัน
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth()
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id } = await params

    const body = await req.json().catch(() => ({}))
    let paidAt = new Date()
    if (body?.paidAt !== undefined && body?.paidAt !== null) {
      paidAt = new Date(body.paidAt)
      if (isNaN(paidAt.getTime())) {
        return NextResponse.json({ error: 'วันที่รับเงินไม่ถูกต้อง' }, { status: 400 })
      }
      if (paidAt.getTime() > Date.now()) {
        return NextResponse.json({ error: 'วันที่รับเงินต้องไม่เกินวันนี้' }, { status: 400 })
      }
    }

    const existing = await prisma.invoice.findUnique({ where: { id }, select: { isPaid: true } })
    if (!existing) {
      return NextResponse.json({ error: 'ไม่พบใบเสร็จ' }, { status: 404 })
    }
    if (existing.isPaid) {
      return NextResponse.json({ error: 'ใบเสร็จนี้ชำระเงินแล้ว' }, { status: 400 })
    }

    const invoice = await prisma.invoice.update({
      where: { id },
      data: {
        isPaid: true,
        paidAt,
      },
      include: {
        buyer: { select: { id: true, name: true } },
        stockOuts: {
          include: {
            product: { select: { id: true, name: true } },
          },
        },
      },
    })

    return NextResponse.json(invoice)
  } catch (error) {
    console.error('Error marking invoice as paid:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
