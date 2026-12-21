import { createHash } from 'node:crypto'

/** Match get_byte(sha256(convert_to(experiment || ':' || guild_id, 'UTF8')), 0) in SQL. */
export function musicExperimentArm(
    guildId: string,
    experiment: 'activation' | 'retention',
): 'control' | 'variant' | undefined {
    if (
        process.env.LUCKY_MUSIC_EXPERIMENT !== experiment ||
        typeof guildId !== 'string' ||
        !/^[1-9]\d{16,19}$/.test(guildId) ||
        (guildId.length === 20 && guildId > '18446744073709551615')
    )
        return undefined

    const digest = createHash('sha256')
        .update(`${experiment}:${guildId}`)
        .digest()
    return digest[0] < 128 ? 'control' : 'variant'
}
