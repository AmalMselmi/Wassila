// What a user may see about THEMSELVES. Phone and gender appear only when they were
// explicitly loaded (they are hidden by default in the model).
export function serializeSelf(user) {
  const doc = typeof user.toObject === 'function' ? user.toObject() : user;

  const result = {
    id: String(doc._id),
    username: doc.username,
    displayName: doc.displayName,
    role: doc.role,
    governorate: doc.governorate,
    language: doc.language,
    bio: doc.bio,
    avatarFile: doc.avatarFile,
    accountStatus: doc.accountStatus,
    expertProfile: doc.expertProfile,
    transporterProfile: doc.transporterProfile,
    verification: {
      phoneVerified: Boolean(doc.verification?.phoneVerified),
      identityStatus: doc.verification?.identityStatus,
    },
    createdAt: doc.createdAt,
  };
  if (doc.phone !== undefined) result.phone = doc.phone;
  if (doc.gender !== undefined) result.gender = doc.gender;
  return result;
}