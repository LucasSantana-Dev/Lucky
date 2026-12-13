import { useTranslation } from 'react-i18next'
import { memo, useState, useCallback, useRef, useEffect } from 'react'
import {
    ListMusic,
    Trash2,
    GripVertical,
    ChevronDown,
    ChevronUp,
    ListStart,
} from 'lucide-react'
import Card from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import Skeleton from '@/components/ui/Skeleton'
import EmptyState from '@/components/ui/EmptyState'
import { toast } from 'sonner'
import type { TrackInfo } from '@/types'
import TrackCover from './TrackCover'
import { whyPlayedText } from './whyPlayed'

interface QueueListProps {
    tracks: TrackInfo[]
    isLoading?: boolean
    /** When true, remove/move/clear controls are inactive. */
    disabled?: boolean
    onRemove: (index: number) => void
    onMove: (from: number, to: number) => void
    onClear: () => void
}

const INITIAL_VISIBLE = 20
/** How long the clear button waits for the confirming second click. */
const CLEAR_CONFIRM_MS = 4000

export default memo(function QueueList({
    tracks,
    isLoading,
    disabled = false,
    onRemove,
    onMove,
    onClear,
}: QueueListProps) {
    const { t } = useTranslation()
    const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE)
    const visibleTracks = tracks.slice(0, visibleCount)
    const hasMore = tracks.length > visibleCount
    const dragIndexRef = useRef<number | null>(null)
    const [dropTarget, setDropTarget] = useState<number | null>(null)
    const [confirmingClear, setConfirmingClear] = useState(false)

    useEffect(() => {
        if (!confirmingClear) return
        const timer = setTimeout(
            () => setConfirmingClear(false),
            CLEAR_CONFIRM_MS,
        )
        return () => clearTimeout(timer)
    }, [confirmingClear])

    // A confirmation armed for a queue that has since emptied must not
    // clear the next one with a single click.
    useEffect(() => {
        if (tracks.length === 0) setConfirmingClear(false)
    }, [tracks.length])

    const handleMove = useCallback(
        (from: number, to: number) => {
            if (disabled || from === to) return
            onMove(from, to)
            toast.success(t('ui.music.trackMoved'))
        },
        [disabled, onMove, t],
    )

    const showMore = useCallback(() => {
        setVisibleCount((c) => Math.min(c + 20, tracks.length))
    }, [tracks.length])

    const handleDragStart = useCallback(
        (index: number) => {
            if (disabled) return
            dragIndexRef.current = index
        },
        [disabled],
    )

    const handleDragOver = useCallback(
        (e: React.DragEvent, index: number) => {
            if (disabled) return
            e.preventDefault()
            setDropTarget(index)
        },
        [disabled],
    )

    const handleDrop = useCallback(
        (index: number) => {
            if (disabled) {
                dragIndexRef.current = null
                setDropTarget(null)
                return
            }
            const from = dragIndexRef.current
            if (from !== null) handleMove(from, index)
            dragIndexRef.current = null
            setDropTarget(null)
        },
        [handleMove, disabled],
    )

    const handleDragEnd = useCallback(() => {
        dragIndexRef.current = null
        setDropTarget(null)
    }, [])

    if (isLoading) return <QueueSkeleton />

    return (
        <Card className='p-4 sm:p-6'>
            <div className='flex items-center justify-between mb-3 sm:mb-4'>
                <div className='flex items-center gap-2'>
                    <ListMusic
                        className='h-5 w-5 text-primary shrink-0'
                        aria-hidden='true'
                    />
                    <h3 className='type-title text-lucky-text-primary'>
                        {t('music.queue')}
                    </h3>
                    <span className='type-body-sm text-lucky-text-secondary tabular-nums'>
                        ({t('ui.music.trackCount', { count: tracks.length })})
                    </span>
                </div>
                {tracks.length > 0 && (
                    <Button
                        variant='ghost'
                        size='sm'
                        disabled={disabled}
                        onClick={() => {
                            if (disabled) return
                            if (!confirmingClear) {
                                setConfirmingClear(true)
                                return
                            }
                            setConfirmingClear(false)
                            onClear()
                            toast.success(t('ui.music.queueCleared'))
                        }}
                        className={`h-9 px-3 ${
                            confirmingClear
                                ? 'text-white bg-red-500/80 hover:bg-red-500'
                                : 'text-red-400 hover:text-red-300 hover:bg-red-500/10'
                        }`}
                        aria-label={
                            confirmingClear
                                ? t('ui.music.confirmClearLabel')
                                : t('ui.music.clearQueue')
                        }
                    >
                        <Trash2 className='h-4 w-4 mr-1' aria-hidden='true' />
                        <span
                            className={
                                confirmingClear ? 'inline' : 'hidden sm:inline'
                            }
                        >
                            {confirmingClear
                                ? t('ui.music.confirmClear')
                                : t('ui.music.clear')}
                        </span>
                    </Button>
                )}
            </div>

            {tracks.length === 0 ? (
                <EmptyState
                    bare
                    icon={
                        <ListMusic className='h-10 w-10' aria-hidden='true' />
                    }
                    title={t('ui.music.queueEmptyTitle')}
                    description={t('ui.music.queueEmptyDescription')}
                    className='min-h-[180px]'
                />
            ) : (
                <div role='list' aria-label={t('ui.music.queueLabel')}>
                    <div
                        className='space-y-0.5 sm:space-y-1 max-h-[60vh] sm:max-h-96 overflow-y-auto overscroll-contain'
                        style={{ contain: 'layout style' }}
                    >
                        {visibleTracks.map((track, index) => (
                            <QueueItem
                                key={`${track.id}-${index}`}
                                track={track}
                                index={index}
                                disabled={disabled}
                                isDropTarget={dropTarget === index}
                                onRemove={onRemove}
                                onMove={handleMove}
                                onDragStart={handleDragStart}
                                onDragOver={handleDragOver}
                                onDrop={handleDrop}
                                onDragEnd={handleDragEnd}
                            />
                        ))}
                    </div>
                    {hasMore && (
                        <button
                            onClick={showMore}
                            className='w-full mt-2 min-h-[44px] type-body-sm text-lucky-text-secondary hover:text-white flex items-center justify-center gap-1 rounded-lg hover:bg-lucky-bg-tertiary active:bg-lucky-bg-tertiary transition-colors'
                            aria-label={t('ui.music.showMoreLabel', {
                                count: tracks.length - visibleCount,
                            })}
                        >
                            <ChevronDown
                                className='h-4 w-4'
                                aria-hidden='true'
                            />
                            {t('ui.music.showMore', {
                                count: Math.min(
                                    20,
                                    tracks.length - visibleCount,
                                ),
                            })}
                        </button>
                    )}
                </div>
            )}
        </Card>
    )
})

function QueueSkeleton() {
    return (
        <Card className='p-4 sm:p-6'>
            <div className='flex items-center gap-2 mb-4'>
                <Skeleton className='h-5 w-5 rounded' />
                <Skeleton className='h-5 w-20' />
            </div>
            <div className='space-y-2'>
                {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className='flex items-center gap-3 p-2'>
                        <Skeleton className='h-4 w-6' />
                        <Skeleton className='h-10 w-10 rounded shrink-0' />
                        <div className='flex-1 space-y-1.5'>
                            <Skeleton className='h-4 w-3/4' />
                            <Skeleton className='h-3 w-1/2' />
                        </div>
                        <Skeleton className='h-3 w-10' />
                    </div>
                ))}
            </div>
        </Card>
    )
}

const QueueItem = memo(function QueueItem({
    track,
    index,
    disabled = false,
    isDropTarget,
    onRemove,
    onMove,
    onDragStart,
    onDragOver,
    onDrop,
    onDragEnd,
}: {
    track: TrackInfo
    index: number
    disabled?: boolean
    isDropTarget: boolean
    onRemove: (i: number) => void
    onMove: (from: number, to: number) => void
    onDragStart: (index: number) => void
    onDragOver: (e: React.DragEvent, index: number) => void
    onDrop: (index: number) => void
    onDragEnd: () => void
}) {
    const { t } = useTranslation()
    const why = whyPlayedText(t, track)
    return (
        <div
            className={`flex items-center gap-2 sm:gap-3 p-2 sm:p-3 rounded-lg hover:bg-lucky-bg-tertiary active:bg-lucky-bg-tertiary group transition-colors ${
                isDropTarget
                    ? 'ring-1 ring-lucky-red/50 bg-lucky-bg-tertiary'
                    : ''
            } ${disabled ? 'opacity-60' : ''}`}
            role='listitem'
            draggable={!disabled}
            onDragStart={() => onDragStart(index)}
            onDragOver={(e) => onDragOver(e, index)}
            onDrop={() => onDrop(index)}
            onDragEnd={onDragEnd}
        >
            <span
                className='type-meta text-lucky-text-secondary w-5 sm:w-6 text-right tabular-nums shrink-0'
                aria-hidden='true'
            >
                {index + 1}
            </span>

            <GripVertical
                className='h-4 w-4 text-lucky-text-tertiary group-hover:text-lucky-text-secondary cursor-grab shrink-0 hidden sm:block'
                aria-hidden='true'
            />

            <TrackCover thumbnail={track.thumbnail} url={track.url} />

            <div className='flex-1 min-w-0'>
                <p className='type-body font-semibold text-lucky-text-primary truncate'>
                    {track.title}
                </p>
                <p className='type-body-sm text-lucky-text-secondary truncate'>
                    {track.author}
                </p>
                {why ? (
                    <p
                        className='type-meta text-lucky-text-tertiary truncate'
                        title={why}
                    >
                        {why}
                    </p>
                ) : track.requestedBy ? (
                    <p className='type-meta text-lucky-text-tertiary truncate'>
                        {t('ui.music.addedBy', { name: track.requestedBy })}
                    </p>
                ) : null}
            </div>

            <span className='type-meta text-lucky-text-secondary tabular-nums shrink-0 hidden sm:block pointer-fine:group-hover:hidden pointer-fine:group-focus-within:hidden'>
                {track.durationFormatted}
            </span>

            {index >= 1 && (
                <QueueItemAction
                    label={t('ui.music.moveUp', { title: track.title })}
                    disabled={disabled}
                    onClick={() => onMove(index, index - 1)}
                >
                    <ChevronUp className='h-4 w-4' />
                </QueueItemAction>
            )}
            {index >= 2 && (
                <QueueItemAction
                    label={t('ui.music.playNext', { title: track.title })}
                    disabled={disabled}
                    onClick={() => onMove(index, 0)}
                >
                    <ListStart className='h-4 w-4' />
                </QueueItemAction>
            )}

            <button
                onClick={() => {
                    if (disabled) return
                    onRemove(index)
                    toast.success(t('ui.music.trackRemoved'))
                }}
                disabled={disabled}
                className='min-h-[44px] min-w-[44px] flex items-center justify-center overflow-hidden rounded hover:bg-red-500/10 active:bg-red-500/10 text-lucky-text-secondary hover:text-red-400 pointer-fine:w-0 pointer-fine:min-w-0 pointer-fine:opacity-0 pointer-fine:group-hover:w-11 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:w-11 pointer-fine:group-focus-within:opacity-100 transition-all shrink-0 disabled:opacity-40 disabled:cursor-not-allowed'
                aria-label={t('ui.music.removeTrack', { title: track.title })}
            >
                <Trash2 className='h-4 w-4' />
            </button>
        </div>
    )
})

/** A row button: always visible on touch, shown on hover or focus with a mouse. */
function QueueItemAction({
    label,
    disabled,
    onClick,
    children,
}: {
    label: string
    disabled: boolean
    onClick: () => void
    children: React.ReactNode
}) {
    return (
        <button
            type='button'
            onClick={() => {
                if (!disabled) onClick()
            }}
            disabled={disabled}
            title={label}
            aria-label={label}
            className='min-h-[44px] min-w-[36px] sm:min-w-[44px] flex items-center justify-center overflow-hidden rounded hover:bg-lucky-bg-secondary active:bg-lucky-bg-secondary text-lucky-text-secondary hover:text-white pointer-fine:w-0 pointer-fine:min-w-0 pointer-fine:opacity-0 pointer-fine:group-hover:w-11 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:w-11 pointer-fine:group-focus-within:opacity-100 transition-all shrink-0 disabled:opacity-40 disabled:cursor-not-allowed'
        >
            {children}
        </button>
    )
}
