import { useTranslation } from 'react-i18next'
import AdminSectionHeader from '@/components/Admin/AdminSectionHeader'
import BotGuildsSection from '@/components/Admin/BotGuildsSection'

export default function AdminServersPage() {
    const { t } = useTranslation()
    return (
        <section aria-labelledby='bot-guilds-heading' className='space-y-4'>
            <AdminSectionHeader
                id='bot-guilds-heading'
                title={t('admin.serverManagement')}
                subtitle={t('admin.viewAndManageBotActivity')}
            />
            <BotGuildsSection />
        </section>
    )
}
