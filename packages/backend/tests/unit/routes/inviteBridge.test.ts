import { describe, test, expect } from '@jest/globals'
import {
    androidIntentUrl,
    bridgeLanguage,
    isMetaInAppBrowser,
    renderInviteBridge,
} from '../../../src/routes/inviteBridge'

describe('isMetaInAppBrowser', () => {
    test.each([
        ['Mozilla/5.0 (iPhone) Mobile/15E148 Instagram 300.0.0.0', true],
        ['Mozilla/5.0 (iPhone) [FBAN/FBIOS;FBAV/450.0]', true],
        ['Mozilla/5.0 (Linux; Android 14) [FB_IAB/FB4A;FBAV/450.0]', true],
        ['Mozilla/5.0 (Macintosh) Safari/605.1.15', false],
        [undefined, false],
    ])('%s -> %s', (ua, expected) => {
        expect(isMetaInAppBrowser(ua)).toBe(expected)
    })
})

describe('bridgeLanguage', () => {
    test('campaign wins over the browser language', () => {
        expect(bridgeLanguage('es', 'pt-BR,pt;q=0.9')).toBe('es')
        expect(bridgeLanguage('br', 'es-MX')).toBe('pt')
    })

    test('falls back to Accept-Language, then English', () => {
        expect(bridgeLanguage(undefined, 'pt-BR')).toBe('pt')
        expect(bridgeLanguage('fb_page', 'es-AR')).toBe('es')
        expect(bridgeLanguage(undefined, 'de-DE')).toBe('en')
        expect(bridgeLanguage(undefined, undefined)).toBe('en')
    })
})

describe('androidIntentUrl', () => {
    test('moves the https URL into an intent', () => {
        expect(androidIntentUrl('https://discord.com/x?a=1')).toBe(
            'intent://discord.com/x?a=1#Intent;scheme=https;end',
        )
    })
})

describe('renderInviteBridge', () => {
    test('escapes the URLs it prints', () => {
        const html = renderInviteBridge({
            authorizeUrl: 'https://discord.com/a?x=1&y="2"',
            shareUrl: 'https://lucky.example/invite?a=<b>',
            language: 'en',
            isAndroid: false,
        })
        expect(html).toContain(
            'href="https://discord.com/a?x=1&amp;y=&quot;2&quot;"',
        )
        expect(html).toContain(
            'value="https://lucky.example/invite?a=&lt;b&gt;"',
        )
        expect(html).not.toContain('<b>')
    })
})
