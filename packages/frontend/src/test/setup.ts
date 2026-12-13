import { expect } from 'vitest'
import * as matchers from '@testing-library/jest-dom/matchers'
import '@/lib/i18n'

// Registered here rather than through '@testing-library/jest-dom/vitest':
// npm nests vitest under packages/frontend, so that entry cannot resolve it.
expect.extend(matchers)

globalThis.ResizeObserver = class ResizeObserver {
    constructor(readonly callback: ResizeObserverCallback) {}
    observe() {}
    unobserve() {}
    disconnect() {}
}

if (typeof globalThis.IntersectionObserver === 'undefined') {
    class IntersectionObserverMock {
        readonly root = null
        readonly rootMargin: string
        readonly thresholds: ReadonlyArray<number>
        constructor(
            _callback: IntersectionObserverCallback,
            options?: IntersectionObserverInit,
        ) {
            this.rootMargin = options?.rootMargin ?? ''
            const t = options?.threshold ?? []
            this.thresholds = Array.isArray(t) ? t : [t]
        }
        observe() {}
        unobserve() {}
        disconnect() {}
        takeRecords() {
            return []
        }
    }
    ;(
        globalThis as unknown as {
            IntersectionObserver: typeof IntersectionObserver
        }
    ).IntersectionObserver =
        IntersectionObserverMock as unknown as typeof IntersectionObserver
}

if (!HTMLElement.prototype.hasPointerCapture) {
    HTMLElement.prototype.hasPointerCapture = function () {
        return false
    }
}

if (!HTMLElement.prototype.setPointerCapture) {
    HTMLElement.prototype.setPointerCapture = function () {}
}

if (!HTMLElement.prototype.releasePointerCapture) {
    HTMLElement.prototype.releasePointerCapture = function () {}
}
