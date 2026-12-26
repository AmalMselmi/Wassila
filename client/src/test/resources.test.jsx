import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import ResourceFormPage from '../features/resources/ResourceFormPage.jsx';
import ResourcePage from '../features/resources/ResourcePage.jsx';
import VerifyIdentityPage from '../features/resources/VerifyIdentityPage.jsx';
import {
  createResource,
  downloadResource,
  fetchResource,
  fetchVerificationStatus,
  submitVerification,
} from '../services/resources.js';
import { saveBlob } from '../utils/download.js';
import { apiError, renderWithApp, userWithRole } from './render.js';

vi.mock('../services/resources.js');
vi.mock('../utils/download.js', () => ({ saveBlob: vi.fn() }));

const member = { status: 'authenticated', user: userWithRole('member') };
const transporter = { status: 'authenticated', user: userWithRole('transporter') };
const file = (name, type, size = 1000) => new File([new Uint8Array(size)], name, { type });

const resource = (overrides = {}) => ({
  id: 'r1',
  title: 'Guide irrigation',
  description: 'Comment arroser <b>en été</b>.',
  category: 'irrigation',
  language: 'fr',
  file: { name: 'guide.pdf', mimeType: 'application/pdf', sizeBytes: 20480, scanned: false },
  downloadCount: 3,
  isMine: false,
  author: { username: 'rim.expert' },
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('resource page', () => {
  const renderResource = (auth = member) =>
    renderWithApp(
      <Routes>
        <Route path="/resources/:id" element={<ResourcePage />} />
        <Route path="/resources" element={<p>LIBRARY</p>} />
      </Routes>,
      { route: '/resources/r1', auth }
    );

  it('downloads through the API, says the file was not scanned, and shows text as text', async () => {
    const user = userEvent.setup();
    fetchResource.mockResolvedValue(resource());
    const blob = new Blob(['x']);
    downloadResource.mockResolvedValue({ blob, filename: 'Guide-irrigation.pdf' });
    const { container } = renderResource();

    expect(await screen.findByText(/n’a pas été analysé/)).toBeInTheDocument();
    expect(container.querySelector('main b')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Télécharger' }));
    expect(downloadResource).toHaveBeenCalledWith('r1');
    expect(saveBlob).toHaveBeenCalledWith(blob, 'Guide-irrigation.pdf');
  });

  it('shows the status and the rejection reason to the author, and a withdraw button with confirmation', async () => {
    const user = userEvent.setup();
    fetchResource.mockResolvedValue(resource({ isMine: true, status: 'rejected', rejectionReason: 'Contenu publicitaire' }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderResource();

    expect(await screen.findByText(/Contenu publicitaire/)).toBeInTheDocument();
    expect(screen.getByText('Refusée')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retirer cette ressource' }));
    expect(confirm).toHaveBeenCalled();
    confirm.mockRestore();
  });

  it('shows no status or withdraw button to other members', async () => {
    fetchResource.mockResolvedValue(resource());
    renderResource();
    await screen.findByRole('heading', { name: 'Guide irrigation' });
    expect(screen.queryByRole('button', { name: 'Retirer cette ressource' })).not.toBeInTheDocument();
    expect(screen.queryByText('Publiée')).not.toBeInTheDocument();
  });
});

describe('resource form', () => {
  const renderForm = () =>
    renderWithApp(
      <Routes>
        <Route path="/resources/new" element={<ResourceFormPage />} />
        <Route path="/resources/:id" element={<p>RESOURCE PAGE</p>} />
      </Routes>,
      { route: '/resources/new', auth: member }
    );

  async function fillText(user) {
    await user.type(screen.getByLabelText('Titre'), 'Guide irrigation');
    await user.type(screen.getByLabelText(/Description/), 'Comment arroser les oliviers.');
    await user.selectOptions(screen.getByLabelText('Catégorie'), 'irrigation');
  }

  it('refuses a file that is not a PDF or Word document, or is too large, before sending anything', async () => {
    const user = userEvent.setup({ applyAccept: false });
    renderForm();
    await fillText(user);

    await user.upload(screen.getByLabelText(/Document/), file('virus.exe', 'application/x-msdownload'));
    expect(screen.getByText(/Choisissez un document PDF ou Word/)).toBeInTheDocument();
    await user.upload(screen.getByLabelText(/Document/), file('big.pdf', 'application/pdf', 11 * 1024 * 1024));
    expect(screen.getByText(/Choisissez un document PDF ou Word/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Envoyer pour validation' }));
    expect(createResource).not.toHaveBeenCalled();
  });

  it('submits a valid document for validation', async () => {
    const user = userEvent.setup();
    createResource.mockResolvedValue({ id: 'r9' });
    renderForm();
    await fillText(user);
    const pdf = file('guide.pdf', 'application/pdf');

    await user.upload(screen.getByLabelText(/Document/), pdf);
    await user.click(screen.getByRole('button', { name: 'Envoyer pour validation' }));

    expect(createResource).toHaveBeenCalledWith(
      { title: 'Guide irrigation', description: 'Comment arroser les oliviers.', category: 'irrigation', language: 'fr' },
      pdf
    );
    expect(await screen.findByText('RESOURCE PAGE')).toBeInTheDocument();
  });
});

describe('identity verification page', () => {
  const renderPage = (auth = member) => renderWithApp(<VerifyIdentityPage />, { auth });

  it('a member sends a selfie and an ID, and sees the pending status afterwards', async () => {
    const user = userEvent.setup();
    fetchVerificationStatus
      .mockResolvedValueOnce({ identityStatus: 'unverified', request: null })
      .mockResolvedValueOnce({ identityStatus: 'pending', request: { status: 'pending' } });
    submitVerification.mockResolvedValue({});
    renderPage();
    const selfie = file('me.jpg', 'image/jpeg');
    const id = file('id.png', 'image/png');

    expect(screen.queryByLabelText(/Permis de conduire/)).not.toBeInTheDocument();
    await user.upload(await screen.findByLabelText(/Selfie/), selfie);
    await user.upload(screen.getByLabelText(/recto/), id);
    await user.click(screen.getByRole('button', { name: 'Envoyer pour vérification' }));

    expect(submitVerification).toHaveBeenCalledWith('selfie_id', { selfie, idFront: id });
    expect(await screen.findByText(/en cours d’examen/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Envoyer pour vérification' })).not.toBeInTheDocument();
  });

  it('requires the mandatory files, and rejects a non-image', async () => {
    const user = userEvent.setup({ applyAccept: false });
    fetchVerificationStatus.mockResolvedValue({ identityStatus: 'unverified', request: null });
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Envoyer pour vérification' }));
    expect(submitVerification).not.toHaveBeenCalled();
    expect(screen.getAllByText('Ce champ est obligatoire.')).toHaveLength(2);

    await user.upload(screen.getByLabelText(/Selfie/), file('notes.txt', 'text/plain'));
    expect(screen.getByText(/Fichier non valide/)).toBeInTheDocument();
  });

  it('only transporters can choose driving documents', async () => {
    const user = userEvent.setup();
    fetchVerificationStatus.mockResolvedValue({ identityStatus: 'unverified', request: null });
    renderPage(transporter);

    await user.selectOptions(await screen.findByLabelText('Méthode'), 'driver_documents');
    expect(screen.getByLabelText(/Permis de conduire/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Carte grise/)).toBeInTheDocument();
  });

  it('shows the rejection reason and allows a new attempt, and hides the form once verified', async () => {
    fetchVerificationStatus.mockResolvedValue({
      identityStatus: 'rejected',
      request: { status: 'rejected', rejectionReason: 'Photo floue' },
    });
    const { unmount } = renderPage();
    expect(await screen.findByText(/Photo floue/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Envoyer pour vérification' })).toBeInTheDocument();
    unmount();

    fetchVerificationStatus.mockResolvedValue({ identityStatus: 'verified', request: null });
    renderPage();
    expect(await screen.findByText('Votre identité est vérifiée.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Envoyer pour vérification' })).not.toBeInTheDocument();
  });

  it('translates the server’s refusal', async () => {
    const user = userEvent.setup();
    fetchVerificationStatus.mockResolvedValue({ identityStatus: 'unverified', request: null });
    submitVerification.mockRejectedValue(apiError('REQUEST_PENDING'));
    renderPage();

    await user.upload(await screen.findByLabelText(/Selfie/), file('me.jpg', 'image/jpeg'));
    await user.upload(screen.getByLabelText(/recto/), file('id.png', 'image/png'));
    await user.click(screen.getByRole('button', { name: 'Envoyer pour vérification' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/déjà une demande en cours/);
    fireEvent.submit(screen.getByRole('button', { name: 'Envoyer pour vérification' }).closest('form'));
  });
});