import { useEffect, useState } from 'react'

export function imageFor(name: string, images: Record<string, string>): string {
  return images[name] || images[name.split(' // ')[0]] || ''
}

/** First printed name in a blast pair or package row. */
export function artName(card: string): string {
  return card.split(' / ')[0].split(' + ')[0]
}

/** Scryfall art crop for a stored normal/large card image URL. */
export function artCropFor(name: string, images: Record<string, string>): string {
  const uri = imageFor(name, images)
  if (!uri) return ''
  return uri.replace('/normal/', '/art_crop/').replace('/large/', '/art_crop/').replace('/small/', '/art_crop/')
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
