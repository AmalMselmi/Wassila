export const routeLabel = (t, trip) =>
  `${t(`governorates.${trip.origin.governorate}`)} → ${t(`governorates.${trip.destination.governorate}`)}`;

export const requestSummary = (t, request) =>
  request.kind === 'passenger'
    ? t('requests.seatsLine', { seats: request.seats })
    : t('requests.cargoLine', { kg: request.cargoKg });