import { useEffect, useRef, useState } from 'react'
import { ErrorNote } from '../../components/ui'
import { validBarcode } from '../../lib/barcode'
import { newDetector } from './decode'

/** Live rear-camera barcode scanner. Calls onCode once with a checksum-valid EAN/UPC. */
export function Scanner({ onCode }: { onCode: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)
  const done = useRef(false)

  useEffect(() => {
    let stream: MediaStream | undefined
    let timer = 0
    let stopped = false
    const detector = newDetector()
    let last = ''
    let streak = 0

    const tick = async () => {
      if (stopped) return
      const v = videoRef.current
      if (v && v.readyState >= 2) {
        try {
          const codes = await detector.detect(v)
          const code = codes.find((c) => validBarcode(c.rawValue))?.rawValue
          // Require the same code twice in a row to avoid misreads.
          if (code) {
            streak = code === last ? streak + 1 : 1
            last = code
            if (streak >= 2 && !done.current) {
              done.current = true
              navigator.vibrate?.(40)
              onCode(code)
              return
            }
          }
        } catch { /* frame not ready */ }
      }
      timer = window.setTimeout(() => void tick(), 120)
    }

    ;(async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        })
        if (stopped) return stream.getTracks().forEach((t) => t.stop())
        const v = videoRef.current!
        v.srcObject = stream
        await v.play()
        void tick()
      } catch (e) {
        if (stopped) return
        setError(e instanceof Error && e.name === 'NotAllowedError'
          ? "Fuel can't use the camera here. Take a photo of the barcode, or type its number."
          : "The camera didn't start. Take a photo of the barcode, or type its number.")
      }
    })()

    return () => {
      stopped = true
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [onCode])

  if (error) return <ErrorNote>{error}</ErrorNote>
  return (
    <div className="relative aspect-square overflow-hidden rounded-2xl bg-black">
      <video ref={videoRef} playsInline muted className="absolute inset-0 size-full object-cover" />
      <div className="pointer-events-none absolute inset-x-8 top-1/2 h-28 -translate-y-1/2 rounded-xl border-2 border-white/80" />
      <p className="absolute inset-x-0 bottom-3 text-center text-sm text-white">Point at the barcode</p>
    </div>
  )
}
