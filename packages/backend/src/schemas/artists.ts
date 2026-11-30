import { z } from 'zod'
import { guildIdParam } from './common'

const searchQuery = z.object({
    q: z.string().min(1, 'Search query is required').max(200),
})

// GET /api/artists/photos?name=A&name=B (one ranking, up to 20 names).
// Express gives a string for a single name and an array for several.
const photosQuery = z.object({
    name: z
        .union([z.string(), z.array(z.string())])
        .transform((v) => (Array.isArray(v) ? v : [v]))
        .pipe(z.array(z.string().min(1).max(200)).min(1).max(20)),
})

const preferredArtistsQuery = guildIdParam

const savePreferenceBody = z.object({
    guildId: z.string().min(1, 'Guild ID is required'),
    artistKey: z.string().min(1, 'Artist key is required').max(200),
    artistName: z.string().min(1, 'Artist name is required').max(200),
    spotifyId: z.string().nullable().optional(),
    imageUrl: z.string().nullable().optional(),
    preference: z.enum(['prefer', 'block']).default('prefer'),
})

const batchSavePreferencesBody = z.object({
    guildId: z.string().min(1, 'Guild ID is required'),
    items: z.array(
        z.object({
            artistId: z.string().min(1, 'Artist ID is required'),
            artistKey: z.string().min(1, 'Artist key is required').max(200),
            artistName: z.string().min(1, 'Artist name is required').max(200),
            imageUrl: z.string().nullable().optional(),
            preference: z.enum(['prefer', 'block']),
        }),
        { message: 'Items must be an array' },
    ),
})

const deletePreferenceQuery = guildIdParam

const deletePreferenceParams = z.object({
    artistKey: z.string().min(1, 'Artist key is required').max(200),
})

export const artistsSchemas = {
    searchQuery,
    photosQuery,
    preferredArtistsQuery,
    savePreferenceBody,
    batchSavePreferencesBody,
    deletePreferenceQuery,
    deletePreferenceParams,
}
