import Image from 'next/image'
import JsBarcode from 'jsbarcode'
import QRCode from 'qrcode'

export async function StockLabelDocument({ code, name, label, format, copies }: {
  code: string; name: string; label: string; format: 'barcode' | 'qr'; copies: number
}) {
  const encoding: { encodings?: { data: string }[] } = {}
  if (format === 'barcode') JsBarcode(encoding, code, { format: 'CODE128', displayValue: false })
  const modules = encoding.encodings?.map(({ data }) => data).join('') ?? ''
  const qr = format === 'qr' ? await QRCode.toDataURL(code, { width: 200, margin: 4 }) : undefined
  return (
    <div className="report-print flex flex-wrap justify-center gap-4">
      {Array.from({ length: copies }, (_, index) => (
        <article key={index} className="w-[112mm] max-w-full break-inside-avoid rounded-lg bg-white px-3 py-2 text-center text-black print:border print:border-neutral-300">
          <p className="font-semibold">{name}</p>
          {label && <p className="text-sm">{label}</p>}
          {qr ? <Image unoptimized alt={code} src={qr} width={116} height={116} className="mx-auto" /> : (
            <svg className="mx-auto h-14 w-full" viewBox={`0 0 ${modules.length + 20} 55`} preserveAspectRatio="none" role="img" aria-label={code} shapeRendering="crispEdges">
              {modules.split('').map((module, offset) => module === '1' && <rect key={offset} x={offset + 10} width="1" height="55" fill="#000" />)}
            </svg>
          )}
          <p className="font-mono text-xs">{code}</p>
        </article>
      ))}
    </div>
  )
}
