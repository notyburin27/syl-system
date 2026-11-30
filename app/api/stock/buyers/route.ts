import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { isValidDueDay } from '@/lib/utils/dueDate'
import { listBuyersWithOutstanding } from '@/lib/stock/buyerOutstanding'

// GET /api/stock/buyers - List buyers with outstanding amounts
export async function GET() {
  try {
    const session = await auth()
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const result = await listBuyersWithOutstanding()
    return NextResponse.json(result)
  } catch (error) {
    console.error('Error fetching buyers:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/stock/buyers - Create buyer
export async function POST(req: Request) {
  try {
    const session = await auth()
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json()
    const { name, phone, defaultDueDay } = body

    if (!name) {
      return NextResponse.json({ error: 'กรุณากรอกชื่อลูกค้า' }, { status: 400 })
    }
    if (!isValidDueDay(defaultDueDay)) {
      return NextResponse.json({ error: 'วันครบกำหนดชำระต้องเป็นวันที่ 1–31' }, { status: 400 })
    }

    const buyer = await prisma.buyer.create({
      data: { name, phone: phone || null, defaultDueDay: defaultDueDay ?? null },
    })

    return NextResponse.json(buyer)
  } catch (error) {
    console.error('Error creating buyer:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
