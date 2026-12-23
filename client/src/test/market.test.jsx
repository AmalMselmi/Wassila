import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import MarketPage from '../features/market/MarketPage.jsx';
import ProductPage from '../features/market/ProductPage.jsx';
import { createOrder } from '../services/orders.js';
import { fetchProduct, fetchProducts } from '../services/products.js';
import { renderWithApp, userWithRole } from './render.js';

vi.mock('../services/products.js');
vi.mock('../services/orders.js');

const product = {
  id: 'p1',
  title: 'Olives de Sfax',
  description: 'Récolte 2026',
  category: 'olive-products',
  priceMillimes: 4500,
  unit: 'kg',
  quantityAvailable: 100,
  minOrderQuantity: 1,
  governorate: 'sfax',
  images: [],
  batchCode: null,
  seller: { id: '9', username: 'salma.sfax', identityVerified: true },
};

const renderProduct = (auth) =>
  renderWithApp(
    <Routes>
      <Route path="/market/:id" element={<ProductPage />} />
      <Route path="/orders/:id" element={<p>ORDER PAGE</p>} />
    </Routes>,
    { route: '/market/p1', auth }
  );

beforeEach(() => {
  vi.clearAllMocks();
  fetchProducts.mockResolvedValue({
    items: [product],
    pagination: { page: 1, limit: 12, total: 1, pages: 1 },
  });
  fetchProduct.mockResolvedValue(product);
});

describe('market page', () => {
  it('lists products and sends the chosen filter to the API', async () => {
    const user = userEvent.setup();
    renderWithApp(<MarketPage />);

    expect(await screen.findByRole('link', { name: /Olives de Sfax/ })).toHaveAttribute('href', '/market/p1');
    expect(screen.getByText(/4[.,]500/)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Catégorie'), 'dates');
    await waitFor(() =>
      expect(fetchProducts).toHaveBeenLastCalledWith(expect.objectContaining({ category: 'dates', page: 1 }))
    );
  });

  it('shows a message when nothing matches', async () => {
    fetchProducts.mockResolvedValue({ items: [], pagination: { page: 1, limit: 12, total: 0, pages: 0 } });
    renderWithApp(<MarketPage />);
    expect(await screen.findByText(/Aucun produit/)).toBeInTheDocument();
  });
});

describe('product page', () => {
  it('visitors are asked to log in and see no order form', async () => {
    renderProduct();
    expect(await screen.findByRole('link', { name: 'Connectez-vous pour commander' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Envoyer la commande' })).not.toBeInTheDocument();
  });

  it('a seller sees no order form on their own product', async () => {
    renderProduct({ status: 'authenticated', user: { ...userWithRole('member'), id: '9' } });
    expect(await screen.findByText(/votre produit/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Envoyer la commande' })).not.toBeInTheDocument();
  });

  it('administrators do not see an order form', async () => {
    renderProduct({ status: 'authenticated', user: userWithRole('admin') });
    await screen.findByRole('heading', { name: 'Olives de Sfax' });
    expect(screen.queryByRole('button', { name: 'Envoyer la commande' })).not.toBeInTheDocument();
  });

  it('a buyer orders a quantity and is taken to the order page', async () => {
    const user = userEvent.setup();
    createOrder.mockResolvedValue({ id: 'o1' });
    renderProduct({ status: 'authenticated', user: userWithRole('member') });

    await user.type(await screen.findByLabelText(/Quantité/), '5');
    await user.click(screen.getByRole('button', { name: 'Envoyer la commande' }));

    expect(createOrder).toHaveBeenCalledWith({
      productId: 'p1',
      quantity: 5,
      delivery: { method: 'pickup' },
      buyerNote: undefined,
    });
    expect(await screen.findByText('ORDER PAGE')).toBeInTheDocument();
  });

  it('refuses an empty quantity without calling the server', async () => {
    const user = userEvent.setup();
    renderProduct({ status: 'authenticated', user: userWithRole('member') });

    await user.click(await screen.findByRole('button', { name: 'Envoyer la commande' }));

    expect(createOrder).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/quantité valide/);
  });
});