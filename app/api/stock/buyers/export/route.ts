import { NextRequest, NextResponse } from 'next/server'
import ExcelJS from 'exceljs'
import { auth } from '@/lib/auth'
import { listBuyersWithOutstanding } from '@/lib/stock/buyerOutstanding'
import { filterBuyers } from '@/lib/stock/buyerFilter'

/** DD/MM/YYYY ตามเวลา Asia/Bangkok (UTC+7) — server รันเป็น UTC แต่หน้าจอแสดงตามเวลาไทย */
function formatThaiDate(date: Date): string {
  const th = new Date(date.getTime() + 7 * 3600 * 1000)
  const dd = String(th.getUTCDate()).padStart(2, '0')
  const mm = String(th.getUTCMonth() + 1).padStart(2, '0')
  return `${dd}/${mm}/${th.getUTCFullYear()}`
}

// GET /api/stock/buyers/export?search= - ดาวน์โหลดรายการลูกค้าพร้อมยอดค้างเป็น Excel
export async function GET(req: NextRequest) {
  try {
    const session = await auth()
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const search = req.nextUrl.searchParams.get('search') ?? ''
    const buyers = filterBuyers(await listBuyersWithOutstanding(), search)

    const workbook = new ExcelJS.Workbook()
    const ws = workbook.addWorksheet('ลูกค้า')
    ws.columns = [
      { header: 'ชื่อลูกค้า', key: 'name', width: 32 },
      { header: 'เบอร์โทร', key: 'phone', width: 16 },
      { header: 'ยอดค้างชำระ (บาท)', key: 'outstandingAmount', width: 20, style: { numFmt: '#,##0.00' } },
      { header: 'ค้างตามใบเสร็จ (บาท)', key: 'invoicedOutstandingAmount', width: 22, style: { numFmt: '#,##0.00' } },
      { header: 'วันครบกำหนดชำระ', key: 'nextDueDate', width: 18 },
    ]
    ws.getRow(1).font = { bold: true }
    ws.views = [{ state: 'frozen', ySplit: 1 }]

    for (const b of buyers) {
      ws.addRow({
        name: b.name,
        phone: b.phone ?? '',
        outstandingAmount: b.outstandingAmount,
        invoicedOutstandingAmount: b.invoicedOutstandingAmount,
        nextDueDate: b.nextDueDate ? formatThaiDate(b.nextDueDate) : '-',
      })
    }

    const totalRow = ws.addRow({
      name: 'รวม',
      outstandingAmount: buyers.reduce((sum, b) => sum + b.outstandingAmount, 0),
      invoicedOutstandingAmount: buyers.reduce((sum, b) => sum + b.invoicedOutstandingAmount, 0),
    })
    totalRow.font = { bold: true }

    const buf = await workbook.xlsx.writeBuffer()
    const filename = `buyers-${formatThaiDate(new Date()).split('/').reverse().join('')}.xlsx`

    return new NextResponse(new Uint8Array(buf), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    })
  } catch (error) {
    console.error('Error exporting buyers:', error)
    return NextResponse.json({ error: 'เกิดข้อผิดพลาดในการสร้างไฟล์ Excel' }, { status: 500 })
  }
}
