import { useTranslation } from 'react-i18next'
import { AdminPageHeader } from '@/components/Admin/AdminChrome'
import OperationsSection from '@/components/Admin/OperationsSection'

/** What is happening right now: live sessions and recent errors. */
export default function AdminLivePage() {
    const { t } = useTranslation()
    return (
        <section aria-labelledby='admin-live-heading' className='space-y-5'>
            <AdminPageHeader
                id='admin-live-heading'
                title={t('admin.live.title')}
                subtitle={t('admin.live.subtitle')}
            />
            <OperationsSection />
        </section>
    )
}
