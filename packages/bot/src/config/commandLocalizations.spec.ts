import { describe, it, expect, jest } from '@jest/globals'

jest.mock('@lucky/shared/utils', () => ({ warnLog: jest.fn() }))

import {
    CHOICE_NAMES,
    COMMAND_DESCRIPTIONS,
    localizeCommandPayload,
} from './commandLocalizations'
import { HOSTED_COMMAND_NAMES } from './hostedCommands'

type Localized = { [key: string]: unknown } & {
    description_localizations?: Record<string, string>
    name_localizations?: Record<string, string>
    choices?: Localized[]
    options?: Localized[]
}

/** The payload under test is plain JSON; read it back loosely typed. */
function localize(payload: {
    name: string
    [key: string]: unknown
}): Localized {
    return localizeCommandPayload(payload) as Localized
}

describe('commandLocalizations', () => {
    it('covers every public command', () => {
        for (const name of HOSTED_COMMAND_NAMES) {
            expect(COMMAND_DESCRIPTIONS[name]).toBeDefined()
        }
    })

    it('stays inside the Discord limits and has no empty entry', () => {
        // Discord rejects the WHOLE registration when one description is
        // over 100 characters, which would leave every server without commands.
        const all = [
            ...Object.values(COMMAND_DESCRIPTIONS),
            ...Object.values(CHOICE_NAMES),
        ]
        for (const { pt, es } of all) {
            for (const text of [pt, es]) {
                expect(text.trim().length).toBeGreaterThan(0)
                expect(text.length).toBeLessThanOrEqual(100)
            }
        }
    })

    it('adds Portuguese and both Spanish locales to the command, options and choices', () => {
        const payload = localize({
            name: 'queue',
            description: 'Show and manage the current music queue',
            options: [
                {
                    name: 'action',
                    description: 'Queue action to perform',
                    choices: [
                        { name: 'Show queue', value: 'show' },
                        { name: 'Mystery', value: 'unknown' },
                    ],
                },
            ],
        })

        expect(payload.description_localizations).toEqual({
            'pt-BR': COMMAND_DESCRIPTIONS.queue.pt,
            'es-ES': COMMAND_DESCRIPTIONS.queue.es,
            'es-419': COMMAND_DESCRIPTIONS.queue.es,
        })
        const action = payload.options?.[0]
        expect(action?.description_localizations?.['pt-BR']).toBe(
            'O que fazer com a fila',
        )
        expect(action?.choices?.[0].name_localizations?.['es-419']).toBe(
            'Mostrar cola',
        )
        // A choice without an entry keeps only its English name.
        expect(action?.choices?.[1]).toEqual({
            name: 'Mystery',
            value: 'unknown',
        })
        // Names stay English: the docs and onboarding tell people to type them.
        expect(payload.name).toBe('queue')
        expect(action?.name).toBe('action')
    })

    it('walks nested subcommand groups', () => {
        const payload = localize({
            name: 'autoplay',
            description: 'Manage autoplay',
            options: [
                {
                    name: 'genre',
                    description: 'Configure genres',
                    options: [
                        {
                            name: 'add',
                            description: 'Add a genre',
                            options: [{ name: 'tag', description: 'Tag' }],
                        },
                    ],
                },
            ],
        })

        const tag = payload.options?.[0].options?.[0].options?.[0]
        expect(tag?.description_localizations?.['pt-BR']).toBe(
            COMMAND_DESCRIPTIONS['autoplay.genre.add.tag'].pt,
        )
    })

    it('leaves a command without translations untouched', () => {
        const payload = { name: 'ban', description: 'Ban a member' }
        expect(localize(payload)).toEqual(payload)
    })
})
