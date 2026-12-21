import { translatorFor } from '../i18n/index'
import { buildOnboardingEmbed } from './onboardingEmbed'

describe('buildOnboardingEmbed', () => {
    it('renders the English onboarding embed', () => {
        const t = translatorFor('en')
        expect(buildOnboardingEmbed(t).toJSON()).toMatchSnapshot()
    })

    it('renders the pt-BR onboarding embed', () => {
        const t = translatorFor('pt-BR')
        expect(buildOnboardingEmbed(t).toJSON()).toMatchSnapshot()
    })

    it('renders the es onboarding embed', () => {
        const t = translatorFor('es')
        expect(buildOnboardingEmbed(t).toJSON()).toMatchSnapshot()
    })

    it('embed description mentions /play and recap (en)', () => {
        const t = translatorFor('en')
        const embed = buildOnboardingEmbed(t).toJSON()
        expect(embed.description).toMatch(/\/play/)
        expect(embed.description).toMatch(/recap/)
    })

    it('embed description mentions /play and recap (pt-BR)', () => {
        const t = translatorFor('pt-BR')
        const embed = buildOnboardingEmbed(t).toJSON()
        expect(embed.description).toMatch(/\/play/)
        expect(embed.description).toMatch(/recap/)
    })

    it('embed description mentions /play and recap (es)', () => {
        const t = translatorFor('es')
        const embed = buildOnboardingEmbed(t).toJSON()
        expect(embed.description).toMatch(/\/play/)
        expect(embed.description).toMatch(/resumen|recap/)
    })

    it('embed description never contains invite or vote CTA (en)', () => {
        const t = translatorFor('en')
        const embed = buildOnboardingEmbed(t).toJSON()
        expect(embed.description!.toLowerCase()).not.toMatch(/invite|vote/)
    })

    it('embed description never contains invite or vote CTA (pt-BR)', () => {
        const t = translatorFor('pt-BR')
        const embed = buildOnboardingEmbed(t).toJSON()
        expect(embed.description!.toLowerCase()).not.toMatch(
            /invite|convid|vot/,
        )
    })

    it('embed description never contains invite or vote CTA (es)', () => {
        const t = translatorFor('es')
        const embed = buildOnboardingEmbed(t).toJSON()
        expect(embed.description!.toLowerCase()).not.toMatch(/invit|vot/)
    })
})

it.each(['en', 'pt-BR', 'es'] as const)(
    'changes only the activation title in %s',
    (locale) => {
        const t = translatorFor(locale)
        const base = buildOnboardingEmbed(t).toJSON()
        const title = t('music.onboarding.activationTitle')
        expect(title).toContain(
            t('music.onboarding.playButton').replace('▶ ', ''),
        )
        expect(buildOnboardingEmbed(t, 'control').toJSON()).toEqual(base)
        expect(buildOnboardingEmbed(t, 'variant').toJSON()).toEqual({
            ...base,
            title,
        })
    },
)
