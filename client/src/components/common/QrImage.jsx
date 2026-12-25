//draws a QR code in the browser. Nothing is sent to any server

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export default function QrImage({ value, alt, size = 240 }) {
  const [src, setSrc] = useState(null);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, { margin: 1, width: size })
      .then((url) => {
        if (active) setSrc(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [value, size]);

  return src ? <img src={src} alt={alt} width={size} height={size} /> : null;
}

