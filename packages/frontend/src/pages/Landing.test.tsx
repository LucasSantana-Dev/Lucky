import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import {
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from '@testing-library/react'
import i18n from '@/lib/i18n'
import Landing from './Landing'
import { useAuthStore } from '@/stores/authStore'
import { usePageMetadata } from '@/hooks/usePageMetadata'
import { useReducedMotion } from 'framer-motion'
import { api } from '@/services/api'

vi.mock('@/stores/authStore')
vi.mock('@/hooks/usePageMetadata')
vi.mock('framer-motion', async () => {
    const React = await import('react')
    const passthrough = (tag: string) =>
        React.forwardRef(({ children, ...props }: any, ref: any) =>
            React.createElement(tag, { ...props, ref }, children),
        )
    return {
        motion: new Proxy({}, { get: (_t, prop: string) => passthrough(prop) }),
        AnimatePresence: ({ children }: any) => children,
        useReducedMotion: vi.fn(() => false),
    }
})
vi.mock('@/services/api')

const mockLogin = vi.fn()

type StatsFixture = {
    totalGuilds: number
    totalUsers: number
    uptimeSeconds: number
    serversOnline: number
}

function setupMocks(overrides?: {
    prefersReducedMotion?: boolean
    statsData?: StatsFixture
    statsError?: Error
}) {
    const {
        prefersReducedMotion = false,
        statsData = {
            totalGuilds: 240,
            totalUsers: 18_400,
            uptimeSeconds: 86_400,
            serversOnline: 1,
        },
        statsError,
    } = overrides || {}

    vi.mocked(useAuthStore).mockImplementation(((
        selector?: (value: unknown) => unknown,
    ) => {
        const state = { login: mockLogin }
        return selector ? selector(state) : state
    }) as typeof useAuthStore)

    vi.mocked(usePageMetadata).mockImplementation(() => undefined)
    vi.mocked(useReducedMotion).mockReturnValue(prefersReducedMotion)

    vi.mocked(api).stats = {
        getPublic: statsError
            ? vi.fn().mockRejectedValue(statsError)
            : vi.fn().mockResolvedValue({ data: statsData }),
    } as any
}

describe('Landing', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        setupMocks()
        // Mock the Discord client ID env var for tests
        ;(import.meta.env as Record<string, unknown>).VITE_DISCORD_CLIENT_ID =
            '962198089161134131'
    })

    test('sets page metadata on mount', () => {
        render(<Landing />)
        expect(usePageMetadata).toHaveBeenCalledWith({
            title: expect.stringMatching(/discord music bot/i),
            description: expect.stringMatching(/autoplay/i),
        })
    })

    test('renders the hero pitch: taste-learning autoplay, no DJ needed', () => {
        render(<Landing />)
        expect(
            screen.getByText(/Learns your server's taste\./i),
        ).toBeInTheDocument()
        expect(
            screen.getByText(/Keeps the call playing\./i),
        ).toBeInTheDocument()
        expect(screen.getByText(/No DJ needed\./i)).toBeInTheDocument()
    })

    test('never renders YouTube or self-host anywhere on the page', () => {
        render(<Landing />)
        const bodyText = document.body.textContent ?? ''
        expect(bodyText).not.toMatch(/youtube/i)
        expect(bodyText).not.toMatch(/self-host/i)
    })

    test('renders top nav wordmark and keeps source code only in the footer', () => {
        render(<Landing />)
        const wordmarks = screen.getAllByText('lucky')
        expect(wordmarks.length).toBeGreaterThanOrEqual(1)
        expect(
            screen.queryByRole('link', { name: /^github$/i }),
        ).not.toBeInTheDocument()
        expect(
            screen.getByRole('link', { name: /Source code/i }),
        ).toHaveAttribute('href', 'https://github.com/LucasSantana-Dev/Lucky')
    })

    test('renders hero with cat logo, eyebrow and headline', () => {
        render(<Landing />)
        const logos = screen.getAllByAltText('Lucky')
        expect(logos.length).toBeGreaterThanOrEqual(2)
        expect(screen.getByText('Free Discord music bot')).toBeInTheDocument()
        expect(screen.queryByText(/Open source/i)).not.toBeInTheDocument()
        expect(
            screen.getByText(/Learns your server's taste\./i),
        ).toBeInTheDocument()
        expect(
            screen.getByText(/Keeps the call playing\./i),
        ).toBeInTheDocument()
    })

    test('renders Add to Discord primary CTA in hero and nav via the attributed add route', () => {
        render(<Landing />)
        const inviteLinks = screen.getAllByRole('link', {
            name: /Add to Discord/i,
        })
        expect(inviteLinks.length).toBeGreaterThanOrEqual(3)
        inviteLinks.forEach((link) => {
            expect(link).toHaveAttribute(
                'href',
                expect.stringMatching(/\/api\/add\?source=landing$/),
            )
            expect(link).toHaveAttribute('target', '_blank')
            expect(link).toHaveAttribute('rel', 'noopener noreferrer')
        })
    })

    test('CTA never links straight to discord.com so the landing source is recorded', () => {
        // The OAuth authorize URL (and its public default client id) is now
        // built by the backend /api/add route; see backend invite.test.ts.
        render(<Landing />)
        const inviteLinks = screen.getAllByRole('link', {
            name: /Add to Discord/i,
        })
        expect(inviteLinks.length).toBeGreaterThanOrEqual(3)
        inviteLinks.forEach((link) => {
            expect(link.getAttribute('href')).not.toContain('discord.com')
            expect(link.getAttribute('href')).toContain('source=landing')
        })
    })

    test('every dashboard button triggers login', () => {
        render(<Landing />)
        const buttons = screen.getAllByRole('button', { name: /dashboard/i })
        // Header (short and long label) and hero.
        expect(buttons).toHaveLength(2)
        buttons.forEach((button) => fireEvent.click(button))
        expect(mockLogin).toHaveBeenCalledTimes(2)
    })

    test('the header dashboard button is not hidden on phones', () => {
        render(<Landing />)
        const header = screen.getAllByRole('banner')[0]
        const button = header.querySelector('button')
        expect(button).not.toBeNull()
        expect(button?.className).not.toMatch(/(^|\s)hidden(\s|$)/)
    })

    test('footer links the page in each language and switches on click', async () => {
        setupMocks()
        render(<Landing />)
        const nav = screen.getByRole('navigation', { name: 'Language' })
        const links = within(nav).getAllByRole('link')
        expect(links.map((a) => a.getAttribute('href'))).toEqual([
            '/',
            '/pt',
            '/es',
        ])
        expect(links[0]).toHaveAttribute('aria-current', 'true')

        // Not prevented: the browser opens the link in a new tab.
        expect(fireEvent.click(links[2]!, { ctrlKey: true })).toBe(true)
        fireEvent.click(links[2]!)
        await waitFor(() => expect(i18n.language).toBe('es'))
        await i18n.changeLanguage('en')
    })

    test('footer links to the dashboard', () => {
        render(<Landing />)
        expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute(
            'href',
            '/music',
        )
    })

    test('renders the now playing demo instead of a repo card', async () => {
        render(<Landing />)
        expect(screen.getByText('Now playing')).toBeInTheDocument()
        expect(
            screen.getByAltText(/Lucky playing a song in Discord/i),
        ).toHaveAttribute('src', '/lucky-play-demo.webp')
        expect(
            screen.queryByText('LucasSantana-Dev / Lucky'),
        ).not.toBeInTheDocument()
        await waitFor(() => {
            expect(screen.getByText('servers')).toBeInTheDocument()
            expect(screen.getByText('people reached')).toBeInTheDocument()
        })
    })

    test('hero fetches and displays stats from api', async () => {
        render(<Landing />)
        await waitFor(() => expect(api.stats.getPublic).toHaveBeenCalled())
        await waitFor(() => expect(screen.getByText('240')).toBeInTheDocument())
    })

    test('hero stats show ellipsis while loading', () => {
        setupMocks()
        vi.mocked(api).stats = {
            getPublic: vi.fn(() => new Promise(() => {})),
        } as any
        render(<Landing />)
        const ellipses = screen.getAllByText('…')
        expect(ellipses.length).toBeGreaterThanOrEqual(2)
    })

    test('renders features section with four music-first items', () => {
        render(<Landing />)
        expect(
            screen.getByText(/Music with smart autoplay/i),
        ).toBeInTheDocument()
        expect(
            screen.getByText(/Weekly recap, automatically/i),
        ).toBeInTheDocument()
        expect(
            screen.getByText(/Effects, lyrics and 24\/7 included/i),
        ).toBeInTheDocument()
        expect(
            screen.getByText(/Speaks your server's language/i),
        ).toBeInTheDocument()
        expect(
            screen.queryByText(/Moderation that doesn't sleep/i),
        ).not.toBeInTheDocument()
        expect(screen.queryByText(/Custom commands/i)).not.toBeInTheDocument()
        expect(screen.queryByText(/Embed builder/i)).not.toBeInTheDocument()
    })

    test('renders command list with the music commands', () => {
        render(<Landing />)
        expect(screen.getByText('/play')).toBeInTheDocument()
        expect(screen.getByText('/autoplay')).toBeInTheDocument()
        expect(screen.getByText('/queue')).toBeInTheDocument()
        expect(screen.getByText('/skip')).toBeInTheDocument()
        expect(screen.getByText('/lyrics')).toBeInTheDocument()
        expect(screen.getByText('/recap')).toBeInTheDocument()
        expect(screen.getByText('/247')).toBeInTheDocument()
        expect(screen.queryByText('/mod ban')).not.toBeInTheDocument()
        expect(screen.queryByText('/automod')).not.toBeInTheDocument()
        expect(screen.queryByText('/cc create')).not.toBeInTheDocument()
        expect(screen.getAllByText(/music/i).length).toBeGreaterThanOrEqual(2)
        expect(
            screen.getByText('+ more commands with /help'),
        ).toBeInTheDocument()
    })

    test('drops the developer stack and open source sections', () => {
        render(<Landing />)
        expect(screen.queryByText('lucky-backend')).not.toBeInTheDocument()
        expect(screen.queryByText(/nginx/i)).not.toBeInTheDocument()
        expect(screen.queryByText(/docker compose/i)).not.toBeInTheDocument()
        expect(
            screen.queryByText(/Open source under ISC/i),
        ).not.toBeInTheDocument()
    })

    test('renders closing call to action and footer copyright', () => {
        render(<Landing />)
        expect(screen.getByText(/Put Lucky in your call/i)).toBeInTheDocument()
        expect(screen.getByText(/© 2026 Lucky\./)).toBeInTheDocument()
    })

    test('renders footer with Terms, Privacy and Discord support links', () => {
        render(<Landing />)
        expect(screen.getByRole('link', { name: /Terms/i })).toHaveAttribute(
            'href',
            '/terms',
        )
        expect(screen.getByRole('link', { name: /Privacy/i })).toHaveAttribute(
            'href',
            '/privacy',
        )
        const supportLink = screen.getByRole('link', {
            name: /Support server/i,
        })
        expect(supportLink).toHaveAttribute('target', '_blank')
        expect(supportLink).toHaveAttribute('rel', 'noreferrer')
    })

    test('logs and recovers when stats fetch rejects', async () => {
        const errorSpy = vi
            .spyOn(console, 'error')
            .mockImplementation(() => undefined)
        try {
            setupMocks({ statsError: new Error('boom') })
            render(<Landing />)
            await waitFor(() => expect(errorSpy).toHaveBeenCalled())
        } finally {
            errorSpy.mockRestore()
        }
    })

    test('respects prefers-reduced-motion', () => {
        setupMocks({ prefersReducedMotion: true })
        render(<Landing />)
        expect(
            screen.getByText(/Learns your server's taste\./i),
        ).toBeInTheDocument()
    })

    test('shows zero stats correctly when api returns zeros', async () => {
        setupMocks({
            statsData: {
                totalGuilds: 0,
                totalUsers: 0,
                uptimeSeconds: 0,
                serversOnline: 0,
            },
        })
        render(<Landing />)
        await waitFor(() => expect(api.stats.getPublic).toHaveBeenCalled())
        const zeros = await screen.findAllByText('0')
        // Two honest stats (servers/people): both come straight from the
        // API, so totalGuilds=0 + totalUsers=0 render '0'.
        expect(zeros.length).toBeGreaterThanOrEqual(2)
    })

    test('hero hides the stats when the stats fetch fails', async () => {
        setupMocks({ statsError: new Error('stats unavailable') })
        render(<Landing />)
        await waitFor(() => expect(api.stats.getPublic).toHaveBeenCalled())
        // No stale 0 placeholder: unavailable stats are left out.
        await waitFor(() =>
            expect(screen.queryByText('servers')).not.toBeInTheDocument(),
        )
    })
})

describe('Landing after adding the bot', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        setupMocks()
    })
    afterEach(() => {
        window.history.replaceState(null, '', '/')
    })

    const open = async (search: string) => {
        window.history.replaceState(null, '', `/${search}`)
        render(<Landing />)
        await waitFor(() => expect(api.stats.getPublic).toHaveBeenCalled())
        return screen.getByRole('heading', { level: 1 })
    }

    function expectRecovery() {
        const invites = document.querySelectorAll('a[href*="/api/add"]')
        expect(invites).toHaveLength(1)
        expect(invites[0]).toHaveAttribute('href', '/api/add?source=landing')
        expect(invites[0]).toHaveAttribute('rel', 'noopener noreferrer')
    }

    test('offers first play and a single recovery link on a simulated add callback', async () => {
        const heading = await open('?added=1&guild=123456789012345678')
        expect(heading).toHaveTextContent('Play your first song')
        expect(
            screen.getByText(/Type \/play and a song name/i),
        ).toBeInTheDocument()
        expect(
            screen.getByRole('link', { name: 'Open your server' }),
        ).toHaveAttribute(
            'href',
            'https://discord.com/channels/123456789012345678',
        )
        expectRecovery()
    })

    test.each([
        ['en', 'If Lucky is already on your server', 'Add Lucky to Discord'],
        [
            'pt-BR',
            'Se o Lucky já estiver no servidor',
            'Adicionar o Lucky ao Discord',
        ],
        ['es', 'Si Lucky ya está en tu servidor', 'Añadir Lucky a Discord'],
    ])(
        'a forged numeric guild is only a navigation hint in %s',
        async (locale, condition, retry) => {
            await i18n.changeLanguage(locale)
            try {
                await open(
                    '?added=1&guild=999999999999999999&redirect=https://example.invalid',
                )
                expect(
                    screen.getByText(condition, { exact: false }),
                ).toBeInTheDocument()
                expect(
                    screen.getByRole('link', { name: retry }),
                ).toHaveAttribute('href', '/api/add?source=landing')
                expect(
                    document.querySelector(
                        'a[href="https://discord.com/channels/999999999999999999"]',
                    ),
                ).toBeInTheDocument()
                expectRecovery()
            } finally {
                await i18n.changeLanguage('en')
            }
        },
    )

    test.each(['?added=1', '?added=1&guild=../../evil'])(
        'keeps one recovery option and opens only Discord without a usable id (%s)',
        async (search) => {
            await open(search)
            expect(
                screen.getByRole('link', { name: 'Open Discord' }),
            ).toHaveAttribute('href', 'https://discord.com/channels/@me')
            expectRecovery()
        },
    )

    test.each([
        '?added=1&guild=123456789012345678&error=auth_failed&message=access_denied',
        '?added=1&added=0&guild=123456789012345678',
        '?added=1&guild=123456789012345678&guild=999999999999999999',
        '?error=auth_failed&message=access_denied',
        '',
        '?guild=123456789012345678',
    ])(
        'keeps the standard landing page on denied, conflicting or ordinary visits (%s)',
        async (search) => {
            const heading = await open(search)
            expect(heading).toHaveTextContent("Learns your server's taste")
            expect(
                document.querySelector(
                    'a[href^="https://discord.com/channels/"]',
                ),
            ).toBeNull()
            expect(
                screen.getAllByRole('link', { name: /Add to Discord/i }),
            ).toHaveLength(3)
        },
    )
})
