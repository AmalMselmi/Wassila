import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import QRCode from 'qrcode';
import { Route, Routes } from 'react-router-dom';
import BatchFormPage from '../features/traceability/BatchFormPage.jsx';
import BatchPage from '../features/traceability/BatchPage.jsx';
import TracePage from '../features/traceability/TracePage.jsx';
import { addBatchEvent, createBatch, fetchBatch, fetchTrace } from '../services/batches.js';
import { apiError, renderWithApp, userWithRole } from './render.js';

vi.mock('../services/batches.js');
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,AAAA') } }));

const member = { status: 'authenticated', user: userWithRole('member') };

const trace = {
  code: 'ABCDEFGHJK',
  productName: 'Olives Chemlali',
  category: 'olive-products',
  origin: { governorate: 'sfax', locality: 'Sfax' },
  harvestDate: '2026-11-20T00:00:00.000Z',
  quantity: { amount: 800, unit: 'kg' },
  production: { method: 'organic_claimed', practices: 'Récolte manuelle' },
  status: 'active',
  producer: { username: 'salma.sfax', governorate: 'sfax', identityVerified: true },
  events: [
    { type: 'batch_created', source: 'system', occurredAt: '2026-11-21T10:00:00.000Z' },
    { type: 'batch_edited', source: 'system', occurredAt: '2026-11-22T10:00:00.000Z', changedFields: ['quantity.amount'] },
  ],
};

const batch = (overrides = {}) => ({
  id: 'b1',
  code: 'ABCDEFGHJK',
  productName: 'Olives Chemlali',
  category: 'olive-products',
  origin: { governorate: 'sfax', locality: 'Sfax' },
  harvestDate: '2026-11-20T00:00:00.000Z',
  quantity: { amount: 800, unit: 'kg' },
  production: { method: 'traditional', practices: 'Récolte manuelle' },
  status: 'active',
  revision: 0,
  events: [{ type: 'batch_created', source: 'system', occurredAt: '2026-11-21T10:00:00.000Z' }],
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('public trace page', () => {
  const renderTrace = (route) =>
    renderWithApp(
      <Routes>
        <Route path="/trace" element={<TracePage />} />
        <Route path="/trace/:code" element={<TracePage />} />
      </Routes>,
      { route }
    );

  it('shows the declared data and the notice that a QR code proves nothing about quality', async () => {
    fetchTrace.mockResolvedValue(trace);
    renderTrace('/trace/ABCDEFGHJK');

    expect(await screen.findByRole('heading', { name: 'Olives Chemlali' })).toBeInTheDocument();
    expect(screen.getByText(/ne prouve ni la qualité/)).toBeInTheDocument();
    expect(screen.getByText(/Bio \(déclaré par le producteur\)/)).toBeInTheDocument();
    expect(screen.getByText('Lot créé')).toBeInTheDocument();
    expect(screen.getByText('Informations modifiées')).toBeInTheDocument();
    expect(screen.getByText(/Champs modifiés/)).toBeInTheDocument();
    expect(screen.getByText('Identité vérifiée')).toBeInTheDocument();
  });

  it('shows a clear message when the batch does not exist', async () => {
    fetchTrace.mockRejectedValue(apiError('NOT_FOUND'));
    renderTrace('/trace/AAAAAAAAAA');
    expect(await screen.findByRole('alert')).toHaveTextContent('Élément introuvable.');
  });

  it('the lookup form uppercases the code, refuses a malformed one, and opens a valid one', async () => {
    const user = userEvent.setup();
    fetchTrace.mockResolvedValue(trace);
    renderTrace('/trace');

    await user.type(screen.getByLabelText('Code du lot'), 'abc');
    await user.click(screen.getByRole('button', { name: 'Consulter' }));
    expect(screen.getByText(/10 caractères/)).toBeInTheDocument();
    expect(fetchTrace).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText('Code du lot'));
    await user.type(screen.getByLabelText('Code du lot'), 'abcdefghjk');
    await user.click(screen.getByRole('button', { name: 'Consulter' }));
    expect(await screen.findByRole('heading', { name: 'Olives Chemlali' })).toBeInTheDocument();
    expect(fetchTrace).toHaveBeenCalledWith('ABCDEFGHJK');
  });
});

describe('producer batch page', () => {
  const renderBatch = () =>
    renderWithApp(
      <Routes>
        <Route path="/batches/:id" element={<BatchPage />} />
      </Routes>,
      { route: '/batches/b1', auth: member }
    );

  it('draws a QR code that points to the public page', async () => {
    fetchBatch.mockResolvedValue(batch());
    renderBatch();

    await screen.findByRole('heading', { name: 'Olives Chemlali' });
    expect(QRCode.toDataURL).toHaveBeenCalledWith(expect.stringContaining('/trace/ABCDEFGHJK'), expect.anything());
  });

  it('adds a declared step and shows it in the history', async () => {
    const user = userEvent.setup();
    fetchBatch.mockResolvedValue(batch());
    addBatchEvent.mockResolvedValue(
      batch({
        events: [
          { type: 'batch_created', source: 'system', occurredAt: '2026-11-21T10:00:00.000Z' },
          { type: 'storage', source: 'producer', occurredAt: '2026-11-22T10:00:00.000Z', description: 'Caisses ventilées' },
        ],
      })
    );
    renderBatch();

    await user.type(await screen.findByLabelText('Description'), 'Caisses ventilées');
    await user.click(screen.getByRole('button', { name: 'Ajouter' }));

    expect(addBatchEvent).toHaveBeenCalledWith('b1', { type: 'storage', description: 'Caisses ventilées' });
    expect(await screen.findByText('Caisses ventilées')).toBeInTheDocument();
  });

  it('refuses an empty step without calling the server', async () => {
    const user = userEvent.setup();
    fetchBatch.mockResolvedValue(batch());
    renderBatch();

    await user.click(await screen.findByRole('button', { name: 'Ajouter' }));
    expect(addBatchEvent).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('an archived batch cannot receive new steps or be edited, but can be reactivated', async () => {
    fetchBatch.mockResolvedValue(batch({ status: 'archived' }));
    renderBatch();

    expect(await screen.findByText(/est archivé/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Description')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Modifier' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Réactiver le lot' })).toBeInTheDocument();
  });
});

describe('batch form', () => {
  const renderForm = () =>
    renderWithApp(
      <Routes>
        <Route path="/batches/new" element={<BatchFormPage />} />
        <Route path="/batches/:id" element={<p>BATCH PAGE</p>} />
      </Routes>,
      { route: '/batches/new', auth: member }
    );

  async function fillValid(user, harvestDate) {
    await user.type(screen.getByLabelText('Produit'), 'Olives Chemlali');
    await user.selectOptions(screen.getByLabelText('Catégorie'), 'olive-products');
    await user.selectOptions(screen.getByLabelText(/Gouvernorat/), 'sfax');
    fireEvent.change(screen.getByLabelText('Date de récolte'), { target: { value: harvestDate } });
    await user.type(screen.getByLabelText('Quantité récoltée'), '800');
  }

  it('refuses a harvest date in the future without calling the server', async () => {
    const user = userEvent.setup();
    renderForm();
    const future = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);

    await fillValid(user, future);
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));

    expect(screen.getByText(/ne peut pas être dans le futur/)).toBeInTheDocument();
    expect(createBatch).not.toHaveBeenCalled();
  });

  it('creates a batch and opens it', async () => {
    const user = userEvent.setup();
    createBatch.mockResolvedValue({ id: 'b9' });
    renderForm();
    const past = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);

    await fillValid(user, past);
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));

    expect(createBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        productName: 'Olives Chemlali',
        category: 'olive-products',
        origin: { governorate: 'sfax', locality: '' },
        harvestDate: past,
        quantity: { amount: 800, unit: 'kg' },
      })
    );
    expect(await screen.findByText('BATCH PAGE')).toBeInTheDocument();
  });
});