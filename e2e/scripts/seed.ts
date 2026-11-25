import { PrismaClient } from '../../app/generated/prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { hash } from 'bcrypt'

// local Postgres (docker) ไม่รองรับ SSL — เปิดเฉพาะตอนต่อ DB บนคลาวด์
const connectionString = process.env.DATABASE_URL!
const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(connectionString)
const adapter = new PrismaPg({
  connectionString,
  ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }),
})
const prisma = new PrismaClient({ adapter })

async function main() {
  const password = await hash('admin123', 10)
  await prisma.authUser.upsert({
    where: { username: 'testadmin' },
    update: { password },
    create: { username: 'testadmin', password, role: 'ADMIN', name: 'Test Admin' },
  })
  await prisma.authUser.upsert({
    where: { username: 'testmanager' },
    update: { password, role: 'MANAGER' },
    create: { username: 'testmanager', password, role: 'MANAGER', name: 'Test Manager' },
  })
  await prisma.authUser.upsert({
    where: { username: 'testinsurance' },
    update: { password, role: 'INSURANCE' },
    create: { username: 'testinsurance', password, role: 'INSURANCE', name: 'Test Insurance' },
  })
  await prisma.authUser.upsert({
    where: { username: 'teststaff' },
    update: { password, role: 'STAFF' },
    create: { username: 'teststaff', password, role: 'STAFF', name: 'Test Staff' },
  })
  await prisma.authUser.upsert({
    where: { username: 'testsenior' },
    update: { password, role: 'SENIOR_STAFF' },
    create: { username: 'testsenior', password, role: 'SENIOR_STAFF', name: 'Test Senior' },
  })
  await prisma.authUser.upsert({
    where: { username: 'testlineviewer' },
    update: { password, role: 'LINE_VIEWER' },
    create: { username: 'testlineviewer', password, role: 'LINE_VIEWER', name: 'Test Line Viewer' },
  })

  // รูป LINE 2 กลุ่ม — กลุ่มปกติ + กลุ่มที่ซ่อนจาก role ที่ไม่ใช่ ADMIN (lib/line/hiddenGroups.ts)
  const lineImages = [
    { messageId: 'e2e-line-visible', groupId: 'Ce2e-visible-group', groupName: 'E2E กลุ่มปกติ', senderId: 'Ue2e-a', senderDisplayName: 'E2E ผู้ส่งปกติ' },
    { messageId: 'e2e-line-hidden', groupId: 'Cbb4c72196f2331cac7105d6d2a4231cc', groupName: 'E2E กลุ่มซ่อน', senderId: 'Ue2e-b', senderDisplayName: 'E2E ผู้ส่งกลุ่มซ่อน' },
  ]
  for (const img of lineImages) {
    const data = { ...img, imageUrl: `https://example.com/${img.messageId}.jpg`, sentAt: new Date('2026-01-15T03:00:00Z') }
    await prisma.lineImage.upsert({ where: { messageId: img.messageId }, update: data, create: data })
  }
  console.log('✅ [Playwright] seed test users สำเร็จ: testadmin, testmanager, testinsurance, teststaff, testsenior, testlineviewer / admin123')
}

main().catch((e) => { console.error(e); process.exit(1) }).finally(() => prisma.$disconnect())
