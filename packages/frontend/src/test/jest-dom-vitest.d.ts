import 'vitest'
import type { TestingLibraryMatchers } from '@testing-library/jest-dom/matchers'

// jest-dom 8 ships its own vitest augmentation (@testing-library/jest-dom/vitest),
// but npm nests vitest under packages/frontend/node_modules while jest-dom is
// hoisted to the root, so that file cannot resolve 'vitest' and the matchers
// vanish from the types. Declaring it here resolves 'vitest' from the frontend.
declare module 'vitest' {
    interface Assertion<R extends void | Promise<void> = void, T = unknown>
        extends TestingLibraryMatchers<any, R> {}
    interface AsymmetricMatchersContaining
        extends TestingLibraryMatchers<any, any> {}
}
