export default function ScrollHint({
  children = 'Scroll sideways to see every column.',
}: {
  children?: string
}) {
  return <p className="mb-2 px-1 text-[11px] text-dim md:hidden">{children}</p>
}
