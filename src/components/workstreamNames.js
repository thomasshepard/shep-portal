import { createContext } from 'react'

/** { [workstreamId]: name }, so a task row can show which workstream it belongs to. Empty without access. */
export const WorkstreamNames = createContext({})
