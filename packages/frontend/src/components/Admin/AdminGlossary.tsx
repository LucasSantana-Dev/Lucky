import { BookOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import Button from '@/components/ui/Button'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog'
import {
    ADMIN_HEALTH_STATES,
    ADMIN_METRIC_GROUPS,
    type AdminMetricGroup,
} from './adminGlossary'
import { HealthBadge } from './health'

/**
 * Every metric and health state of the admin panel, in plain words. Reads
 * the same admin.glossary.* keys as the info hints.
 */
export default function AdminGlossary() {
    const { t } = useTranslation()
    const groups = Object.keys(ADMIN_METRIC_GROUPS) as AdminMetricGroup[]
    return (
        <Dialog>
            <DialogTrigger asChild>
                <Button variant='secondary' size='sm' className='h-8'>
                    <BookOpen className='h-4 w-4' aria-hidden='true' />
                    {t('admin.glossary.open')}
                </Button>
            </DialogTrigger>
            <DialogContent className='max-h-[85vh] max-w-2xl overflow-y-auto'>
                <DialogTitle className='type-h2 text-lucky-text-primary'>
                    {t('admin.glossary.title')}
                </DialogTitle>
                <DialogDescription className='type-body-sm text-lucky-text-secondary'>
                    {t('admin.glossary.intro')}
                </DialogDescription>

                <section aria-labelledby='glossary-health'>
                    <h3
                        id='glossary-health'
                        className='mb-2 type-meta text-lucky-text-tertiary'
                    >
                        {t('admin.glossary.groups.health')}
                    </h3>
                    <dl className='space-y-2'>
                        {ADMIN_HEALTH_STATES.map((s) => (
                            <div
                                key={s}
                                className='grid gap-1 sm:grid-cols-[9rem_1fr]'
                            >
                                <dt>
                                    <HealthBadge health={s} withHint={false} />
                                </dt>
                                <dd className='type-body-sm text-lucky-text-secondary'>
                                    {t(`admin.glossary.health.${s}.rule`)}
                                </dd>
                            </div>
                        ))}
                    </dl>
                </section>

                {groups.map((group) => (
                    <section key={group} aria-labelledby={`glossary-${group}`}>
                        <h3
                            id={`glossary-${group}`}
                            className='mb-2 type-meta text-lucky-text-tertiary'
                        >
                            {t(`admin.glossary.groups.${group}`)}
                        </h3>
                        <dl className='space-y-2'>
                            {ADMIN_METRIC_GROUPS[group].map((key) => (
                                <div
                                    key={key}
                                    className='grid gap-1 sm:grid-cols-[9rem_1fr]'
                                >
                                    <dt className='text-sm font-semibold text-lucky-text-primary'>
                                        {t(
                                            `admin.glossary.metrics.${key}.label`,
                                        )}
                                    </dt>
                                    <dd className='type-body-sm text-lucky-text-secondary'>
                                        {t(
                                            `admin.glossary.metrics.${key}.help`,
                                        )}
                                    </dd>
                                </div>
                            ))}
                        </dl>
                    </section>
                ))}
            </DialogContent>
        </Dialog>
    )
}
