import { Registry } from '@prometheus-io/client'

// Event handlers register metrics without loading database-backed collectors.
export const registry = new Registry()
