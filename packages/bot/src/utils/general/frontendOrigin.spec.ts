import { afterEach, describe, expect, it } from '@jest/globals'
import { getFrontendOrigin } from './frontendOrigin'

describe('getFrontendOrigin', () => {
    const saved = process.env.WEBAPP_FRONTEND_URL
    afterEach(() => {
        if (saved === undefined) delete process.env.WEBAPP_FRONTEND_URL
        else process.env.WEBAPP_FRONTEND_URL = saved
    })

    it('returns the origin of a single URL', () => {
        process.env.WEBAPP_FRONTEND_URL = 'https://lucky.example.com/path'
        expect(getFrontendOrigin()).toBe('https://lucky.example.com')
    })

    it('uses the first of several comma separated origins', () => {
        process.env.WEBAPP_FRONTEND_URL =
            'https://lucky.example.com, http://localhost:5173'
        expect(getFrontendOrigin()).toBe('https://lucky.example.com')
    })

    it('returns null when unset or not http(s)', () => {
        delete process.env.WEBAPP_FRONTEND_URL
        expect(getFrontendOrigin()).toBeNull()
        process.env.WEBAPP_FRONTEND_URL = 'javascript:alert(1)'
        expect(getFrontendOrigin()).toBeNull()
    })
})
