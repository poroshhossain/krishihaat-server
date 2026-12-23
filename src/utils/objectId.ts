const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

/** Strict ObjectId check (Mongoose's isValid also accepts 12-byte strings). */
export const isObjectId = (value: string): boolean => OBJECT_ID_PATTERN.test(value);
