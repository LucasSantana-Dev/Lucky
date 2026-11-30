import { classifyUserFriendlyError } from '@lucky/shared/utils/general/errorSanitizer'

/**
 * The friendly error text in the reader's language. Known failures (stream,
 * timeout, permission...) get their translation; an error's own message,
 * which has none, is shown as it is.
 */
export function translatedUserFriendlyError(
    error: unknown,
    t: (key: string) => string,
): string {
    const { key, message } = classifyUserFriendlyError(error)
    if (!key) return message
    const path = `general.errors.friendly.${key}`
    const translated = t(path)
    return translated === path ? message : translated
}
