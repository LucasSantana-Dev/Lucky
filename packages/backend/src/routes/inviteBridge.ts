// Bridge page for invite clicks that land inside the Instagram or Facebook
// in-app browser (paid Meta ads). That browser is not signed in to Discord,
// and only a server admin can add a bot, so sending the click straight to
// Discord's authorize page loses most of it. The page offers the same
// authorize URL, an Android intent that leaves the in-app browser, the iOS
// "open in browser" hint and a link to pass to the server admin.
// No script: the site CSP blocks inline scripts.

type BridgeLanguage = 'pt' | 'es' | 'en'

type BridgeCopy = {
    lang: string
    title: string
    lead: string
    open: string
    iosHint: string
    adminTitle: string
    adminText: string
}

const COPY: Record<BridgeLanguage, BridgeCopy> = {
    pt: {
        lang: 'pt-BR',
        title: 'Adicionar o Lucky ao seu servidor',
        lead: 'O Discord pede login e só quem administra o servidor pode adicionar bots.',
        open: 'Abrir no Discord',
        iosHint:
            'No iPhone, se a página do Discord pedir login, toque em ••• no canto e escolha "Abrir no navegador".',
        adminTitle: 'Não é admin do servidor?',
        adminText: 'Copie este link e mande para quem administra:',
    },
    es: {
        lang: 'es',
        title: 'Agrega Lucky a tu servidor',
        lead: 'Discord pide iniciar sesión y solo quien administra el servidor puede agregar bots.',
        open: 'Abrir en Discord',
        iosHint:
            'En iPhone, si Discord pide iniciar sesión, toca ••• en la esquina y elige "Abrir en el navegador".',
        adminTitle: '¿No eres admin del servidor?',
        adminText: 'Copia este link y envíalo a quien lo administra:',
    },
    en: {
        lang: 'en',
        title: 'Add Lucky to your server',
        lead: 'Discord asks you to log in, and only server admins can add bots.',
        open: 'Open in Discord',
        iosHint:
            'On iPhone, if Discord asks you to log in, tap ••• in the corner and choose "Open in browser".',
        adminTitle: 'Not a server admin?',
        adminText: 'Copy this link and send it to whoever runs the server:',
    },
}

const IN_APP_BROWSER = /\b(Instagram|FBAN|FBAV|FB_IAB|FBIOS)\b/

/** True for the Instagram and Facebook in-app browsers. */
export function isMetaInAppBrowser(userAgent: string | undefined): boolean {
    return typeof userAgent === 'string' && IN_APP_BROWSER.test(userAgent)
}

/** Campaign first (the ad's language), then the browser's language. */
export function bridgeLanguage(
    utmCampaign: string | undefined,
    acceptLanguage: string | undefined,
): BridgeLanguage {
    if (utmCampaign === 'es') return 'es'
    if (utmCampaign === 'br') return 'pt'
    const primary = (acceptLanguage ?? '').trim().slice(0, 2).toLowerCase()
    if (primary === 'pt') return 'pt'
    if (primary === 'es') return 'es'
    return 'en'
}

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
}

/**
 * Android intent for an https URL: opens the Discord app when it handles the
 * link, otherwise the default browser, outside the in-app browser.
 */
export function androidIntentUrl(httpsUrl: string): string {
    const withoutScheme = httpsUrl.replace(/^https:\/\//, '')
    return `intent://${withoutScheme}#Intent;scheme=https;end`
}

export type BridgePageInput = {
    authorizeUrl: string
    shareUrl: string
    language: BridgeLanguage
    isAndroid: boolean
}

export function renderInviteBridge(input: BridgePageInput): string {
    const copy = COPY[input.language]
    const openHref = input.isAndroid
        ? androidIntentUrl(input.authorizeUrl)
        : input.authorizeUrl
    const hint = input.isAndroid
        ? ''
        : `<p class="hint">${escapeHtml(copy.iosHint)}</p>`

    return `<!DOCTYPE html>
<html lang="${copy.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(copy.title)}</title>
<style>
body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#120d1f;color:#f3effb;display:flex;min-height:100vh;align-items:center;justify-content:center}
main{max-width:420px;padding:28px 22px}
h1{font-size:22px;margin:0 0 10px}
p{line-height:1.5;margin:0 0 16px;color:#cfc6e4}
a.open{display:block;text-align:center;background:#5865f2;color:#fff;text-decoration:none;font-weight:600;padding:14px;border-radius:10px;margin:0 0 14px}
.hint{font-size:14px}
h2{font-size:16px;margin:26px 0 6px}
input{width:100%;box-sizing:border-box;padding:12px;border-radius:8px;border:1px solid #3b3155;background:#1c1530;color:#f3effb;font-size:14px}
</style>
</head>
<body>
<main>
<h1>${escapeHtml(copy.title)}</h1>
<p>${escapeHtml(copy.lead)}</p>
<a class="open" href="${escapeHtml(openHref)}">${escapeHtml(copy.open)}</a>
${hint}
<h2>${escapeHtml(copy.adminTitle)}</h2>
<p>${escapeHtml(copy.adminText)}</p>
<input type="text" readonly value="${escapeHtml(input.shareUrl)}" aria-label="${escapeHtml(copy.adminTitle)}">
</main>
</body>
</html>`
}
