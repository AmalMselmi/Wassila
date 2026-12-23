import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';

export default function DeliveryQr({ value }) {
  const { t } = useTranslation();
  const [src, setSrc] = useState(null);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, { margin: 1, width: 240 })
      .then((url) => {
        if (active) setSrc(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [value]);

  return src ? <img src={src} alt={t('order.deliveryCode.qrAlt')} width="240" height="240" /> : null;
}