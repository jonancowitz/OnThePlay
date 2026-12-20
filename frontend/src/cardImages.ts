import { useEffect, useState } from 'react'

export function imageFor(name: string, images: Record<string, string>): string {
  return images[name] || images[name.split(' // ')[0]] || ''
}

export function useCardImages(): Record<string, string> {
  const [images, setImages] = useState<Record<string, string>>({})

  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`${import.meta.env.BASE_URL}data/card_images.json`, { signal: ctrl.signal })
      .then((r) => (r.ok ? (r.json() as Promise<Record<string, string>>) : {}))
      .then((imgs) => setImages(imgs))
      .catch(() => {
        if (!ctrl.signal.aborted) setImages({})
      })
    return () => ctrl.abort()
  }, [])

  return images
}
