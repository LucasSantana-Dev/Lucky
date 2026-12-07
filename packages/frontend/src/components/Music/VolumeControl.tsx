import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type CSSProperties,
} from 'react'
import { useTranslation } from 'react-i18next'
import { Volume1, Volume2, VolumeX } from 'lucide-react'

/** Volume the mute button brings back when the saved one is 0. */
const UNMUTE_FALLBACK = 50
/** How long a sent volume is shown when the bot never reports it back. */
export const DRAFT_TIMEOUT_MS = 5000

interface VolumeControlProps {
    /** Volume the bot reports, 0 to 100. */
    volume: number
    disabled?: boolean
    onChange: (volume: number) => void
}

function clampVolume(value: number): number {
    if (!Number.isFinite(value)) return UNMUTE_FALLBACK
    return Math.min(100, Math.max(0, Math.round(value)))
}

/**
 * Volume slider for the web player. While it is dragged it follows the hand
 * and sends one command when the drag ends (pointer up, key up or blur): a
 * command per pixel used to lock every control mid drag and the thumb jumped
 * back to the old value until the bot answered. When idle it follows the
 * volume the bot reports, so a change made in Discord shows up here.
 */
export default function VolumeControl({
    volume,
    disabled = false,
    onChange,
}: VolumeControlProps) {
    const { t } = useTranslation()
    const reported = clampVolume(volume)
    const [draft, setDraft] = useState<number | null>(null)
    const lastSentRef = useRef<number | null>(null)
    const restoreRef = useRef(reported > 0 ? reported : UNMUTE_FALLBACK)
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    const clearTimer = useCallback(() => {
        if (timerRef.current !== null) {
            clearTimeout(timerRef.current)
            timerRef.current = null
        }
    }, [])

    useEffect(() => clearTimer, [clearTimer])

    useEffect(() => {
        if (reported > 0) restoreRef.current = reported
        // The bot caught up with what was sent: stop showing the draft.
        if (draft !== null && lastSentRef.current === reported) {
            lastSentRef.current = null
            clearTimer()
            setDraft(null)
        }
    }, [reported, draft, clearTimer])

    const shown = draft ?? reported

    const commit = useCallback(
        (value: number) => {
            const next = clampVolume(value)
            if (next === reported && lastSentRef.current === null) {
                setDraft(null)
                return
            }
            if (lastSentRef.current === next) return
            lastSentRef.current = next
            setDraft(next)
            onChange(next)
            // A refused or lost command never comes back: fall back to what
            // the bot reports instead of showing the sent value forever.
            clearTimer()
            timerRef.current = setTimeout(() => {
                timerRef.current = null
                lastSentRef.current = null
                setDraft(null)
            }, DRAFT_TIMEOUT_MS)
        },
        [onChange, reported, clearTimer],
    )

    const commitDraft = useCallback(() => {
        if (draft !== null) commit(draft)
    }, [commit, draft])

    const Icon = shown === 0 ? VolumeX : shown < 50 ? Volume1 : Volume2

    return (
        <div className='flex items-center gap-3'>
            <button
                type='button'
                onClick={() => commit(shown === 0 ? restoreRef.current : 0)}
                disabled={disabled}
                className='p-1 rounded-md text-lucky-text-tertiary hover:text-lucky-text-primary transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lucky-focus'
                aria-label={
                    shown === 0 ? t('ui.music.unmute') : t('ui.music.mute')
                }
            >
                <Icon className='h-4 w-4' aria-hidden='true' />
            </button>
            <input
                type='range'
                min={0}
                max={100}
                step={1}
                value={shown}
                onChange={(e) => {
                    const next = clampVolume(Number(e.target.value))
                    lastSentRef.current = null
                    setDraft(next)
                    // A drag whose release never reaches the input (a touch
                    // cancelled by a scroll) is still sent once it rests.
                    clearTimer()
                    timerRef.current = setTimeout(() => {
                        timerRef.current = null
                        commit(next)
                    }, DRAFT_TIMEOUT_MS)
                }}
                onPointerUp={commitDraft}
                onPointerCancel={commitDraft}
                onKeyUp={commitDraft}
                onBlur={commitDraft}
                disabled={disabled}
                className='lucky-range flex-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed'
                style={{ '--range-fill': `${shown}%` } as CSSProperties}
                aria-label={t('music.volume')}
                aria-valuetext={`${shown}%`}
            />
            <span
                className='type-meta text-lucky-text-secondary w-9 text-right tabular-nums'
                aria-hidden='true'
            >
                {shown}%
            </span>
        </div>
    )
}
