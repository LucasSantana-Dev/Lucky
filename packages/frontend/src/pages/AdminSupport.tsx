import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
    Bug,
    ExternalLink,
    ImageIcon,
    LifeBuoy,
    MessageSquareText,
    ShieldAlert,
} from 'lucide-react'
import EmptyState from '@/components/ui/EmptyState'
import { api } from '@/services/api'
import { useAuthStore } from '@/stores/authStore'
import type {
    SupportInboxItem,
    SupportReportListItem,
} from '@/services/supportApi'

const STATUS_FILTERS = [
    'all',
    'new',
    'triaged',
    'promoted',
    'fixed',
    'dismissed',
]

export default function AdminSupportPage() {
    const isDeveloper = useAuthStore((state) => state.isDeveloper)
    if (!isDeveloper) return <AdminSupportDenied />
    return <AdminSupportContent />
}

function AdminSupportDenied() {
    const { t } = useTranslation()
    return (
        <EmptyState
            headingLevel='h1'
            icon={<ShieldAlert className='h-10 w-10' aria-hidden='true' />}
            title={t('admin.accessDenied')}
            description={t('admin.accessDeniedDesc')}
        />
    )
}

const SOURCE_FILTERS = ['all', 'report', 'feedback', 'help'] as const
type SourceFilter = (typeof SOURCE_FILTERS)[number]

const SOURCE_ICONS = {
    report: Bug,
    feedback: MessageSquareText,
    help: LifeBuoy,
} as const

const itemKey = (item: SupportInboxItem) => `${item.source}:${item.id}`

function FilterChip({
    active,
    onClick,
    children,
}: {
    active: boolean
    onClick: () => void
    children: ReactNode
}) {
    return (
        <button
            onClick={onClick}
            aria-pressed={active}
            className={`px-3 py-1.5 rounded-sm type-meta uppercase font-semibold border transition-colors ${
                active
                    ? 'bg-lucky-brand text-lucky-bg-primary border-lucky-brand'
                    : 'bg-lucky-bg-active text-lucky-text-secondary border-lucky-border hover:text-lucky-text-primary'
            }`}
        >
            {children}
        </button>
    )
}

function ItemHeadline({ item }: { item: SupportInboxItem }) {
    const { t } = useTranslation()
    const who =
        item.source === 'help'
            ? item.authorName
            : item.source === 'feedback'
              ? [t('support.admin.anonymous'), item.guildName]
                    .filter(Boolean)
                    .join(' · ')
              : item.guildName
    const title =
        item.source === 'feedback' && item.title
            ? t(`support.admin.category.${item.title}`, {
                  defaultValue: item.title,
              })
            : item.title
    return (
        <p className='type-meta text-lucky-text-secondary truncate'>
            {[who, title, item.detail].filter(Boolean).join(' · ')}
        </p>
    )
}

function AdminSupportContent() {
    const { t } = useTranslation()
    const [status, setStatus] = useState('all')
    const [source, setSource] = useState<SourceFilter>('all')
    const [selectedKey, setSelectedKey] = useState<string | null>(null)

    const list = useQuery({
        queryKey: ['admin-support-inbox', source, status],
        queryFn: () =>
            api.support.listInbox({
                ...(source === 'all' ? {} : { source }),
                ...(status === 'all' ? {} : { status }),
            }),
    })

    const selected =
        list.data?.find((item) => itemKey(item) === selectedKey) ?? null

    // Only error reports carry an image, fetched from the report detail.
    const detail = useQuery({
        queryKey: ['admin-support-detail', selected?.id],
        queryFn: () => api.support.getAdmin(selected?.id as string),
        enabled: selected?.source === 'report' && selected.hasImage,
    })

    return (
        <div className='space-y-6 px-1 sm:px-0'>
            <header className='flex items-center gap-3'>
                <LifeBuoy
                    className='h-6 w-6 sm:h-7 sm:w-7 text-lucky-brand-text shrink-0'
                    aria-hidden='true'
                />
                <div>
                    <h1 className='type-h1 text-lucky-text-primary'>
                        {t('support.admin.title')}
                    </h1>
                    <p className='type-body-sm text-lucky-text-secondary'>
                        {t('support.admin.subtitle')}
                    </p>
                </div>
            </header>

            <div className='space-y-2'>
                <div className='flex flex-wrap gap-2'>
                    {SOURCE_FILTERS.map((s) => (
                        <FilterChip
                            key={s}
                            active={source === s}
                            onClick={() => setSource(s)}
                        >
                            {t(`support.admin.source.${s}`)}
                        </FilterChip>
                    ))}
                </div>
                <div className='flex flex-wrap gap-2'>
                    {STATUS_FILTERS.map((s) => (
                        <FilterChip
                            key={s}
                            active={status === s}
                            onClick={() => setStatus(s)}
                        >
                            {t(`support.admin.status.${s}`)}
                        </FilterChip>
                    ))}
                </div>
            </div>

            {list.isError && (
                <div
                    className='type-body-sm text-lucky-error-text bg-lucky-error/10 border border-lucky-error/20 rounded-lg p-3'
                    role='alert'
                >
                    {t('support.admin.loadError')}
                </div>
            )}

            {!list.isError &&
            (list.data?.length ?? 0) === 0 &&
            !list.isLoading ? (
                <EmptyState
                    icon={<LifeBuoy className='h-10 w-10' aria-hidden='true' />}
                    title={t('support.admin.emptyTitle')}
                    description={t('support.admin.emptyDescription')}
                />
            ) : (
                <div className='grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6'>
                    <ul className='space-y-2'>
                        {list.data?.map((item) => {
                            const Icon = SOURCE_ICONS[item.source]
                            const key = itemKey(item)
                            return (
                                <li key={key}>
                                    <button
                                        onClick={() => setSelectedKey(key)}
                                        className={`w-full text-left surface-panel rounded-lg border p-3 transition-colors hover:bg-lucky-bg-active/25 ${
                                            selectedKey === key
                                                ? 'border-lucky-brand'
                                                : 'border-lucky-border hover:border-lucky-text-tertiary'
                                        }`}
                                    >
                                        <div className='flex items-center justify-between gap-2 mb-1'>
                                            <span className='flex items-center gap-2 min-w-0'>
                                                <Icon
                                                    className='h-3.5 w-3.5 shrink-0 text-lucky-text-tertiary'
                                                    aria-label={t(
                                                        `support.admin.source.${item.source}`,
                                                    )}
                                                />
                                                <StatusBadge
                                                    status={item.status}
                                                />
                                            </span>
                                            {(item.hasImage ||
                                                item.attachmentCount > 0) && (
                                                <ImageIcon
                                                    className='h-3.5 w-3.5 text-lucky-text-tertiary'
                                                    aria-label={t(
                                                        'support.admin.hasImage',
                                                    )}
                                                />
                                            )}
                                        </div>
                                        <ItemHeadline item={item} />
                                        {item.text && (
                                            <p className='type-body-sm text-lucky-text-primary line-clamp-2'>
                                                {item.text}
                                            </p>
                                        )}
                                        <p className='type-meta text-lucky-text-tertiary mt-1'>
                                            {new Date(
                                                item.createdAt,
                                            ).toLocaleString()}
                                        </p>
                                    </button>
                                </li>
                            )
                        })}
                    </ul>

                    <div className='surface-panel rounded-lg border border-lucky-border p-4 min-h-[200px]'>
                        {selected === null ? (
                            <p className='type-body-sm text-lucky-text-tertiary'>
                                {t('support.admin.selectPrompt')}
                            </p>
                        ) : (
                            <div className='space-y-3'>
                                <div className='flex items-center gap-2'>
                                    <StatusBadge status={selected.status} />
                                    <span className='type-meta text-lucky-text-tertiary'>
                                        {t(
                                            `support.admin.source.${selected.source}`,
                                        )}
                                    </span>
                                </div>
                                <ItemHeadline item={selected} />
                                {selected.text ? (
                                    <p className='type-body text-lucky-text-primary whitespace-pre-wrap'>
                                        {selected.text}
                                    </p>
                                ) : (
                                    <p className='type-body-sm text-lucky-text-tertiary'>
                                        {t('support.admin.noText')}
                                    </p>
                                )}
                                <dl className='type-meta text-lucky-text-tertiary space-y-1'>
                                    <div>
                                        {new Date(
                                            selected.createdAt,
                                        ).toLocaleString()}
                                    </div>
                                    {selected.correlationId && (
                                        <div>cid: {selected.correlationId}</div>
                                    )}
                                    {selected.attachmentCount > 0 && (
                                        <div>
                                            {t('support.admin.attachments', {
                                                count: selected.attachmentCount,
                                            })}
                                        </div>
                                    )}
                                </dl>
                                {selected.link && (
                                    <a
                                        href={selected.link}
                                        target='_blank'
                                        rel='noreferrer'
                                        className='inline-flex items-center gap-1 type-body-sm text-lucky-brand-text hover:underline'
                                    >
                                        {t('support.admin.openInDiscord')}
                                        <ExternalLink
                                            className='h-3.5 w-3.5'
                                            aria-hidden='true'
                                        />
                                    </a>
                                )}
                                {detail.data?.hasImage && (
                                    <img
                                        src={api.support.imageUrl(selected.id)}
                                        alt={t('support.admin.imageAlt')}
                                        className='max-w-full rounded-lg border border-lucky-border'
                                    />
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}

function StatusBadge({ status }: { status: string }) {
    const { t } = useTranslation()
    const tone =
        status === 'new'
            ? 'bg-lucky-brand/10 text-lucky-brand-text border-lucky-brand/20'
            : status === 'promoted' || status === 'fixed'
              ? 'bg-lucky-success/10 text-lucky-success border-lucky-success/20'
              : status === 'dismissed'
                ? 'bg-lucky-bg-active text-lucky-text-tertiary border-lucky-border'
                : 'bg-lucky-warning/10 text-lucky-warning border-lucky-warning/20'
    return (
        <span
            className={`inline-block px-2 py-0.5 rounded-sm type-meta uppercase font-semibold border ${tone}`}
        >
            {t(`support.admin.status.${status}`, { defaultValue: status })}
        </span>
    )
}

export type { SupportReportListItem }
