const toPlain = (user) => (typeof user.toObject === 'function' ? user.toObject() : user);

// What a user may see about THEMSELVES. Phone and gender appear only when they were
// explicitly loaded (they are hidden by default in the model).
export function serializeSelf(user) {
  const doc = toPlain(user);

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

// What OTHER users may see. No phone, gender, status, vehicle plate or security data.
// The expert profile is self-declared and not verified by the platform.
export function serializePublic(user) {
  const doc = toPlain(user);
  const expert = doc.expertProfile?.isExpert
    ? {
        specializations: doc.expertProfile.specializations,
        yearsOfExperience: doc.expertProfile.yearsOfExperience,
        qualification: doc.expertProfile.qualification,
        services: doc.expertProfile.services,
      }
    : undefined;

  return {
    id: String(doc._id),
    username: doc.username,
    displayName: doc.displayName,
    role: doc.role,
    governorate: doc.governorate,
    bio: doc.bio,
    avatarFile: doc.avatarFile,
    expertProfile: expert,
    identityVerified: doc.verification?.identityStatus === 'verified',
    memberSince: doc.createdAt,
  };
}