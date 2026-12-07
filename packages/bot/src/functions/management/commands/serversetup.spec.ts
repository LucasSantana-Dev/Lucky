import serversetupCommand from './serversetup'
import { interactionReply } from '../../../utils/general/interactionReply'

jest.mock('../../../utils/general/interactionReply', () => ({
    interactionReply: jest.fn(),
}))

jest.mock('@lucky/shared/utils', () => ({
    infoLog: jest.fn(),
    errorLog: jest.fn(),
}))

function createInteraction(options: {
    template: string
    mode: string | null
    withGuild?: boolean
}) {
    return {
        guild:
            options.withGuild === false
                ? null
                : {
                      id: '895505900016631839',
                      name: 'Test Guild',
                  },
        user: {
            id: '123456789',
        },
        options: {
            getString: jest.fn((name: string, required?: boolean) => {
                if (name === 'template') {
                    return options.template
                }
                if (name === 'mode') {
                    return options.mode
                }
                if (required) {
                    throw new Error(`Missing required option ${name}`)
                }
                return null
            }),
        },
        deferReply: jest.fn().mockResolvedValue(undefined),
        editReply: jest.fn().mockResolvedValue(undefined),
    } as any
}

describe('serversetup command', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('exposes template and mode options with expected choices', () => {
        const json = serversetupCommand.data.toJSON() as {
            options?: Array<{
                name: string
                choices?: Array<{ value: unknown }>
            }>
        }
        const templateOption = json.options?.find(
            (option) => option.name === 'template',
        )
        const modeOption = json.options?.find(
            (option) => option.name === 'mode',
        )

        const templateChoices =
            templateOption?.choices?.map((choice) => choice.value) ?? []
        const modeChoices =
            modeOption?.choices?.map((choice) => choice.value) ?? []

        expect(templateChoices).toEqual(['forge-space'])
        expect(modeChoices).toEqual(
            expect.arrayContaining(['apply', 'dry-run']),
        )
    })

    it('returns forge-space dry-run preview when mode is dry-run', async () => {
        const interaction = createInteraction({
            template: 'forge-space',
            mode: 'dry-run',
        })

        await serversetupCommand.execute({ interaction } as any)

        expect(interactionReply).toHaveBeenCalledWith(
            expect.objectContaining({
                interaction,
                content: expect.objectContaining({
                    content: expect.stringContaining('Forge Space dry-run'),
                    ephemeral: true,
                }),
            }),
        )
    })

    it('returns unknown template error when template is unsupported', async () => {
        const interaction = createInteraction({
            template: 'unknown-template',
            mode: 'apply',
        })

        await serversetupCommand.execute({ interaction } as any)

        expect(interactionReply).toHaveBeenCalledWith(
            expect.objectContaining({
                interaction,
                content: expect.objectContaining({
                    content: expect.stringContaining('Unknown template'),
                }),
            }),
        )
        expect(interaction.deferReply).not.toHaveBeenCalled()
    })

    it('rejects execution outside guild context', async () => {
        const interaction = createInteraction({
            template: 'forge-space',
            mode: 'apply',
            withGuild: false,
        })

        await serversetupCommand.execute({ interaction } as any)

        expect(interactionReply).toHaveBeenCalledWith(
            expect.objectContaining({
                interaction,
                content: expect.objectContaining({
                    content: expect.stringContaining(
                        'only be used in a server',
                    ),
                }),
            }),
        )
        expect(interaction.deferReply).not.toHaveBeenCalled()
    })
})
