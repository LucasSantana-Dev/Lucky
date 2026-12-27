import { getLandingAddUrl } from '@/lib/discord'
import { BrandIcon } from '@/components/ui/BrandIcon'
import { useTranslation } from 'react-i18next'
import type { Join } from '@/lib/joinedServer'

/** Guide a possible add return without treating the URL as proof. */
export function JoinedIntro({ guildId }: Join) {
    const { t } = useTranslation()
    return (
        <>
            <h1 className='mb-6 max-w-[18ch] text-[clamp(2rem,7vw,3.8rem)] font-extrabold leading-[1.05] tracking-[-0.02em] [word-spacing:0.05em] text-balance text-lucky-text-strong break-words'>
                <span className='block'>
                    {t('landing.joined.headlineLine1')}
                </span>
                <span className='block text-lucky-brand-text'>
                    {t('landing.joined.headlineLine2')}
                </span>
            </h1>
            <ol className='mb-8 max-w-[52ch] list-decimal space-y-2 pl-5 text-base text-lucky-text-body leading-relaxed md:text-lg'>
                <li>{t('landing.joined.stepVoice')}</li>
                <li>{t('landing.joined.stepPlay')}</li>
            </ol>
            <a
                href={`https://discord.com/channels/${guildId ?? '@me'}`}
                target='_blank'
                rel='noopener noreferrer'
                className='inline-flex h-11 items-center justify-center gap-2 rounded-full bg-lucky-brand-strong px-5 text-base font-bold text-white hover:bg-lucky-brand-deep transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lucky-focus focus-visible:ring-offset-2 focus-visible:ring-offset-lucky-surface-canvas active:scale-[0.98]'
            >
                <BrandIcon
                    brand='discord'
                    color='currentColor'
                    className='h-5 w-5'
                />
                {t(
                    guildId
                        ? 'landing.joined.ctaServer'
                        : 'landing.joined.ctaDiscord',
                )}
            </a>
            <p className='mt-4 text-sm text-lucky-text-body'>
                {t('landing.joined.missing')}{' '}
                <a
                    href={getLandingAddUrl()}
                    target='_blank'
                    rel='noopener noreferrer'
                    className='font-semibold text-lucky-brand-text underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4'
                >
                    {t('landing.joined.retry')}
                </a>
            </p>
        </>
    )
}
