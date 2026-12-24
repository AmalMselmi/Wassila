import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ProductImages from '../features/market/ProductImages.jsx';
import { deleteProductImage, uploadProductImage } from '../services/productImages.js';
import { apiError, renderWithApp } from './render.js';

vi.mock('../services/productImages.js');

const imageFile = (name = 'photo.png', type = 'image/png', size = 1000) =>
  new File([new Uint8Array(size)], name, { type });

const choose = () => screen.getByLabelText('Ajouter une photo');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('product photos', () => {
  it('refuses a file that is not a JPEG, PNG or WebP, without calling the server', async () => {
    const user = userEvent.setup({ applyAccept: false });
    renderWithApp(<ProductImages productId="p1" initialImages={[]} />);

    await user.upload(choose(), imageFile('notes.pdf', 'application/pdf'));

    expect(await screen.findByRole('alert')).toHaveTextContent(/pas une image/);
    expect(uploadProductImage).not.toHaveBeenCalled();
  });

  it('refuses a photo over 3 MB, without calling the server', async () => {
    const user = userEvent.setup();
    renderWithApp(<ProductImages productId="p1" initialImages={[]} />);

    await user.upload(choose(), imageFile('big.png', 'image/png', 3 * 1024 * 1024 + 1));

    expect(await screen.findByRole('alert')).toHaveTextContent(/dépasse 3 Mo/);
    expect(uploadProductImage).not.toHaveBeenCalled();
  });

  it('uploads a valid photo and shows it', async () => {
    const user = userEvent.setup();
    uploadProductImage.mockResolvedValue(['a'.repeat(32)]);
    const { container } = renderWithApp(<ProductImages productId="p1" initialImages={[]} />);

    await user.upload(choose(), imageFile());

    expect(uploadProductImage).toHaveBeenCalledWith('p1', expect.any(File));
    expect(await screen.findByRole('button', { name: /Supprimer la photo 1/ })).toBeInTheDocument();
    expect(container.querySelector('img')).toHaveAttribute('src', `/api/v1/uploads/images/${'a'.repeat(32)}.thumb.webp`);
  });

  it('removes a photo, and shows the server’s error message if the upload fails', async () => {
    const user = userEvent.setup();
    const id = 'b'.repeat(32);
    deleteProductImage.mockResolvedValue([]);
    uploadProductImage.mockRejectedValue(apiError('TOO_MANY_IMAGES'));
    renderWithApp(<ProductImages productId="p1" initialImages={[id]} />);

    await user.upload(choose(), imageFile());
    expect(await screen.findByRole('alert')).toHaveTextContent(/au plus 5 photos/);

    await user.click(screen.getByRole('button', { name: /Supprimer la photo 1/ }));
    expect(deleteProductImage).toHaveBeenCalledWith('p1', id);
    expect(await screen.findByText(/Aucune photo/)).toBeInTheDocument();
  });
});