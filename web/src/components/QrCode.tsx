import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export function QrCode({ value, size = 188 }: { value: string; size?: number }) {
  const [svg, setSvg] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toString(value, {
      type: 'svg',
      width: size,
      margin: 2,
      color: { dark: '#0b0e14', light: '#ffffff' },
    })
      .then((res) => {
        if (active) setSvg(res);
      })
      .catch(() => {
        if (active) setSvg('');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!svg) return null;
  return (
    <div
      className="inline-block overflow-hidden rounded-xl border border-line bg-white p-2 shadow-md"
      style={{ width: size + 16, height: size + 16 }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
