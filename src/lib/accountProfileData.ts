export type AccountProfile = {
  nickname: string;
  phone: string | null;
  avatar_jpeg: string | null;
  avatar_set: boolean;
};

/** undefined means malformed; null is an intentional blank optional value. */
export function profilePhone(value: string): string | null | undefined {
  if (!value.trim()) return null;
  if (!/^[+0-9(). -]+$/.test(value.trim())) return undefined;
  const compact = value.trim().replace(/[(). -]/g, "");
  return /^\+?[0-9]{7,15}$/.test(compact) ? compact : undefined;
}

const jpegData = "data:image/jpeg;base64,";
export function profileAvatarBytes(uri: string) {
  if (!uri.startsWith(jpegData)) return null;
  const data = uri.slice(jpegData.length);
  if (data.length > 120_000 || data.length % 4 || !/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(data)) return null;
  return data;
}

export function profileAvatarUri(avatar: string | null, avatarSet: boolean, local: string | null) {
  if (!avatarSet) return local;
  if (!avatar) return null;
  const uri = jpegData + avatar;
  return profileAvatarBytes(uri) ? uri : null;
}

export function makeProfileUpdate(
  name: string, phone: string, avatar: string | null, changedPhoto: boolean,
): Pick<AccountProfile, "nickname" | "phone"> & Partial<Pick<AccountProfile, "avatar_jpeg" | "avatar_set">> {
  const parsedPhone = profilePhone(phone);
  if (parsedPhone === undefined) throw new Error("invalid_profile_phone");
  const data = { nickname: name.trim().slice(0, 40), phone: parsedPhone };
  if (!changedPhoto) return data;
  const jpeg = avatar ? profileAvatarBytes(avatar) : null;
  if (avatar && !jpeg) throw new Error("invalid_profile_photo");
  return { ...data, avatar_jpeg: jpeg, avatar_set: true };
}
