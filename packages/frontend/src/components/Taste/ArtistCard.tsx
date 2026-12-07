import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
    Ban,
    Heart,
    ListPlus,
    MoreHorizontal,
    Play,
    Sparkles,
    X,
} from 'lucide-react'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { avatarFallback } from '@/lib/artistAvatar'
import { capitalizeWords, cn } from '@/lib/utils'

export type TastePreference = 'prefer' | 'block' | null

interface ArtistCardProps {
    name: string
    imageUrl?: string | null
    /** Second line under the name (plays, "Você curte", ...). */
    subtitle?: string
    preference: TastePreference
    /** Opens the "similar to" shelf for this artist. */
    onOpen?: () => void
    onPrefer: () => void
    onBlock: () => void
    /** Plays a song by this artist now; shows "Play now" in the menu. */
    onPlayNow?: () => void
    /** Queues a song by this artist; shows "Add to queue" in the menu. */
    onQueue?: () => void
    /**
     * Edit mode: a red X on the photo removes the artist in one tap, and the
     * other actions step aside.
     */
    onRemove?: () => void
    size?: 'md' | 'lg'
}

const SIZE = {
    md: 'w-28 sm:w-32',
    lg: 'w-32 sm:w-40',
}

/**
 * Round artist card for the taste shelves: photo, name, a muted second line
 * and two actions that save at once (like and "don't recommend"). The actions
 * stay visible on touch screens and show on hover or focus with a mouse.
 */
export default function ArtistCard({
    name,
    imageUrl,
    subtitle,
    preference,
    onOpen,
    onPrefer,
    onBlock,
    onPlayNow,
    onQueue,
    onRemove,
    size = 'md',
}: ArtistCardProps) {
    const { t } = useTranslation('preferredArtists')
    const [broken, setBroken] = useState(false)
    const [loaded, setLoaded] = useState(false)
    useEffect(() => {
        setBroken(false)
        setLoaded(false)
    }, [imageUrl])

    const label = capitalizeWords(name)
    const fallback = avatarFallback(label)
    const showImage = Boolean(imageUrl) && !broken
    const liked = preference === 'prefer'
    const blocked = preference === 'block'

    return (
        <div
            className={cn(
                'group/card relative shrink-0 snap-start',
                SIZE[size],
            )}
            data-testid='artist-card'
        >
            <button
                type='button'
                onClick={onOpen}
                disabled={!onOpen}
                aria-label={
                    onOpen ? t('openSimilar', { name: label }) : undefined
                }
                className='lucky-focus-visible block w-full rounded-full disabled:cursor-default'
            >
                <span
                    className={cn(
                        'relative block aspect-square w-full overflow-hidden rounded-full bg-lucky-bg-tertiary transition-transform duration-200 motion-safe:group-hover/card:scale-[1.03]',
                        blocked && 'opacity-40 grayscale',
                    )}
                >
                    {(!showImage || !loaded) && (
                        <span
                            data-testid='artist-fallback'
                            aria-hidden='true'
                            className={cn(
                                'absolute inset-0 flex items-center justify-center text-2xl font-semibold tracking-wide',
                                showImage && 'animate-pulse',
                            )}
                            style={{
                                backgroundColor: `hsl(${fallback.hue} 28% 24%)`,
                                color: `hsl(${fallback.hue} 45% 82%)`,
                            }}
                        >
                            {fallback.initials}
                        </span>
                    )}
                    {showImage && (
                        <img
                            src={imageUrl ?? undefined}
                            alt=''
                            loading='lazy'
                            referrerPolicy='no-referrer'
                            onLoad={() => setLoaded(true)}
                            onError={() => setBroken(true)}
                            className={cn(
                                'relative h-full w-full object-cover transition-opacity duration-200',
                                loaded ? 'opacity-100' : 'opacity-0',
                            )}
                        />
                    )}
                </span>
            </button>

            {onRemove ? (
                <button
                    type='button'
                    onClick={onRemove}
                    aria-label={t('removeArtist', { name: label })}
                    className='lucky-focus-visible absolute right-0 top-0 rounded-full bg-lucky-error p-2 text-white shadow-md ring-2 ring-lucky-bg-primary transition-transform hover:scale-110 sm:right-1 sm:top-1'
                >
                    <X className='h-4 w-4' aria-hidden='true' />
                </button>
            ) : (
                <div className='absolute right-0 top-0 flex flex-col gap-1.5 sm:right-1 sm:top-1'>
                    <button
                        type='button'
                        onClick={onPrefer}
                        aria-pressed={liked}
                        aria-label={
                            liked
                                ? t('unlikeArtist', { name: label })
                                : t('likeArtist', { name: label })
                        }
                        className={cn(
                            'lucky-focus-visible rounded-full p-2 ring-1 transition-[opacity,background-color]',
                            liked
                                ? 'bg-lucky-brand-strong text-white ring-transparent opacity-100'
                                : 'bg-lucky-bg-primary/90 text-lucky-text-secondary ring-lucky-border hover:bg-lucky-brand-strong hover:text-white [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/card:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100',
                        )}
                    >
                        <Heart
                            className={cn(
                                'h-4 w-4',
                                liked &&
                                    'fill-current motion-safe:animate-heart-pop',
                            )}
                            aria-hidden='true'
                        />
                    </button>
                    <button
                        type='button'
                        onClick={onBlock}
                        aria-pressed={blocked}
                        aria-label={
                            blocked
                                ? t('unblockArtist', { name: label })
                                : t('blockArtistNamed', { name: label })
                        }
                        className={cn(
                            'lucky-focus-visible rounded-full p-2 ring-1 transition-[opacity,background-color]',
                            blocked
                                ? 'bg-lucky-error text-white ring-transparent opacity-100'
                                : 'bg-lucky-bg-primary/90 text-lucky-text-secondary ring-lucky-border hover:bg-lucky-error hover:text-white [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/card:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100',
                        )}
                    >
                        <Ban className='h-4 w-4' aria-hidden='true' />
                    </button>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button
                                type='button'
                                aria-label={t('moreOptions', { name: label })}
                                className='lucky-focus-visible rounded-full bg-lucky-bg-primary/90 p-2 text-lucky-text-secondary ring-1 ring-lucky-border transition-opacity hover:text-lucky-text-primary data-[state=open]:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/card:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100'
                            >
                                <MoreHorizontal
                                    className='h-4 w-4'
                                    aria-hidden='true'
                                />
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align='end' className='min-w-48'>
                            {onPlayNow && (
                                <DropdownMenuItem onSelect={onPlayNow}>
                                    <Play
                                        className='h-4 w-4'
                                        aria-hidden='true'
                                    />
                                    {t('playNow')}
                                </DropdownMenuItem>
                            )}
                            {onQueue && (
                                <DropdownMenuItem onSelect={onQueue}>
                                    <ListPlus
                                        className='h-4 w-4'
                                        aria-hidden='true'
                                    />
                                    {t('addToQueue')}
                                </DropdownMenuItem>
                            )}
                            {onOpen && (
                                <DropdownMenuItem onSelect={onOpen}>
                                    <Sparkles
                                        className='h-4 w-4'
                                        aria-hidden='true'
                                    />
                                    {t('showSimilar')}
                                </DropdownMenuItem>
                            )}
                            {(onPlayNow || onQueue || onOpen) && (
                                <DropdownMenuSeparator />
                            )}
                            <DropdownMenuItem onSelect={onPrefer}>
                                <Heart
                                    className={cn(
                                        'h-4 w-4',
                                        liked && 'fill-current',
                                    )}
                                    aria-hidden='true'
                                />
                                {liked ? t('unlike') : t('like')}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={onBlock}>
                                <Ban className='h-4 w-4' aria-hidden='true' />
                                {blocked ? t('unblock') : t('blockArtist')}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            )}

            <p
                className='mt-3 line-clamp-2 text-center type-body-sm font-medium text-lucky-text-primary'
                title={label}
            >
                {label}
            </p>
            {subtitle && (
                <p className='mt-0.5 truncate text-center text-xs text-lucky-text-tertiary'>
                    {subtitle}
                </p>
            )}
        </div>
    )
}
