import { partial } from '../../../tests/utils/partial.js'
import type { ChatInputCommandInteraction } from 'discord.js'
const setArtistFeedbackMock = jest.fn()
const invalidateMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({ errorLog: jest.fn() }))

jest.mock('../musicRecommendation/feedbackService', () => ({
    recommendationFeedbackService: {
        setArtistFeedback: (...args: unknown[]) =>
            setArtistFeedbackMock(...args),
    },
}))

jest.mock('./tasteProfile', () => ({
    invalidateTasteSuggestions: (...args: unknown[]) => invalidateMock(...args),
}))

jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: jest.fn(async () =>
        jest
            .requireActual<typeof import('../../i18n')>('../../i18n')
            .translatorFor('en'),
    ),
}))

import { translatorFor } from '../../i18n'
import {
    buildTasteArtistRow,
    handleTasteArtistButton,
    tasteArtistFromAuthor,
} from './tasteArtistButtons'

const t = translatorFor('en')

function click(customId: string, guildId: string | null = 'g1') {
    const interaction = {
        customId,
        guildId,
        user: { id: 'u1' },
        update: jest.fn().mockResolvedValue(undefined),
    }
    return {
        interaction,
        done: handleTasteArtistButton(partial(interaction)),
    }
}

describe('tasteArtistFromAuthor', () => {
    it('takes the main credit of the track', () => {
        expect(tasteArtistFromAuthor('Frank Ocean - Topic')).toBe('Frank Ocean')
        expect(tasteArtistFromAuthor('Beyoncé feat. JAY-Z')).toBe('Beyoncé')
        expect(tasteArtistFromAuthor('米津玄師')).toBe('米津玄師')
    })

    it('gives up on empty or overlong names', () => {
        expect(tasteArtistFromAuthor('')).toBeNull()
        expect(tasteArtistFromAuthor('!!!')).toBeNull()
        expect(tasteArtistFromAuthor('a'.repeat(90))).toBeNull()
    })
})

describe('buildTasteArtistRow', () => {
    it('offers "More of" after a like', () => {
        const row = buildTasteArtistRow(t, 'SZA', 'like')?.toJSON()
        const [more, just] = row?.components as {
            label: string
            custom_id: string
        }[]
        expect(more.label).toBe('⭐ More of SZA')
        expect(more.custom_id).toBe('taste_artist:prefer:SZA')
        expect(just.label).toBe('Just this song')
        expect(just.custom_id).toBe('taste_artist:dismiss:')
    })

    it('offers "Less of" after a dislike and shortens long labels', () => {
        const name = 'The Long Artist Name That Keeps Going On And On Forever'
        const row = buildTasteArtistRow(t, name, 'dislike')?.toJSON()
        const less = row?.components[0] as { label: string; custom_id: string }
        expect(less.label.startsWith('🚫 Less of The Long')).toBe(true)
        expect(less.label.length).toBeLessThanOrEqual(80)
        expect(less.custom_id).toBe(`taste_artist:block:${name}`)
        expect(less.custom_id.length).toBeLessThanOrEqual(100)
    })

    it('is null when the track has no usable artist', () => {
        expect(buildTasteArtistRow(t, undefined, 'like')).toBeNull()
    })
})

describe('handleTasteArtistButton', () => {
    beforeEach(() => jest.clearAllMocks())

    it('saves the artist and replaces the buttons with the confirmation', async () => {
        const { interaction, done } = click('taste_artist:prefer:Frank Ocean')
        await done

        expect(setArtistFeedbackMock).toHaveBeenCalledWith(
            'g1',
            'u1',
            'Frank Ocean',
            'prefer',
        )
        expect(invalidateMock).toHaveBeenCalledWith('g1', 'u1')
        const update = interaction.update.mock.calls[0][0]
        expect(update.components).toEqual([])
        expect(update.content).toContain(
            'autoplay will bring more **Frank Ocean**',
        )
    })

    it('blocks the artist on "Less of"', async () => {
        const { interaction, done } = click('taste_artist:block:SZA')
        await done

        expect(setArtistFeedbackMock).toHaveBeenCalledWith(
            'g1',
            'u1',
            'SZA',
            'block',
        )
        expect(interaction.update.mock.calls[0][0].content).toContain(
            "won't play **SZA**",
        )
    })

    it('"Just this song" only removes the buttons', async () => {
        const { interaction, done } = click('taste_artist:dismiss:')
        await done

        expect(setArtistFeedbackMock).not.toHaveBeenCalled()
        expect(interaction.update).toHaveBeenCalledWith({ components: [] })
    })

    it('ignores a malformed id or a DM', async () => {
        const bad = click('taste_artist:nope')
        await bad.done
        expect(bad.interaction.update).toHaveBeenCalledWith({ components: [] })

        const dm = click('taste_artist:prefer:SZA', null)
        await dm.done
        expect(setArtistFeedbackMock).not.toHaveBeenCalled()
    })

    it('says so when saving fails', async () => {
        setArtistFeedbackMock.mockRejectedValueOnce(new Error('db'))
        const { interaction, done } = click('taste_artist:prefer:SZA')
        await done

        expect(interaction.update.mock.calls[0][0].content).toBe(
            "Couldn't save that right now. Try again in a moment.",
        )
    })
})
