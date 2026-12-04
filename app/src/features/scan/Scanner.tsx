import { BarcodeDetector, prepareZXingModule } from 'barcode-detector/ponyfill'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'
import { useEffect, useRef, useState } from 'react'
import { Button, Input } from '../../components/ui'

// Serve the decoder from our own origin so scanning works offline (default is a CDN).
prepareZXingModule({
  overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
})

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'] as const

/** EAN/UPC checksum, to reject misreads before hitting the network. */
export function validBarcode(code: string): boolean {
  if (!/^\d{8}$|^\d{12,14}$/.test(code)) return false
  const digits = code.split('').map(Number)
  const check = digits.pop()!
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10 === check
}

/** Live rear-camera barcode scanner. Calls onCode once with a checksum-valid EAN/UPC. */
export function Scanner({ onCode }: { onCode: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [manual, setManual] = useState('')
  const done = useRef(false)

  useEffect(() => {
    let stream: MediaStream | undefined
    let raf = 0
    let stopped = false
    const detector = new BarcodeDetector({ formats: [...FORMATS] })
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
      raf = window.setTimeout(() => void tick(), 120)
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
        const name = e instanceof Error ? e.name : ''
        setError(
          name === 'NotAllowedError'
            ? 'Camera access was blocked. Allow it in iPhone Settings → Safari → Camera, or type the number below.'
            : 'Could not start the camera. You can type the barcode number below.',
        )
      }
    })()

    return () => {
      stopped = true
      clearTimeout(raf)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [onCode])

  return (
    <div className="space-y-4 p-4">
      <div className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-black">
        <video ref={videoRef} playsInline muted className="absolute inset-0 size-full object-cover" />
        <div className="pointer-events-none absolute inset-x-8 top-1/2 h-28 -translate-y-1/2 rounded-xl border-2 border-white/80" />
        {!error && <p className="absolute inset-x-0 bottom-3 text-center text-sm text-white/80">Point at the barcode</p>}
      </div>
      {error && <p className="text-sm text-bad">{error}</p>}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          const code = manual.replace(/\D/g, '')
          if (code) onCode(code)
        }}
      >
        <Input inputMode="numeric" placeholder="Or type the barcode number" value={manual} onChange={(e) => setManual(e.target.value)} />
        <Button type="submit" variant="secondary" className="shrink-0 whitespace-nowrap">Look up</Button>
      </form>
    </div>
  )
}
