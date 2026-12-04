import { useTranslation } from 'react-i18next'
import AdminSectionHeader from '@/components/Admin/AdminSectionHeader'
import OperationsSection from '@/components/Admin/OperationsSection'

export default function AdminOperationsPage() {
    const { t } = useTranslation()
    return (
        <section aria-labelledby='operations-heading' className='space-y-4'>
            <AdminSectionHeader
                id='operations-heading'
                title={t('admin.operations.title')}
                subtitle={t('admin.operations.subtitle')}
            />
            <OperationsSection />
        </section>
    )
}
