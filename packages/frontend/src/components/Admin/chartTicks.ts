/**
 * Which bucket labels to print: about seven, evenly spaced, always the last
 * one, and never two so close that they overlap.
 */
export function axisTicks(n: number, target = 7): number[] {
    if (n <= 0) return []
    const every = Math.max(1, Math.ceil(n / target))
    const ticks: number[] = []
    for (let i = 0; i < n; i += every) ticks.push(i)
    const last = n - 1
    if (ticks[ticks.length - 1] !== last) {
        // Too close to the last label: drop the earlier one.
        if (last - (ticks[ticks.length - 1] ?? 0) <= every / 2) ticks.pop()
        ticks.push(last)
    }
    return ticks
}
