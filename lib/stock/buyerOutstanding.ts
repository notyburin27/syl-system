import { prisma } from '@/lib/prisma'

/** ลูกค้าพร้อมยอดค้างชำระ — ใช้ร่วมกันระหว่างหน้ารายการลูกค้าและไฟล์ Excel */
export async function listBuyersWithOutstanding() {
  const buyers = await prisma.buyer.findMany({
    include: {
      stockOuts: {
        select: { sellingPrice: true, quantity: true, invoiceId: true },
      },
      invoices: {
        where: { isPaid: false },
        select: { totalAmount: true, dueDate: true },
      },
    },
  })

  const result = buyers.map(({ stockOuts, invoices, ...buyer }) => {
    // ยอมค้าง = รายการที่ยังไม่ออกใบเสร็จ + ใบเสร็จที่ยังไม่จ่าย
    const uninvoiced = stockOuts
      .filter(so => so.invoiceId === null)
      .reduce((sum, so) => sum + so.sellingPrice * so.quantity, 0)
    const unpaidInvoices = invoices.reduce((sum, inv) => sum + inv.totalAmount, 0)
    // วันครบกำหนดที่ใกล้ที่สุดของใบเสร็จที่ยังไม่จ่าย
    const dueTimes = invoices.flatMap(inv => (inv.dueDate ? [inv.dueDate.getTime()] : []))

    return {
      ...buyer,
      outstandingAmount: uninvoiced + unpaidInvoices,
      // ยอดค้างเฉพาะใบเสร็จที่ออกแล้วแต่ยังไม่จ่าย (ไม่รวมรายการที่ยังไม่ออกใบเสร็จ)
      invoicedOutstandingAmount: unpaidInvoices,
      nextDueDate: dueTimes.length ? new Date(Math.min(...dueTimes)) : null,
    }
  })
  // เรียงชื่อใน JS ด้วย locale ไทย — collation ของ DB ไม่รับประกันลำดับภาษาไทย (สระหน้า เ แ โ ใ ไ)
  result.sort((a, b) => a.name.localeCompare(b.name, 'th'))

  return result
}
