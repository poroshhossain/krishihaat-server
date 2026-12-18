import { User, type UserDoc } from "./user.model.js";

export const userService = {
  findById(id: string): Promise<UserDoc | null> {
    return User.findById(id).exec();
  },

  updateProfile(id: string, data: Partial<UserDoc>): Promise<UserDoc | null> {
    return User.findByIdAndUpdate(id, data, {
      returnDocument: "after",
      runValidators: true,
    }).exec();
  },

  setVerification(id: string, isVerified: boolean): Promise<UserDoc | null> {
    return User.findByIdAndUpdate(id, { isVerified }, { returnDocument: "after" }).exec();
  },
};
