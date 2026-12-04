/** Title and one-line description at the top of each admin page. */
export default function AdminSectionHeader({
    id,
    title,
    subtitle,
}: {
    id: string
    title: string
    subtitle: string
}) {
    return (
        <div className='space-y-1'>
            <h2
                id={id}
                className='text-base font-semibold text-lucky-text-primary uppercase tracking-wide'
                style={{ fontFamily: 'Sora' }}
            >
                {title}
            </h2>
            <p
                className='text-xs text-lucky-text-tertiary'
                style={{ fontFamily: 'Manrope' }}
            >
                {subtitle}
            </p>
        </div>
    )
}
