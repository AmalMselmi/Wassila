export const same = (a, b) => String(a?._id ?? a) === String(b?._id ?? b);

/** The only user details other members may see. */
export function publicUser(user) {
  if (!user?.username) return undefined;
  return {
    id: String(user._id),
    username: user.username,
    displayName: user.displayName,
    governorate: user.governorate,
    identityVerified: user.verification?.identityStatus === 'verified',
  };
}