import { Batch } from "../batch/batch.model.js";
import { Crop, type CropDoc } from "./crop.model.js";
import type { CropFilters } from "./crop.validation.js";

type CropQuery = Record<string, unknown>;
type CropFindParam = Parameters<typeof Crop.find>[0];

export const cropService = {
  create(data: Partial<CropDoc>): Promise<CropDoc> {
    return Crop.create(data);
  },

  /** Non-admins only ever see active crops; admins may filter on isActive. */
  findAll(activeOnly: boolean, filters: CropFilters = {}): Promise<CropDoc[]> {
    const query: CropQuery = {};
    if (activeOnly) {
      query.isActive = true;
    } else if (filters.isActive !== undefined) {
      query.isActive = filters.isActive;
    }
    if (filters.category) query.category = filters.category;
    return Crop.find(query as unknown as CropFindParam).exec();
  },

  findById(id: string, activeOnly = false): Promise<CropDoc | null> {
    const query: CropQuery = activeOnly ? { _id: id, isActive: true } : { _id: id };
    return Crop.findOne(query as unknown as CropFindParam).exec();
  },

  updateById(id: string, data: Partial<CropDoc>): Promise<CropDoc | null> {
    return Crop.findByIdAndUpdate(id, data, {
      returnDocument: "after",
      runValidators: true,
    }).exec();
  },

  deleteById(id: string): Promise<CropDoc | null> {
    return Crop.findByIdAndDelete(id).exec();
  },

  /** A crop referenced by any batch must not be deleted. */
  async isUsedByBatch(id: string): Promise<boolean> {
    return (await Batch.exists({ cropId: id })) !== null;
  },
};
