/**
 * Feature: copy view link
 * Copies the current hash URL so a filtered view can be shared.
 * Remove: delete this file and the <CopyViewLink /> in App.tsx.
 */
import { useState } from 'react'

export default function CopyViewLink() {
  const [copied, setCopied] = useState(false)

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }

  return (
    <button
      type="button"
      data-testid="copy-view-link"
      onClick={onCopy}
      className="rounded-full border border-line bg-panel-2 px-3 py-1 font-mono text-xs font-medium text-ink transition-colors hover:border-accent"
    >
      {copied ? 'Link copied' : 'Copy link'}
    </button>
  )
}
