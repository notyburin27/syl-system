import { isRenewalRole } from './constants'

export type RouteDecision = { kind: 'allow' } | { kind: 'redirect'; to: string } | { kind: 'forbidden' }

const ALLOW: RouteDecision = { kind: 'allow' }

function isUnder(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`)
}

/** role ที่เข้าได้เฉพาะบาง path — นอกนั้นหน้าเว็บถูกพาไป home, API ได้ 403 */
const RESTRICTED_ROLES: Record<string, { home: string; allowed: string[] }> = {
  INSURANCE: { home: '/renewals', allowed: ['/renewals', '/api/renewals'] },
  LINE_VIEWER: { home: '/line-images', allowed: ['/line-images', '/api/line'] },
}

export function isRestrictedRole(role: string): boolean {
  return Object.prototype.hasOwnProperty.call(RESTRICTED_ROLES, role)
}

/**
 * สิทธิ์ path ระดับ middleware — เรียกหลังถอด JWT
 * - INSURANCE เห็นเฉพาะ /renewals และ /api/renewals
 * - LINE_VIEWER เห็นเฉพาะ /line-images และ /api/line
 * - role อื่นที่ไม่อยู่ใน RENEWAL_ROLES เข้า /renewals ไม่ได้
 * - ไม่รู้ role (ถอด token ไม่ได้) → ปล่อยผ่าน ให้ page/route เช็กเอง (พฤติกรรมเดิม)
 */
export function renewalRouteDecision(role: string | undefined, pathname: string): RouteDecision {
  if (!role) return ALLOW
  const isApi = isUnder(pathname, '/api')
  const isRenewal = isUnder(pathname, '/renewals') || isUnder(pathname, '/api/renewals')

  if (isRestrictedRole(role)) {
    const { home, allowed } = RESTRICTED_ROLES[role]
    if (isUnder(pathname, '/api/auth') || allowed.some((base) => isUnder(pathname, base))) return ALLOW
    return isApi ? { kind: 'forbidden' } : { kind: 'redirect', to: home }
  }

  if (isRenewal && !isRenewalRole(role)) {
    if (isApi) return { kind: 'forbidden' }
    return { kind: 'redirect', to: role === 'STAFF' ? '/line-images' : '/jobs' }
  }

  return ALLOW
}
