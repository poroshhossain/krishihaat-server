import { Crop, type CropDoc } from "./crop.model.js";

export const cropService = {
  create(data: Partial<CropDoc>): Promise<CropDoc> {
    return Crop.create(data);
  },

  findAll(): Promise<CropDoc[]> {
    return Crop.find().exec();
  },

  findById(id: string): Promise<CropDoc | null> {
    return Crop.findById(id).exec();
  },

  updateById(id: string, data: Partial<CropDoc>): Promise<CropDoc | null> {
    return Crop.findByIdAndUpdate(id, data, { new: true }).exec();
  },

  deleteById(id: string): Promise<CropDoc | null> {
    return Crop.findByIdAndDelete(id).exec();
  },
};
