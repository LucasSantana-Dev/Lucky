import { describe, test, expect, jest, beforeEach } from '@jest/globals'

// Mock ioredis — controllable per test
const mockIoredisConstructor = jest.fn()

jest.mock('ioredis', () => {
    return mockIoredisConstructor
})

// Mock the dependencies
const mockRedisOperationsInstance = {
    get: jest.fn<() => Promise<string | null>>(),
    set: jest.fn<() => Promise<boolean>>(),
    del: jest.fn<() => Promise<boolean>>(),
    exists: jest.fn<() => Promise<boolean>>(),
    expire: jest.fn<() => Promise<boolean>>(),
    keys: jest.fn<() => Promise<string[]>>(),
    ttl: jest.fn<() => Promise<number>>(),
    setex: jest.fn<() => Promise<boolean>>(),
    lpush: jest.fn<() => Promise<number>>(),
    sadd: jest.fn<() => Promise<number>>(),
    srem: jest.fn<() => Promise<number>>(),
    smembers: jest.fn<() => Promise<string[]>>(),
    lrange: jest.fn<() => Promise<string[]>>(),
    llen: jest.fn<() => Promise<number>>(),
    lindex: jest.fn<() => Promise<string | null>>(),
    ltrim: jest.fn<() => Promise<boolean>>(),
    shutdown: jest.fn<() => Promise<void>>(),
}

jest.mock('../../services/redis/operations', () => ({
    RedisOperations: jest.fn(() => mockRedisOperationsInstance),
}))

jest.mock('../../services/redis/eventHandlers', () => ({
    setupRedisEventHandlers: jest.fn(),
}))

jest.mock('../../utils/general/log', () => ({
    errorLog: jest.fn(),
    debugLog: jest.fn(),
    warnLog: jest.fn(),
    infoLog: jest.fn(),
}))

describe('RedisClient initialization error surfacing', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    // The type-only checks that stood here (typeof === 'function',
    // `x === null || x instanceof Error`) passed for any implementation; the
    // TypeScript build already enforces the IRedisClient shape.
    test('captures constructor errors and marks initialization as failed', () => {
        const testError = new Error('Redis config invalid')
        mockIoredisConstructor.mockImplementationOnce(() => {
            throw testError
        })

        // Clear the module to force reimport with the new mock
        delete require.cache[require.resolve('../../services/redis/client')]
        const { RedisClient } = require('../../services/redis/client')

        const client = new RedisClient()

        // After a constructor error, isInitialized() should be false
        expect(client.isInitialized()).toBe(false)

        // getInitializationError() should return the captured error
        const error = client.getInitializationError()
        expect(error).toBeInstanceOf(Error)
        expect(error?.message).toBe('Redis config invalid')
    })

    test('succeeds initialization when ioredis constructor succeeds', () => {
        const mockRedisInstance = {
            on: jest.fn(),
            once: jest.fn(),
        }
        mockIoredisConstructor.mockImplementationOnce(() => mockRedisInstance)

        // Clear the module to force reimport with the new mock
        delete require.cache[require.resolve('../../services/redis/client')]
        const { RedisClient } = require('../../services/redis/client')

        const client = new RedisClient()

        // After successful initialization, isInitialized() should be true
        expect(client.isInitialized()).toBe(true)

        // getInitializationError() should return null
        const error = client.getInitializationError()
        expect(error).toBeNull()
    })

    test('converts non-Error thrown values to Error instances', () => {
        mockIoredisConstructor.mockImplementationOnce(() => {
            throw 'string error message'
        })

        // Clear the module to force reimport with the new mock
        delete require.cache[require.resolve('../../services/redis/client')]
        const { RedisClient } = require('../../services/redis/client')

        const client = new RedisClient()

        // Should still be marked as failed
        expect(client.isInitialized()).toBe(false)

        // Error should be converted to Error instance
        const error = client.getInitializationError()
        expect(error).toBeInstanceOf(Error)
        expect(error?.message).toBe('string error message')
    })

    test('operations fail gracefully when initialization failed', async () => {
        const testError = new Error('Connection refused')
        mockIoredisConstructor.mockImplementationOnce(() => {
            throw testError
        })

        // Clear the module to force reimport with the new mock
        delete require.cache[require.resolve('../../services/redis/client')]
        const { RedisClient } = require('../../services/redis/client')

        const client = new RedisClient()

        // Even though initialization failed, operations should not throw
        const getResult = await client.get('test-key')
        expect(getResult).toBeNull()

        const setResult = await client.set('test-key', 'value')
        expect(setResult).toBe(false)

        const delResult = await client.del('test-key')
        expect(delResult).toBe(false)

        const existsResult = await client.exists('test-key')
        expect(existsResult).toBe(false)
    })
})
