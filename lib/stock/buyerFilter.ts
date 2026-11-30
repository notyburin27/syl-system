/** กรองตามคำค้นหาแบบเดียวกับช่องค้นหาในหน้ารายการลูกค้า (ชื่อ/เบอร์โทร) */
export function filterBuyers<T extends { name: string; phone: string | null }>(buyers: T[], search: string): T[] {
  const keyword = search.trim().toLowerCase()
  if (!keyword) return buyers
  return buyers.filter(b => b.name.toLowerCase().includes(keyword) || b.phone?.includes(keyword))
}
