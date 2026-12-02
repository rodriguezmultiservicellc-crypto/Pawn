import AnnouncementsArchive from './content'

/**
 * /announcements — every announcement live for this shop (patches/0173).
 * The list comes from the staff layout's AnnouncementsProvider (loaded
 * after the staff check there), so this page reads it from context.
 */
export default function AnnouncementsPage() {
  return <AnnouncementsArchive />
}
