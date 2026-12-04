import { describe, expect, it, vi } from 'vitest'

vi.mock('barcode-detector/ponyfill', () => ({ BarcodeDetector: class {}, prepareZXingModule: () => {} }))
vi.mock('zxing-wasm/reader/zxing_reader.wasm?url', () => ({ default: '' }))

const { validBarcode } = await import('./Scanner')

describe('barcode checksum', () => {
  it('accepts valid EAN-13, EAN-8 and UPC-A', () => {
    expect(validBarcode('8901063010017')).toBe(true) // EAN-13 (India prefix 890)
    expect(validBarcode('96385074')).toBe(true) // EAN-8
    expect(validBarcode('036000291452')).toBe(true) // UPC-A
  })
  it('rejects misreads', () => {
    expect(validBarcode('8901063010018')).toBe(false)
    expect(validBarcode('12345')).toBe(false)
    expect(validBarcode('abc')).toBe(false)
  })
})
