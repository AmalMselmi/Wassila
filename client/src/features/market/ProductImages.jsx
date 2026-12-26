import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import { deleteProductImage, uploadProductImage } from '../../services/productImages.js';
import { errorCode } from '../../utils/errors.js';
import { imageUrl } from '../../utils/images.js';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 3 * 1024 * 1024;
const MAX_IMAGES = 5;

export default function ProductImages({ productId, initialImages }) {
  const { t } = useTranslation();
  const [images, setImages] = useState(initialImages);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function run(work) {
    setBusy(true);
    setError(null);
    try {
      setImages(await work());
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setBusy(false);
    }
  }

  function handleChoose(event) {
    const file = event.target.files?.[0];
    event.target.value = ''; // allows choosing the same file again
    if (!file) return;
    setError(null);
    if (!ALLOWED_TYPES.includes(file.type)) {
      setError('INVALID_IMAGE');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('IMAGE_TOO_LARGE');
      return;
    }
    run(() => uploadProductImage(productId, file));
  }

  return (
    <section className="images-panel">
      <h2>{t('images.title')}</h2>
      <p className="hint">{t('images.help')}</p>

      {images.length === 0 && <p className="muted">{t('images.empty')}</p>}
      <ul className="thumbs">
        {images.map((imageId, index) => (
          <li key={imageId}>
            <img src={imageUrl(imageId, true)} alt="" width="96" height="72" />
            <button type="button" className="btn-link" disabled={busy} onClick={() => run(() => deleteProductImage(productId, imageId))}>
              {t('images.remove')} {index + 1}
            </button>
          </li>
        ))}
      </ul>

      {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

      {images.length < MAX_IMAGES ? (
        <div className="field">
          <label htmlFor="image-file">{busy ? t('images.uploading') : t('images.add')}</label>
          <input id="image-file" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={handleChoose} />
        </div>
      ) : (
        <p className="hint">{t('images.full')}</p>
      )}
    </section>
  );
}