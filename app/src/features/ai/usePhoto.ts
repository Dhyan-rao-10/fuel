import { useState } from 'react'
import { prepareImage, type AiImage } from '../../lib/api'

/** The photo and note being worked on. Held by the add screen, so checking the result and coming back keeps them. */
export function usePhoto() {
  const [image, setImage] = useState<AiImage | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const reset = () => {
    if (preview) setTimeout(() => URL.revokeObjectURL(preview), 1000) // it's still on screen while the sheet slides away
    setImage(null); setPreview(null); setNote(''); setError(null)
  }
  const pick = async (file: File | undefined) => {
    if (!file) return
    setError(null); setImage(null)
    setPreview(URL.createObjectURL(file))
    try {
      setImage(await prepareImage(file))
    } catch {
      setPreview(null)
      setError("Couldn't open that photo. Try another one, or take a new photo.")
    }
  }
  return { image, preview, note, setNote, error, pick, reset }
}
