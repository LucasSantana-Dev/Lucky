import { isPausedOnEmpty } from './pausedOnEmpty'

type Queue = {
    guild: { id: string }
    deleted?: boolean
    node?: { isPaused(): boolean }
    options?: { leaveOnEmpty?: boolean; leaveOnEnd?: boolean }
}

type Job = {
    queue: Queue
    run: () => void
    remaining: number
    due: number
    timer?: ReturnType<typeof setTimeout>
}

function held(queue: Queue): boolean {
    return (
        queue.options?.leaveOnEmpty === false &&
        queue.options.leaveOnEnd === false &&
        isPausedOnEmpty(queue) &&
        queue.node?.isPaused() === true
    )
}

// Keep the delay relative to playback during a 24/7 empty-room hold.
// No polling, and no changes to playback or to work already in flight.
class NextTrackTimers {
    private readonly jobs = new Map<string, Job>()

    schedule(queue: Queue, remaining: number, run: () => void): void {
        if (queue.deleted) return
        this.cancel(queue.guild.id)
        const job: Job = { queue, run, remaining, due: 0 }
        this.jobs.set(queue.guild.id, job)
        if (!held(queue)) this.arm(job)
    }

    private arm(job: Job): void {
        job.due = Date.now() + job.remaining
        job.timer = setTimeout(() => {
            // A missed pause notification must not launch speculative work.
            // At this point the original delay has already elapsed.
            if (held(job.queue)) {
                job.timer = undefined
                job.remaining = 0
                return
            }
            this.jobs.delete(job.queue.guild.id)
            job.run()
        }, job.remaining)
        job.timer.unref?.()
    }

    pause(queue: Queue): void {
        const job = this.jobs.get(queue.guild.id)
        if (job?.queue !== queue || !job.timer || !held(queue)) return
        clearTimeout(job.timer)
        job.timer = undefined
        job.remaining = Math.max(0, job.due - Date.now())
    }

    resume(queue: Queue): void {
        const job = this.jobs.get(queue.guild.id)
        if (job?.queue === queue && !job.timer && !queue.deleted) this.arm(job)
    }

    cancel(guildId: string, owner?: Queue): void {
        const job = this.jobs.get(guildId)
        if (!job || (owner && owner !== job.queue)) return
        clearTimeout(job.timer)
        this.jobs.delete(guildId)
    }

    clear(): void {
        for (const id of this.jobs.keys()) this.cancel(id)
    }
}

export const spotifyTimers = new NextTrackTimers()
export const prewarmTimers = new NextTrackTimers()
export const nextTrackTimers = [spotifyTimers, prewarmTimers] as const
