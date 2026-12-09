type ApiLocation = {
    protocol: string
    hostname: string
}

function isHomeServerHost(hostname: string): boolean {
    return (
        hostname === 'luk-homeserver.com.br' ||
        hostname.endsWith('.luk-homeserver.com.br')
    )
}

export function inferApiBase(
    configuredApiBase?: string,
    location?: ApiLocation,
): string {
    const configured = configuredApiBase?.trim()
    if (configured) {
        return configured
    }

    const hostname = location?.hostname
    if (!hostname) {
        return '/api'
    }

    if (isHomeServerHost(hostname)) {
        const protocol = location.protocol || 'https:'
        return `${protocol}//api.luk-homeserver.com.br/api`
    }

    // lucky.lucassantana.tech serves the site and the API from one nginx
    // (decisions/2026-12-09-one-origin-site-and-api.md), so the site's own
    // host answers /api and no build needs VITE_API_BASE_URL.
    return '/api'
}
