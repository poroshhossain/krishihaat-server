import { Schema, model, type Model } from "mongoose";

/**
 * Better Auth's MongoDB adapter owns this collection and calls it `user`
 * (singular). Application queries reuse that exact collection — there is no
 * second `users` collection and no duplicate user records.
 */

/** The 64 districts of Bangladesh, used to validate `district`. */
export const BD_DISTRICTS = [
  // Barishal division
  "Barguna",
  "Barishal",
  "Bhola",
  "Jhalokati",
  "Patuakhali",
  "Pirojpur",
  // Chattogram division
  "Bandarban",
  "Brahmanbaria",
  "Chandpur",
  "Chattogram",
  "Cox's Bazar",
  "Cumilla",
  "Feni",
  "Khagrachhari",
  "Lakshmipur",
  "Noakhali",
  "Rangamati",
  // Dhaka division
  "Dhaka",
  "Faridpur",
  "Gazipur",
  "Gopalganj",
  "Kishoreganj",
  "Madaripur",
  "Manikganj",
  "Munshiganj",
  "Narayanganj",
  "Narsingdi",
  "Rajbari",
  "Shariatpur",
  "Tangail",
  // Khulna division
  "Bagerhat",
  "Chuadanga",
  "Jashore",
  "Jhenaidah",
  "Khulna",
  "Kushtia",
  "Magura",
  "Meherpur",
  "Narail",
  "Satkhira",
  // Mymensingh division
  "Jamalpur",
  "Mymensingh",
  "Netrokona",
  "Sherpur",
  // Rajshahi division
  "Bogura",
  "Joypurhat",
  "Naogaon",
  "Natore",
  "Nawabganj",
  "Pabna",
  "Rajshahi",
  "Sirajganj",
  // Rangpur division
  "Dinajpur",
  "Gaibandha",
  "Kurigram",
  "Lalmonirhat",
  "Nilphamari",
  "Panchagarh",
  "Rangpur",
  "Thakurgaon",
  // Sylhet division
  "Habiganj",
  "Moulvibazar",
  "Sunamganj",
  "Sylhet",
] as const;

export const USER_ROLES = ["user", "operator", "admin"] as const;

export type UserRole = (typeof USER_ROLES)[number];

export interface UserDoc {
  // _id: ObjectId is generated automatically by MongoDB/Mongoose.
  // Managed by BetterAuth on its built-in `user` collection.
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string;
  // Extra fields registered with BetterAuth `additionalFields`.
  role: UserRole;
  phone?: string;
  district?: string;
  address?: string;
  farmName?: string;
  isVerified: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDoc>(
  {
    // BetterAuth-managed basic profile.
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    emailVerified: { type: Boolean, default: false },
    // Profile picture uploaded through ImgBB or any image host.
    image: { type: String, trim: true },

    // Extra fields added via BetterAuth additionalFields.
    role: {
      type: String,
      enum: ["user", "operator", "admin"],
      default: "user",
      required: true,
    },
    phone: { type: String, trim: true },
    district: { type: String, enum: [...BD_DISTRICTS], trim: true },
    // Delivery address for users, farm address for operators.
    address: { type: String, trim: true },
    // Operators only, e.g. "Barind Mango Growers".
    farmName: { type: String, trim: true },
    // Operators only: false on register, set to true by an Admin.
    isVerified: { type: Boolean, default: false },
  },
  {
    timestamps: true, // provides createdAt and updatedAt
    // BetterAuth's MongoDB adapter uses the singular `user` collection,
    // so map there instead of Mongoose's default plural `users`.
    collection: "user",
  },
);

userSchema.index({ email: 1 }, { unique: true, name: "email_1" });
userSchema.index({ role: 1, isVerified: 1 }, { name: "role_1_isVerified_1" });
userSchema.index({ createdAt: -1 }, { name: "createdAt_-1" });

export const User: Model<UserDoc> = model<UserDoc>("User", userSchema);
