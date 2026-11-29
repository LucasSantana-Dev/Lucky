import { Heart, ThumbsUp } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useVoteStatus } from '@/hooks/useVoteStatus'

const TIER_STYLES: Record<string, string> = {
    'Lucky Supporter':
        'bg-lucky-bg-secondary text-lucky-text-secondary border-lucky-border',
    'Lucky Fan':
        'bg-lucky-bg-tertiary text-lucky-text-primary border-lucky-border-strong',
    'Lucky Regular':
        'bg-[color:var(--color-lucky-purple-muted,#2a1633)] text-lucky-text-primary border-[color:var(--color-lucky-purple,#9c27b0)]',
    'Lucky Legend':
        'bg-gradient-to-r from-amber-500/20 to-amber-500/40 text-amber-200 border-amber-500/60',
}

export function VoteBadge() {
    const { t } = useTranslation()
    const { status } = useVoteStatus()

    if (!status) return null

    if (!status.tier) {
        return (
            <a
                href={status.voteUrl}
                target='_blank'
                rel='noreferrer'
                className='lucky-focus-visible hidden sm:inline-flex items-center gap-1.5 rounded-md border border-lucky-border bg-lucky-bg-secondary px-2.5 py-1.5 type-body-sm text-lucky-text-secondary hover:border-lucky-border-strong hover:bg-lucky-bg-tertiary hover:text-lucky-text-primary transition-colors'
                title={t('layout.voteForPerks')}
            >
                <ThumbsUp aria-hidden='true' className='h-3.5 w-3.5' />
                <span>{t('layout.vote')}</span>
            </a>
        )
    }

    const style =
        TIER_STYLES[status.tier.label] ?? TIER_STYLES['Lucky Supporter']

    return (
        <a
            href={status.voteUrl}
            target='_blank'
            rel='noreferrer'
            className={`lucky-focus-visible hidden sm:inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 type-body-sm transition-colors hover:brightness-110 ${style}`}
            title={t('layout.voteStreakTitle', {
                tier: status.tier.label,
                streak: status.streak,
            })}
        >
            <Heart aria-hidden='true' className='h-3.5 w-3.5 shrink-0' />
            <span className='truncate max-w-[140px]'>{status.tier.label}</span>
            <span className='type-meta opacity-70'>· {status.streak}</span>
        </a>
    )
}

export default VoteBadge
