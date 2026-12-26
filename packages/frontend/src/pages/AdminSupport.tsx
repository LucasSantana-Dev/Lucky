import { useState } from 'react'
import { useQueryClient, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { LifeBuoy, ImageIcon, Search, ShieldAlert } from 'lucide-react'
import { AdminPageHeader } from '@/components/Admin/AdminChrome'
import EmptyState from '@/components/ui/EmptyState'
import { ApiError } from '@/services/ApiError'
import { api } from '@/services/api'
import { useAuthStore } from '@/stores/authStore'
import { selectAdminRole } from '@/lib/adminRole'
import { canWriteAdmin, canViewAdminPage } from '@/components/Admin/adminAccess'
import type { SupportReportListItem } from '@/services/supportApi'

const TRIAGE_STATES = ['new', 'read', 'triaged', 'backlog', 'resolved']
const STATUS_FILTERS = ['all', ...TRIAGE_STATES, 'promoted', 'dismissed']

/** The API pages by 100 at most; the search needs every report. */
const REPORTS_PAGE = 100
/** Stop after this many pages so a huge backlog cannot stall the page. */
const MAX_REPORT_PAGES = 10

/** Follows the cursor so the search covers more than the first page. */
async function fetchAllReports(status?: string): Promise<{
    reports: SupportReportListItem[]
    complete: boolean
}> {
    const reports: SupportReportListItem[] = []
    let cursor: string | undefined
    for (let i = 0; i < MAX_REPORT_PAGES; i++) {
        const page = await api.support.listAdmin({
            ...(status ? { status } : {}),
            take: REPORTS_PAGE,
            ...(cursor ? { cursor } : {}),
        })
        reports.push(...page)
        if (page.length < REPORTS_PAGE) return { reports, complete: true }
        cursor = page[page.length - 1]?.id
    }
    return { reports, complete: false }
}

export default function AdminSupportPage() {
    const role = useAuthStore(selectAdminRole)
    if (!canViewAdminPage(role, 'support')) return <AdminSupportDenied />
    return <AdminSupportContent writable={canWriteAdmin(role)} />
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

function AdminSupportContent({ writable }: Readonly<{ writable: boolean }>) {
    const { t } = useTranslation()
    const [status, setStatus] = useState('all')
    const [pickedId, setPickedId] = useState<string | null>(null)
    const [query, setQuery] = useState('')

    const list = useQuery({
        queryKey: ['admin-support', status],
        queryFn: () => fetchAllReports(status === 'all' ? undefined : status),
    })

    const needle = query.trim().toLowerCase()
    const loaded = list.data?.reports
    const reports = needle
        ? (loaded ?? []).filter((r) =>
              [r.context, r.correlationId, r.guildId, r.id, r.errorCategory]
                  .filter(Boolean)
                  .join(' ')
                  .toLowerCase()
                  .includes(needle),
          )
        : loaded
    // A search or status change that hides the selected report also hides
    // its detail, so the panel never describes a report not in the list.
    const selectedId =
        pickedId !== null && reports?.some((r) => r.id === pickedId)
            ? pickedId
            : null

    const detail = useQuery({
        queryKey: ['admin-support-detail', selectedId],
        queryFn: () => api.support.getAdmin(selectedId as string),
        enabled: selectedId !== null,
    })

    return (
        <section aria-labelledby='admin-support-heading' className='space-y-5'>
            <AdminPageHeader
                id='admin-support-heading'
                title={t('support.admin.title')}
                subtitle={t('support.admin.subtitle')}
            />

            <div className='flex flex-wrap items-center gap-2'>
                <label className='relative min-w-[200px] flex-1 sm:max-w-xs'>
                    <span className='sr-only'>{t('admin.support.search')}</span>
                    <Search
                        className='pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-lucky-text-tertiary'
                        aria-hidden='true'
                    />
                    <input
                        type='search'
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={t('admin.support.search')}
                        className='lucky-focus-visible h-8 w-full rounded-md border border-lucky-border bg-lucky-bg-tertiary pl-8 pr-2 text-sm text-lucky-text-primary placeholder:text-lucky-text-tertiary'
                    />
                </label>
                {STATUS_FILTERS.map((s) => (
                    <button
                        key={s}
                        type='button'
                        aria-pressed={status === s}
                        onClick={() => setStatus(s)}
                        className={`px-3 py-1.5 rounded-sm type-meta uppercase font-semibold border transition-colors ${
                            status === s
                                ? 'bg-lucky-brand text-lucky-bg-primary border-lucky-brand'
                                : 'bg-lucky-bg-active text-lucky-text-secondary border-lucky-border hover:text-lucky-text-primary'
                        }`}
                    >
                        {t(`support.admin.status.${s}`)}
                    </button>
                ))}
            </div>

            {list.data && !list.data.complete && (
                <p className='type-meta text-lucky-text-tertiary'>
                    {t('admin.support.truncated', {
                        count: list.data.reports.length,
                    })}
                </p>
            )}

            {list.isError && (
                <div
                    className='type-body-sm text-lucky-error-text bg-lucky-error/10 border border-lucky-error/20 rounded-lg p-3'
                    role='alert'
                >
                    {t('support.admin.loadError')}
                </div>
            )}

            {!list.isError &&
            (reports?.length ?? 0) === 0 &&
            !list.isLoading ? (
                <EmptyState
                    icon={<LifeBuoy className='h-10 w-10' aria-hidden='true' />}
                    title={t('support.admin.emptyTitle')}
                    description={t('support.admin.emptyDescription')}
                />
            ) : (
                <div className='grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6'>
                    <ul className='space-y-2'>
                        {reports?.map((r) => (
                            <li key={r.id}>
                                <button
                                    onClick={() => setPickedId(r.id)}
                                    className={`w-full text-left surface-panel rounded-lg border p-3 transition-colors hover:bg-lucky-bg-active/25 ${
                                        selectedId === r.id
                                            ? 'border-lucky-brand'
                                            : 'border-lucky-border hover:border-lucky-text-tertiary'
                                    }`}
                                >
                                    <div className='flex items-center justify-between gap-2 mb-1'>
                                        <div className='flex items-center gap-2'>
                                            <StatusBadge status={r.status} />
                                            <SourceBadge report={r} />
                                        </div>
                                        {r.imageMimeType && (
                                            <ImageIcon
                                                className='h-3.5 w-3.5 text-lucky-text-tertiary'
                                                aria-label={t(
                                                    'support.admin.hasImage',
                                                )}
                                            />
                                        )}
                                    </div>
                                    <p className='type-body-sm text-lucky-text-primary line-clamp-2'>
                                        {r.context}
                                    </p>
                                    <p className='type-meta text-lucky-text-tertiary mt-1'>
                                        {new Date(r.createdAt).toLocaleString()}
                                        {r.correlationId
                                            ? ` · ${r.correlationId}`
                                            : ''}
                                    </p>
                                </button>
                            </li>
                        ))}
                    </ul>

                    <div className='surface-panel rounded-lg border border-lucky-border p-4 min-h-[200px]'>
                        {selectedId === null ? (
                            <p className='type-body-sm text-lucky-text-tertiary'>
                                {t('support.admin.selectPrompt')}
                            </p>
                        ) : detail.isLoading ? (
                            <p className='type-body-sm text-lucky-text-tertiary'>
                                {t('common.loading')}
                            </p>
                        ) : detail.data ? (
                            <div className='space-y-3'>
                                <StatusBadge status={detail.data.status} />
                                {writable && (
                                    <TriageActions
                                        key={detail.data.id}
                                        report={detail.data}
                                    />
                                )}
                                <p className='type-body text-lucky-text-primary whitespace-pre-wrap'>
                                    {detail.data.context}
                                </p>
                                <dl className='type-meta text-lucky-text-tertiary space-y-1'>
                                    {detail.data.correlationId && (
                                        <div>
                                            cid: {detail.data.correlationId}
                                        </div>
                                    )}
                                    {detail.data.guildId && (
                                        <div>
                                            {t('ui.support.guild')}:{' '}
                                            {detail.data.guildId}
                                        </div>
                                    )}
                                    {detail.data.errorCategory && (
                                        <div>
                                            {t('ui.support.category')}:{' '}
                                            {detail.data.errorCategory}
                                        </div>
                                    )}
                                    <div>
                                        {t('ui.support.surface')}:{' '}
                                        {detail.data.surface}
                                    </div>
                                </dl>
                                {detail.data.hasImage && (
                                    <img
                                        src={api.support.imageUrl(
                                            detail.data.id,
                                        )}
                                        alt={t('support.admin.imageAlt')}
                                        className='max-w-full rounded-lg border border-lucky-border'
                                    />
                                )}
                            </div>
                        ) : (
                            <p
                                className='type-body-sm text-lucky-error-text'
                                role='alert'
                            >
                                {t('support.admin.loadError')}
                            </p>
                        )}
                    </div>
                </div>
            )}
        </section>
    )
}

/** Where an inbox entry came from: the web form, the bot's /feedback, the
 * support server's help channel, or an in-bot error report. */
function reportSource(
    report: Pick<SupportReportListItem, 'surface' | 'errorCategory'>,
): 'web' | 'feedback' | 'help' | 'bot' {
    if (report.surface === 'discord') return 'help'
    if (report.errorCategory?.startsWith('feedback')) return 'feedback'
    return report.surface === 'web' ? 'web' : 'bot'
}

function SourceBadge({
    report,
}: Readonly<{
    report: Pick<SupportReportListItem, 'surface' | 'errorCategory'>
}>) {
    const { t } = useTranslation()
    return (
        <span className='inline-block px-2 py-0.5 rounded-sm type-meta uppercase font-semibold border border-lucky-border bg-lucky-bg-active text-lucky-text-secondary'>
            {t(`support.admin.source.${reportSource(report)}`)}
        </span>
    )
}

function TriageActions({
    report,
}: Readonly<{ report: SupportReportListItem }>) {
    const { t } = useTranslation()
    const client = useQueryClient()
    const [pending, setPending] = useState(false)
    const [failure, setFailure] = useState<'conflict' | 'failed' | null>(null)

    async function changeStatus(status: string) {
        setPending(true)
        setFailure(null)
        try {
            await api.support.updateStatus(
                report.id,
                report.status,
                status,
                report.revision,
            )
        } catch (error) {
            setFailure(
                error instanceof ApiError && error.status === 409
                    ? 'conflict'
                    : 'failed',
            )
        } finally {
            // A conflict or lost response can also mean the stored status changed.
            await Promise.all(
                [
                    ['admin-support'],
                    ['admin-support-detail', report.id],
                    ['admin', 'overview'],
                ].map((queryKey) => client.invalidateQueries({ queryKey })),
            )
            setPending(false)
        }
    }
    return (
        <div className='flex flex-wrap gap-2' aria-busy={pending}>
            {TRIAGE_STATES.filter((state) => state !== report.status).map(
                (state) => (
                    <button
                        type='button'
                        key={state}
                        className='lucky-focus-visible rounded-md border border-lucky-border bg-lucky-bg-active px-3 py-2 text-sm text-lucky-text-primary disabled:opacity-50'
                        disabled={pending}
                        onClick={() => void changeStatus(state)}
                    >
                        {t('support.admin.actions.' + state)}
                    </button>
                ),
            )}
            {failure && (
                <p role='alert' className='w-full text-sm'>
                    {t('support.admin.actions.' + failure)}
                </p>
            )}
        </div>
    )
}

function StatusBadge({ status }: Readonly<{ status: string }>) {
    const { t } = useTranslation()
    const tone =
        status === 'new'
            ? 'bg-lucky-brand/10 text-lucky-brand-text border-lucky-brand/20'
            : status === 'promoted'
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
