import { type ReactNode } from 'react'
import { ShieldAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import EmptyState from '@/components/ui/EmptyState'
import { selectAdminRole } from '@/lib/adminRole'
import { useAuthStore } from '@/stores/authStore'
import { canViewAdminPage, type AdminPageId } from './adminAccess'

/** Access denied inside the admin layout (the layout owns the h1). */
export function AdminAccessDenied() {
    const { t } = useTranslation()
    return (
        <EmptyState
            icon={<ShieldAlert className='h-10 w-10' aria-hidden='true' />}
            title={t('admin.accessDenied')}
            description={t('admin.access.pageDenied')}
        />
    )
}

/** Renders the page only when the signed-in role may see it. */
export default function AdminGuard({
    page,
    children,
}: Readonly<{
    page: AdminPageId
    children: ReactNode
}>) {
    const role = useAuthStore(selectAdminRole)
    if (!canViewAdminPage(role, page)) return <AdminAccessDenied />
    return <>{children}</>
}
