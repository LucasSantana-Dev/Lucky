import { reportError } from '@/lib/sentry'
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useTranslation } from 'react-i18next'
import {
    ScrollText,
    Search,
    Filter,
    X,
    ChevronLeft,
    ChevronRight,
    Info,
    AlertTriangle,
    AlertOctagon,
    Shield,
    ShieldAlert,
    Settings,
    Download,
    Clock,
} from 'lucide-react'
import Card from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import Skeleton from '@/components/ui/Skeleton'
import { toast } from 'sonner'
import { api } from '@/services/api'
import { useGuildStore } from '@/stores/guildStore'
import { cn } from '@/lib/utils'
import type { ServerLog, LogLevel } from '@/types'

const LEVEL_CONFIG: Record<
    LogLevel,
    {
        icon: React.ComponentType<{ className?: string }>
        color: string
        bg: string
    }
> = {
    info: { icon: Info, color: 'text-blue-400', bg: 'bg-blue-500/10' },
    warn: {
        icon: AlertTriangle,
        color: 'text-yellow-400',
        bg: 'bg-yellow-500/10',
    },
    error: { icon: AlertOctagon, color: 'text-red-400', bg: 'bg-red-500/10' },
    moderation: {
        icon: Shield,
        color: 'text-orange-400',
        bg: 'bg-orange-500/10',
    },
    automod: {
        icon: ShieldAlert,
        color: 'text-purple-400',
        bg: 'bg-purple-500/10',
    },
    system: {
        icon: Settings,
        color: 'text-lucky-text-secondary',
        bg: 'bg-lucky-bg-tertiary',
    },
}

function formatTimestamp(dateStr: string): string {
    const d = new Date(dateStr)
    return d.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    })
}

function LogEntry({ log, index }: { log: ServerLog; index: number }) {
    const { t } = useTranslation('serverLogs')
    const config = LEVEL_CONFIG[log.level] || LEVEL_CONFIG.info
    const Icon = config.icon

    return (
        <motion.div
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.15, delay: index * 0.015 }}
            className='flex items-start gap-3 px-4 py-3.5 hover:bg-lucky-bg-tertiary/40 transition-colors group border-b border-lucky-border/20 last:border-b-0'
        >
            <div
                className={cn(
                    'p-2 rounded-md mt-0.5 shrink-0 flex-center',
                    config.bg,
                )}
            >
                <Icon className={cn('w-3.5 h-3.5', config.color)} />
            </div>
            <div className='flex-1 min-w-0'>
                <div className='flex items-baseline gap-2 flex-wrap'>
                    <Badge
                        variant='outline'
                        className={cn(
                            'text-[8px] uppercase font-bold border-0 px-1.5 py-0.5',
                            config.bg,
                            config.color,
                        )}
                    >
                        {log.level}
                    </Badge>
                    {log.type && (
                        <code className='text-[9px] text-lucky-text-tertiary font-mono bg-lucky-bg-tertiary/50 px-1.5 py-0.5 rounded'>
                            {log.type}
                        </code>
                    )}
                </div>
                <p className='text-sm text-lucky-text-secondary mt-1.5 break-words'>
                    {log.message}
                </p>
                {(log.userName || log.channelName) && (
                    <div className='flex items-center gap-3 mt-2 text-[10px] text-lucky-text-tertiary'>
                        {log.userName && (
                            <span>
                                <span className='text-lucky-text-tertiary'>
                                    {t('userLabel')}
                                </span>{' '}
                                <span className='text-lucky-text-secondary font-medium'>
                                    {log.userName}
                                </span>
                            </span>
                        )}
                        {log.channelName && (
                            <span>
                                <span className='text-lucky-text-tertiary'>
                                    {t('channelLabel')}
                                </span>{' '}
                                <span className='text-lucky-text-secondary font-medium'>
                                    #{log.channelName}
                                </span>
                            </span>
                        )}
                    </div>
                )}
            </div>
            <div className='flex items-center gap-1.5 shrink-0 text-[10px] text-lucky-text-tertiary whitespace-nowrap'>
                <Clock className='w-3 h-3 opacity-70' />
                {formatTimestamp(log.createdAt)}
            </div>
        </motion.div>
    )
}

export default function ServerLogsPage() {
    const { t } = useTranslation('serverLogs')
    const { selectedGuild } = useGuildStore()
    const [logs, setLogs] = useState<ServerLog[]>([])
    const [total, setTotal] = useState(0)
    const [loading, setLoading] = useState(true)
    const [levelFilter, setLevelFilter] = useState<LogLevel | 'all'>('all')
    const [searchQuery, setSearchQuery] = useState('')
    const [debouncedSearch, setDebouncedSearch] = useState('')
    const [page, setPage] = useState(1)
    const [loggingEnabled, setLoggingEnabled] = useState<boolean | null>(null)
    const [savingLogging, setSavingLogging] = useState(false)
    const [loggingLoadFailed, setLoggingLoadFailed] = useState(false)
    const selectedGuildIdRef = useRef(selectedGuild?.id)
    selectedGuildIdRef.current = selectedGuild?.id
    const limit = 25
    // Mirrors the offset cap in packages/backend/src/schemas/management.ts
    // (logsSearchQuery) so the Next button never requests a page whose
    // offset the backend would reject with a 400 (cubic follow-up).
    const maxOffset = 10000

    const levelCounts = useMemo(() => {
        const counts: Partial<Record<LogLevel, number>> = {}
        for (const l of logs) {
            counts[l.level] = (counts[l.level] ?? 0) + 1
        }
        return counts
    }, [logs])

    useEffect(() => {
        const timer = setTimeout(() => setDebouncedSearch(searchQuery), 300)
        return () => clearTimeout(timer)
    }, [searchQuery])

    // Only the latest request may commit state: an older response landing
    // after a newer one would show rows for a filter the user already left.
    const latestRequestRef = useRef(0)

    const fetchLogs = useCallback(async () => {
        if (!selectedGuild?.id) {
            // Invalidate whatever is still in flight for the previous guild.
            latestRequestRef.current++
            setLoading(false)
            return
        }
        const requestId = ++latestRequestRef.current
        const isStale = () => latestRequestRef.current !== requestId
        setLoading(true)
        try {
            const res = await api.serverLogs.search(selectedGuild.id, {
                q: debouncedSearch.trim() || undefined,
                level: levelFilter !== 'all' ? levelFilter : undefined,
                limit,
                offset: (page - 1) * limit,
            })
            if (isStale()) return
            setLogs(res.data.logs)
            setTotal(res.data.total)
        } catch (error) {
            if (isStale()) return
            reportError('Failed to load logs:', error, {
                component: 'ServerLogs',
                action: 'loadLogs',
            })
            toast.error(t('loadError'))
            setLogs([])
            setTotal(0)
        } finally {
            if (!isStale()) setLoading(false)
        }
    }, [selectedGuild?.id, levelFilter, debouncedSearch, page])

    useEffect(() => {
        fetchLogs()
    }, [fetchLogs])

    useEffect(() => {
        const guildId = selectedGuild?.id
        if (!guildId) return
        let stale = false
        setLoggingEnabled(null)
        setLoggingLoadFailed(false)
        api.serverLogs
            .getSettings(guildId)
            .then((res) => {
                if (!stale) setLoggingEnabled(res.data.enabled)
            })
            .catch((error) => {
                if (stale) return
                setLoggingLoadFailed(true)
                reportError('Failed to load log settings:', error, {
                    component: 'ServerLogs',
                    action: 'loadLogSettings',
                })
            })
        return () => {
            stale = true
        }
    }, [selectedGuild?.id])

    const handleLoggingToggle = async (enabled: boolean) => {
        const guildId = selectedGuild?.id
        if (!guildId) return
        setSavingLogging(true)
        try {
            const res = await api.serverLogs.updateSettings(guildId, enabled)
            if (selectedGuildIdRef.current === guildId) {
                setLoggingEnabled(res.data.enabled)
            }
        } catch (error) {
            reportError('Failed to update log settings:', error, {
                component: 'ServerLogs',
                action: 'updateLogSettings',
            })
            toast.error(t('loggingToggleError'))
        } finally {
            setSavingLogging(false)
        }
    }
    useEffect(() => {
        setPage(1)
    }, [levelFilter, debouncedSearch])

    const maxPage = Math.floor(maxOffset / limit) + 1
    const totalPages = Math.min(Math.max(1, Math.ceil(total / limit)), maxPage)

    const handleExport = () => {
        if (!selectedGuild?.id || logs.length === 0) return
        const blob = new Blob([JSON.stringify(logs, null, 2)], {
            type: 'application/json',
        })
        const url = window.URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `${selectedGuild.name}-logs.json`
        a.click()
        window.URL.revokeObjectURL(url)
        toast.success(t('exportSuccess'))
    }

    if (!selectedGuild) {
        return (
            <div className='flex flex-col items-center justify-center h-[60vh] text-center'>
                <ScrollText className='w-16 h-16 text-lucky-text-tertiary mb-4' />
                <h2 className='type-h2 text-lucky-text-primary mb-2'>
                    {t('noServerSelected')}
                </h2>
                <p className='text-lucky-text-secondary text-sm'>
                    {t('selectServerDescription')}
                </p>
            </div>
        )
    }

    return (
        <div className='space-y-6'>
            <div className='flex items-start justify-between flex-wrap gap-3'>
                <header>
                    <h1 className='type-h1 text-lucky-text-primary'>
                        {t('title')}
                    </h1>
                    <p className='text-sm text-lucky-text-secondary mt-1'>
                        {t('subtitle', { name: selectedGuild.name })}
                    </p>
                </header>
                <div className='flex items-center gap-2'>
                    <Button
                        size='sm'
                        variant='ghost'
                        onClick={handleExport}
                        className='gap-1.5 border border-lucky-border text-lucky-text-secondary hover:text-white'
                    >
                        <Download className='w-3.5 h-3.5' /> {t('export')}
                    </Button>
                </div>
            </div>

            <Card className='p-4 border border-lucky-border'>
                <div className='flex items-start justify-between gap-4'>
                    <div>
                        <p className='text-sm font-semibold text-lucky-text-primary'>
                            {t('loggingToggle')}
                        </p>
                        <p className='text-xs text-lucky-text-secondary mt-1'>
                            {t('loggingToggleDescription')}
                        </p>
                        {loggingLoadFailed && (
                            <p
                                role='alert'
                                className='text-xs text-lucky-error-text mt-1'
                            >
                                {t('loggingSettingsLoadError')}
                            </p>
                        )}
                    </div>
                    <Switch
                        aria-label={t('loggingToggle')}
                        checked={loggingEnabled ?? false}
                        disabled={loggingEnabled === null || savingLogging}
                        onCheckedChange={handleLoggingToggle}
                    />
                </div>
            </Card>

            {}
            <Card className='p-4 space-y-3 border border-lucky-border'>
                <div className='flex items-center gap-2 text-xs font-semibold text-lucky-text-tertiary uppercase tracking-wider'>
                    <Filter className='w-4 h-4' />
                    {t('searchAndFilter')}
                </div>
                <div className='flex flex-col sm:flex-row gap-3'>
                    <div className='relative flex-1'>
                        <Search className='absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-lucky-text-tertiary' />
                        <Input
                            placeholder={t('searchPlaceholder')}
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            maxLength={200}
                            className='pl-9 bg-lucky-bg-tertiary border-lucky-border text-lucky-text-primary placeholder:text-lucky-text-tertiary'
                        />
                        {searchQuery && (
                            <button
                                onClick={() => setSearchQuery('')}
                                className='absolute right-3 top-1/2 -translate-y-1/2 text-lucky-text-tertiary hover:text-white transition-colors'
                            >
                                <X className='w-4 h-4' />
                            </button>
                        )}
                    </div>
                    <Select
                        value={levelFilter}
                        onValueChange={(value) =>
                            setLevelFilter(value as LogLevel | 'all')
                        }
                    >
                        <SelectTrigger className='sm:w-[140px] bg-lucky-bg-tertiary border-lucky-border text-lucky-text-primary'>
                            <SelectValue placeholder={t('allLevels')} />
                        </SelectTrigger>
                        <SelectContent className='bg-lucky-bg-secondary border-lucky-border'>
                            <SelectItem value='all'>
                                {t('allLevels')}
                            </SelectItem>
                            <SelectItem value='info'>{t('info')}</SelectItem>
                            <SelectItem value='warn'>
                                {t('warnings')}
                            </SelectItem>
                            <SelectItem value='error'>{t('errors')}</SelectItem>
                            <SelectItem value='moderation'>
                                {t('moderation')}
                            </SelectItem>
                            <SelectItem value='automod'>
                                {t('autoMod')}
                            </SelectItem>
                            <SelectItem value='system'>
                                {t('system')}
                            </SelectItem>
                        </SelectContent>
                    </Select>
                </div>
            </Card>

            {}
            <div className='grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3'>
                {(
                    Object.entries(LEVEL_CONFIG) as [
                        LogLevel,
                        (typeof LEVEL_CONFIG)[LogLevel],
                    ][]
                ).map(([level, config], idx) => {
                    const Icon = config.icon
                    const count = levelCounts[level] ?? 0
                    const isLead = idx < 3
                    return (
                        <button
                            key={level}
                            onClick={() =>
                                setLevelFilter(
                                    levelFilter === level ? 'all' : level,
                                )
                            }
                            className={cn(
                                'flex flex-col items-start p-3.5 rounded-lg border transition-all text-left',
                                isLead && 'lg:col-span-2',
                                levelFilter === level
                                    ? 'border-lucky-border/80 bg-lucky-bg-active'
                                    : 'border-lucky-border/40 bg-lucky-bg-secondary/50 hover:border-lucky-border/60 hover:bg-lucky-bg-tertiary/50',
                            )}
                        >
                            <div className='flex items-center gap-2 mb-2 w-full'>
                                <Icon
                                    className={cn(
                                        'w-4 h-4 shrink-0',
                                        config.color,
                                    )}
                                />
                                <p className='text-[9px] uppercase font-semibold text-lucky-text-tertiary tracking-wider'>
                                    {level}
                                </p>
                            </div>
                            <p
                                className={cn(
                                    'font-semibold text-lucky-text-primary',
                                    isLead ? 'text-2xl' : 'text-lg',
                                )}
                            >
                                {count}
                            </p>
                        </button>
                    )
                })}
            </div>

            {}
            <Card className='p-0 overflow-hidden border border-lucky-border'>
                <div className='divide-y divide-lucky-border/30'>
                    {loading ? (
                        Array.from({ length: 10 }).map((_, i) => (
                            <div
                                key={i}
                                className='flex items-start gap-3 px-4 py-3'
                            >
                                <Skeleton className='w-7 h-7 rounded-md' />
                                <div className='flex-1 space-y-2'>
                                    <Skeleton className='h-4 w-16' />
                                    <Skeleton className='h-4 w-3/4' />
                                </div>
                                <Skeleton className='h-4 w-24' />
                            </div>
                        ))
                    ) : logs.length > 0 ? (
                        <AnimatePresence mode='wait'>
                            {logs.map((log, i) => (
                                <LogEntry key={log.id} log={log} index={i} />
                            ))}
                        </AnimatePresence>
                    ) : (
                        <div className='py-16 text-center'>
                            <ScrollText className='w-12 h-12 text-lucky-text-tertiary mx-auto mb-3' />
                            <p className='text-sm text-lucky-text-secondary'>
                                {t('noLogsFound')}
                            </p>
                            <p className='text-xs text-lucky-text-tertiary mt-1'>
                                {searchQuery || levelFilter !== 'all'
                                    ? t('adjustFilters')
                                    : t('logsWillAppear')}
                            </p>
                        </div>
                    )}
                </div>

                {}
                {total > limit && (
                    <div className='flex items-center justify-between px-4 py-3 border-t border-lucky-border'>
                        <span className='text-xs text-lucky-text-tertiary'>
                            {t('ui:pagination.range', {
                                from: (page - 1) * limit + 1,
                                to: Math.min(page * limit, total),
                                total,
                            })}
                        </span>
                        <div className='flex items-center gap-1'>
                            <Button
                                size='sm'
                                variant='ghost'
                                disabled={page <= 1}
                                onClick={() => setPage((p) => p - 1)}
                                className='h-8 w-8 p-0'
                            >
                                <ChevronLeft className='w-4 h-4' />
                            </Button>
                            <span className='text-xs text-lucky-text-secondary px-2'>
                                {page}/{totalPages}
                            </span>
                            <Button
                                size='sm'
                                variant='ghost'
                                disabled={page >= totalPages}
                                onClick={() => setPage((p) => p + 1)}
                                className='h-8 w-8 p-0'
                            >
                                <ChevronRight className='w-4 h-4' />
                            </Button>
                        </div>
                    </div>
                )}
            </Card>
        </div>
    )
}
