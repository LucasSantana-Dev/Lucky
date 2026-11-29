import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { BrandIcon, type BrandKey } from './BrandIcon'

/**
 * Button styled with the service's own colors and mark, the way each
 * service shows its "connect" buttons. Spotify asks for a black label on
 * its green; the others take white.
 */
const BRAND_BUTTON: Record<BrandKey, string> = {
    spotify:
        'bg-brand-spotify text-black hover:bg-brand-spotify-hover focus-visible:ring-brand-spotify',
    lastfm: 'bg-brand-lastfm text-white hover:bg-brand-lastfm-hover focus-visible:ring-brand-lastfm',
    twitch: 'bg-brand-twitch text-white hover:bg-brand-twitch-hover focus-visible:ring-brand-twitch',
    discord:
        'bg-brand-discord text-white hover:bg-brand-discord-hover focus-visible:ring-brand-discord',
}

export interface BrandButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    brand: BrandKey
    loading?: boolean
    size?: 'md' | 'lg'
}

const BrandButton = forwardRef<HTMLButtonElement, BrandButtonProps>(
    (
        {
            brand,
            loading = false,
            size = 'md',
            className,
            disabled,
            children,
            ...props
        },
        ref,
    ) => (
        <button
            ref={ref}
            data-brand={brand}
            disabled={disabled || loading}
            aria-busy={loading}
            className={cn(
                'inline-flex cursor-pointer items-center justify-center gap-2.5 rounded-full font-semibold transition-colors duration-150',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-lucky-surface-canvas',
                'active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60',
                size === 'lg' ? 'h-12 px-7 text-base' : 'h-11 px-6 text-sm',
                BRAND_BUTTON[brand],
                className,
            )}
            {...props}
        >
            {loading ? (
                <Loader2 className='h-5 w-5 animate-spin' aria-hidden='true' />
            ) : (
                <BrandIcon
                    brand={brand}
                    color='currentColor'
                    className='h-5 w-5'
                />
            )}
            {children}
        </button>
    ),
)
BrandButton.displayName = 'BrandButton'

export default BrandButton
