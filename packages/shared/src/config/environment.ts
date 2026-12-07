import { config } from 'dotenv'
import { setLogLevel, debugLog } from '../utils/general/log'
import { setEnvironmentLoaded } from './config'
import { parseIntEnv } from '../utils/env'
import path from 'path'
import fs from 'fs'

/**
 * Check if we're in development mode
 */
function isDevelopmentMode(): boolean {
    return (
        process.env.NODE_ENV === 'development' ||
        process.argv.includes('--dev') ||
        process.argv.includes('--development')
    )
}

/**
 * Load environment files in order of priority
 */
function loadEnvironmentFiles(): { result: unknown; loadedFile: string } {
    const isDevelopment = isDevelopmentMode()
    const envFiles = isDevelopment ? ['.env.local', '.env'] : ['.env']

    const rootDir = findProjectRoot()

    for (const envFile of envFiles) {
        const envPath = path.resolve(rootDir, envFile)
        if (fs.existsSync(envPath)) {
            const result = config({ path: envPath, quiet: true })
            return { result, loadedFile: envFile }
        }
    }

    return { result: config({ quiet: true }), loadedFile: '.env (default)' }
}

function findProjectRoot(): string {
    let currentDir = process.cwd()
    const maxDepth = 10
    let depth = 0

    while (depth < maxDepth) {
        const packageJsonPath = path.join(currentDir, 'package.json')
        const envPath = path.join(currentDir, '.env')

        if (fs.existsSync(packageJsonPath) && fs.existsSync(envPath)) {
            return currentDir
        }

        const parentDir = path.dirname(currentDir)
        if (parentDir === currentDir) {
            break
        }
        currentDir = parentDir
        depth++
    }

    return process.cwd()
}

/**
 * Handle environment loading errors
 */
function handleEnvironmentErrors(result: unknown): void {
    if (
        result !== null &&
        result !== undefined &&
        typeof result === 'object' &&
        'error' in result
    ) {
        const { error } = result as { error: Error & { code?: string } }
        if (error.code !== 'ENOENT') {
            throw error
        }
    }
}

/**
 * Check if a string is valid (not null, undefined, or empty)
 */
function isValidString(value: string | undefined): boolean {
    return value !== undefined && value !== ''
}

/**
 * Trim environment variable if it's valid
 */
function trimEnvironmentVariable(key: string): void {
    const value = process.env[key]
    if (isValidString(value) && value !== null && value !== undefined) {
        process.env[key] = value.trim()
    }
}

/**
 * Log warning if environment variable is missing
 */
function logMissingEnvironmentVariable(key: string): void {
    const value = process.env[key]
    if (!isValidString(value)) {
        debugLog({
            message: `Warning: ${key} is not defined in environment variables`,
        })
    }
}

/**
 * List of required environment variables for the application
 */
function getRequiredEnvironmentVariables(): string[] {
    return ['DISCORD_TOKEN', 'CLIENT_ID', 'DATABASE_URL']
}

/**
 * List of environment variables that are required when running as backend/API
 */
function getBackendRequiredEnvironmentVariables(): string[] {
    return [
        'REDIS_HOST',
        'SPOTIFY_CLIENT_ID',
        'SPOTIFY_CLIENT_SECRET',
        'WEBAPP_SESSION_SECRET',
    ]
}

/**
 * Check if a value is missing (null, undefined, or empty/whitespace-only string)
 */
function isMissingVariable(value: unknown): boolean {
    return (
        value === null ||
        value === undefined ||
        (typeof value === 'string' && value.trim() === '')
    )
}

/**
 * Shared helper to assert environment variables are present
 * Throws an error with all missing variables listed if any are missing
 */
function assertEnvVarsPresent(
    getter: () => string[],
    contextLabel: string
): void {
    const required = getter()
    const missingVars: string[] = []

    for (const varName of required) {
        if (isMissingVariable(process.env[varName])) {
            missingVars.push(varName)
        }
    }

    if (missingVars.length > 0) {
        const message = `${contextLabel}: ${missingVars.join(', ')}`
        throw new Error(message)
    }
}

/**
 * Validate that required environment variables are present
 * Throws an error with all missing variables listed if any are missing
 */
function assertRequiredEnvironmentVariables(): void {
    assertEnvVarsPresent(
        getRequiredEnvironmentVariables,
        'Missing required environment variables'
    )
}

/**
 * Validate backend-specific required environment variables
 * Throws an error with all missing variables listed if any are missing
 */
function assertBackendRequiredEnvironmentVariables(): void {
    assertEnvVarsPresent(
        getBackendRequiredEnvironmentVariables,
        'Missing required backend environment variables'
    )
}

/**
 * Trim and validate critical environment variables
 */
function validateEnvironmentVariables(): void {
    trimEnvironmentVariable('DISCORD_TOKEN')
    trimEnvironmentVariable('CLIENT_ID')
    logMissingEnvironmentVariable('DISCORD_TOKEN')
    logMissingEnvironmentVariable('CLIENT_ID')
}

/**
 * Configure logging level
 */
function configureLogging(): void {
    const logLevel = parseIntEnv('LOG_LEVEL', 2)
    setLogLevel(logLevel as 0 | 1 | 2 | 3 | 4)
}

/**
 * Load environment variables from .env files.
 * In development mode, it will try to load from .env.local first, then fall back to .env.
 * In production mode, it will only load from .env.
 */
export function loadEnvironment(): NodeJS.ProcessEnv {
    const { result, loadedFile } = loadEnvironmentFiles()

    handleEnvironmentErrors(result)

    debugLog({
        message: `Loaded environment from ${loadedFile} (NODE_ENV: ${process.env.NODE_ENV ?? 'not set'})`,
    })

    validateEnvironmentVariables()
    configureLogging()
    setEnvironmentLoaded()

    return process.env
}

/**
 * Load environment from .env files.
 *
 * Asserts that all required environment variables are present.
 * Throws an error if any critical variables are missing.
 */
export async function ensureEnvironment(): Promise<NodeJS.ProcessEnv> {
    const { result, loadedFile } = loadEnvironmentFiles()
    handleEnvironmentErrors(result)
    debugLog({
        message: `Loaded environment from ${loadedFile} (NODE_ENV: ${process.env.NODE_ENV ?? 'not set'})`,
    })
    validateEnvironmentVariables()
    configureLogging()

    // Assert required variables are present before marking environment as loaded
    assertRequiredEnvironmentVariables()

    setEnvironmentLoaded()

    return process.env
}

/**
 * Validate all backend-specific required environment variables.
 * Call this after ensureEnvironment() in backend services to ensure
 * backend-specific critical vars are present before starting the server.
 *
 * Throws an error if any backend-required variables are missing.
 */
export function validateBackendEnvironment(): void {
    assertBackendRequiredEnvironmentVariables()
}
