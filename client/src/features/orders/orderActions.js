/** Returns the actions the current user can attempt on this order. */
export function availableActions(order) {
  const { myRole: role, status } = order;
  const actions = [];

  if (status === 'pending') {
    if (role === 'seller') actions.push('accept', 'reject', 'counterOffer');
    if (role === 'buyer') actions.push('cancel');
  }
  if (status === 'counter_offered' && role === 'buyer') actions.push('accept', 'cancel');
  if (status === 'accepted') {
    if (role === 'seller') actions.push('prepare');
    actions.push('cancel'); // the buyer or the seller
  }
  if (status === 'preparing' && role === 'seller') actions.push('dispatch', 'cancel');
  if (status === 'dispatched') {
    if (role === 'seller') actions.push('newCode');
    if (role === 'buyer') actions.push('confirmDelivery');
  }
  return actions;
}