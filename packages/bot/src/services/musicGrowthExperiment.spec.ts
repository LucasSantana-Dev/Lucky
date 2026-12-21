import { musicExperimentArm } from './musicGrowthExperiment'

const id = '100000000000000002'
const original = process.env.LUCKY_MUSIC_EXPERIMENT
afterEach(() => {
    if (original === undefined) delete process.env.LUCKY_MUSIC_EXPERIMENT
    else process.env.LUCKY_MUSIC_EXPERIMENT = original
})

it('assigns stable, campaign-specific arms and excludes the other campaign', () => {
    process.env.LUCKY_MUSIC_EXPERIMENT = 'activation'
    expect(musicExperimentArm(id, 'activation')).toBe('control')
    expect(musicExperimentArm('100000000000000001', 'activation')).toBe(
        'variant',
    )
    expect(musicExperimentArm(id, 'retention')).toBeUndefined()
    process.env.LUCKY_MUSIC_EXPERIMENT = 'retention'
    expect(musicExperimentArm(id, 'activation')).toBeUndefined()
    expect(musicExperimentArm(id, 'retention')).toBe('variant')
})

it('fails closed for missing or ambiguous campaigns and invalid snowflakes', () => {
    delete process.env.LUCKY_MUSIC_EXPERIMENT
    expect(musicExperimentArm(id, 'activation')).toBeUndefined()
    process.env.LUCKY_MUSIC_EXPERIMENT = 'activation,retention'
    expect(musicExperimentArm(id, 'activation')).toBeUndefined()
    process.env.LUCKY_MUSIC_EXPERIMENT = 'activation'
    for (const bad of [
        '',
        'abc',
        '123',
        '000000000000000000',
        '18446744073709551616',
    ]) {
        expect(musicExperimentArm(bad, 'activation')).toBeUndefined()
    }
})
