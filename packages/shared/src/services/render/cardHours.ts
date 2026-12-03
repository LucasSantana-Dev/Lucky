/** "52H", or minutes under an hour: the headline number of a story card. */
export function cardHours(seconds: number): string {
    const hours = Math.floor(seconds / 3600)
    return hours > 0 ? `${hours}H` : `${Math.floor(seconds / 60)}MIN`
}
