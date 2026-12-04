import { useEffect, useState } from 'react'
import { api } from '@/services/api'
import type { AchievementsResponse } from '@/services/achievementsApi'

/**
 * The member's earned badges. Free for everyone, vote or not. Renders
 * nothing until there is at least one badge (or when the read fails): no
 * empty shelf, nothing that reads like a to-do list.
 */
export default function AchievementsShelf({
    language,
}: Readonly<{ language: string }>) {
    const [data, setData] = useState<AchievementsResponse | null>(null)

    useEffect(() => {
        let alive = true
        api.achievements
            .get(language)
            .then((result) => {
                if (alive) setData(result)
            })
            .catch(() => {
                if (alive) setData(null)
            })
        return () => {
            alive = false
        }
    }, [language])

    if (!data || data.achievements.length === 0) return null

    return (
        <section
            className='surface-panel space-y-3 p-6'
            aria-labelledby='achievements-heading'
        >
            <h2
                id='achievements-heading'
                className='text-lg font-semibold text-lucky-text-primary'
            >
                {data.heading}
            </h2>
            <ul className='grid gap-3 sm:grid-cols-2'>
                {data.achievements.map((badge) => (
                    <li
                        key={badge.key}
                        className='flex items-start gap-3 rounded-lg bg-lucky-bg-tertiary p-3'
                    >
                        <span
                            className='text-2xl leading-none'
                            aria-hidden='true'
                        >
                            {badge.emoji}
                        </span>
                        <div className='min-w-0'>
                            <p className='font-medium text-lucky-text-primary'>
                                {badge.name}
                            </p>
                            <p className='type-body-sm text-lucky-text-secondary'>
                                {badge.description}
                            </p>
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    )
}
