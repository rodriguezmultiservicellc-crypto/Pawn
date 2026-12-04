import { redirect } from 'next/navigation'

/**
 * The register / open-and-close page moved to /sessions (Eddy, 2026-12-04:
 * "change the page to be called sessions … make its own link"). Old links
 * and bookmarks to /pos land there.
 */
export default function PosRedirect() {
  redirect('/sessions')
}
