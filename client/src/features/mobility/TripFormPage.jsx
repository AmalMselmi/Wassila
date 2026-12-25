import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { createTrip } from '../../services/mobility.js';
import { errorCode, invalidFields } from '../../utils/errors.js';
import { tndToMillimes } from '../../utils/format.js';
import { GOVERNORATES } from '../../utils/governorates.js';

const VEHICLES = ['car', 'van', 'pickup', 'truck', 'minibus', 'other'];
const isoDay = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const toNumber = (text) => Number(String(text).replace(',', '.'));

export default function TripFormPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    originGov: user?.governorate ?? '',
    originLocality: '',
    destGov: '',
    destLocality: '',
    date: '',
    time: '08:00',
    seats: '0',
    seatPrice: '',
    cargo: '',
    cargoPrice: '',
    vehicleType: user?.transporterProfile?.vehicleType ?? '',
    vehicleModel: user?.transporterProfile?.vehicleModel ?? '',
    womenOnly: false,
    notes: '',
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function handleChange(event) {
    const { name, type, value, checked } = event.target;
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);

    const seats = Number(form.seats || 0);
    const cargo = form.cargo.trim() ? toNumber(form.cargo) : 0;
    const seatPrice = form.seatPrice.trim() ? tndToMillimes(form.seatPrice) : undefined;
    const cargoPrice = form.cargoPrice.trim() ? tndToMillimes(form.cargoPrice) : undefined;

    const problems = {};
    if (!form.originGov) problems.originGov = t('validation.required');
    if (!form.destGov) problems.destGov = t('validation.required');
    if (!form.date) problems.date = t('validation.required');
    else if (form.date < isoDay(0) || form.date > isoDay(365)) problems.date = t('errors.INVALID_START');
    if (!Number.isInteger(seats) || seats < 0 || seats > 60) problems.seats = t('errors.FIELD_INVALID');
    if (!(cargo >= 0)) problems.cargo = t('errors.INVALID_QUANTITY');
    if ((seatPrice !== undefined && !Number.isInteger(seatPrice)) || (cargoPrice !== undefined && !Number.isInteger(cargoPrice))) {
      problems.seatPrice = t('errors.INVALID_PRICE');
    }
    if (!(seats > 0) && !(cargo > 0)) problems.seats = t('trips.form.needCapacity');
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) return;

    const body = {
      origin: { governorate: form.originGov, locality: form.originLocality.trim() },
      destination: { governorate: form.destGov, locality: form.destLocality.trim() },
      departureDate: form.date,
      departureTime: form.time || undefined,
      seatsTotal: seats,
      cargoCapacityKg: cargo,
      ...(seatPrice !== undefined && { pricePerSeatMillimes: seatPrice }),
      ...(cargoPrice !== undefined && { cargoPricePerKgMillimes: cargoPrice }),
      womenOnly: form.womenOnly,
      ...(form.vehicleType && { vehicleType: form.vehicleType }),
      vehicleModel: form.vehicleModel.trim(),
      notes: form.notes.trim(),
    };

    setSubmitting(true);
    try {
      const trip = await createTrip(body);
      navigate(`/trips/${trip.id}`);
    } catch (err) {
      const code = errorCode(err);
      if (code === 'VALIDATION_ERROR') {
        const rejected = {};
        for (const name of Object.keys(invalidFields(err))) rejected[name] = t('errors.FIELD_INVALID');
        setFieldErrors(rejected);
      } else {
        setError(code);
      }
      setSubmitting(false);
    }
  }

  const governorates = (
    <>
      <option value="">{t('trips.form.choose')}</option>
      {GOVERNORATES.map((slug) => (
        <option key={slug} value={slug}>
          {t(`governorates.${slug}`)}
        </option>
      ))}
    </>
  );

  return (
    <section className="narrow">
      <h1>{t('trips.form.createTitle')}</h1>

      <form onSubmit={handleSubmit} noValidate>
        <FormField id="originGov" as="select" label={t('trips.form.originGov')} error={fieldErrors.originGov ?? fieldErrors.origin} value={form.originGov} onChange={handleChange}>
          {governorates}
        </FormField>
        <FormField id="originLocality" label={t('trips.form.originLocality')} type="text" value={form.originLocality} onChange={handleChange} />
        <FormField id="destGov" as="select" label={t('trips.form.destGov')} error={fieldErrors.destGov ?? fieldErrors.destination} value={form.destGov} onChange={handleChange}>
          {governorates}
        </FormField>
        <FormField id="destLocality" label={t('trips.form.destLocality')} type="text" value={form.destLocality} onChange={handleChange} />
        <FormField id="date" label={t('trips.form.date')} error={fieldErrors.date ?? fieldErrors.departureDate} type="date" dir="ltr" min={isoDay(0)} max={isoDay(365)} value={form.date} onChange={handleChange} />
        <FormField id="time" label={t('trips.form.time')} type="time" dir="ltr" value={form.time} onChange={handleChange} />
        <FormField id="seats" label={t('trips.form.seats')} error={fieldErrors.seats ?? fieldErrors.seatsTotal} type="number" min="0" max="60" dir="ltr" value={form.seats} onChange={handleChange} />
        <FormField id="seatPrice" label={t('trips.form.seatPrice')} error={fieldErrors.seatPrice} type="text" inputMode="decimal" dir="ltr" value={form.seatPrice} onChange={handleChange} />
        <FormField id="cargo" label={t('trips.form.cargo')} error={fieldErrors.cargo ?? fieldErrors.cargoCapacityKg} type="text" inputMode="decimal" dir="ltr" value={form.cargo} onChange={handleChange} />
        <FormField id="cargoPrice" label={t('trips.form.cargoPrice')} type="text" inputMode="decimal" dir="ltr" value={form.cargoPrice} onChange={handleChange} />
        <FormField id="vehicleType" as="select" label={t('trips.form.vehicleType')} value={form.vehicleType} onChange={handleChange}>
          <option value="">{t('trips.form.choose')}</option>
          {VEHICLES.map((vehicle) => (
            <option key={vehicle} value={vehicle}>
              {t(`vehicleTypes.${vehicle}`)}
            </option>
          ))}
        </FormField>
        <FormField id="vehicleModel" label={t('trips.form.vehicleModel')} type="text" value={form.vehicleModel} onChange={handleChange} />

        <div className="field">
          <label className="checkbox">
            <input type="checkbox" name="womenOnly" checked={form.womenOnly} onChange={handleChange} />
            <span>{t('trips.form.womenOnly')}</span>
          </label>
          <p className="hint">{t('trips.form.womenNote')}</p>
        </div>

        <FormField id="notes" as="textarea" rows="3" label={t('trips.form.notes')} value={form.notes} onChange={handleChange} />

        {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

        <div className="actions">
          <button type="submit" className="btn" disabled={submitting}>
            {submitting ? t('trips.form.saving') : t('trips.form.save')}
          </button>
          <Link to="/trips" className="btn btn-secondary">
            {t('trips.form.cancel')}
          </Link>
        </div>
      </form>
    </section>
  );
}