import { BarcodeDetector, prepareZXingModule } from 'barcode-detector/ponyfill'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'
import { validBarcode } from '../../lib/barcode'

// Serve the decoder from our own origin so scanning works offline (default is a CDN).
prepareZXingModule({
  overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
})

export const newDetector = () => new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] })

/** Reads the barcode in a photo. Tries it at a few sizes: a close-up decodes better small, a distant one large. */
export async function readBarcode(photo: Blob): Promise<string | undefined> {
  const detector = newDetector()
  const full = await createImageBitmap(photo)
  try {
    for (const side of [1280, 2400, 640]) {
      const s = Math.min(1, side / Math.max(full.width, full.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(full.width * s)
      canvas.height = Math.round(full.height * s)
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(full, 0, 0, canvas.width, canvas.height)
      const codes = await detector.detect(ctx.getImageData(0, 0, canvas.width, canvas.height))
      const code = codes.find((c) => validBarcode(c.rawValue))?.rawValue
      if (code) return code
    }
  } finally {
    full.close()
  }
}
