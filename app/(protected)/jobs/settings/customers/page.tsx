import CustomerManager from '@/components/jobs/CustomerManager'
import { auth } from '@/lib/auth'
import { RATE_ROLES } from '@/lib/settingsNav'

export default async function CustomersSettingsPage() {
  const session = await auth()
  const role = session?.user?.role
  // ค่าเพิ่มแหลมฉบังเป็นเรท — แก้ได้เฉพาะสิทธิ์เดียวกับตั้งค่าเรท
  return <CustomerManager canEditSurcharge={!!role && RATE_ROLES.includes(role)} />
}
